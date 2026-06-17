import * as vscode from 'vscode';
import * as http from 'http';
import * as https from 'https';
import * as url from 'url';
import { log } from './logger';
import { snapshot, onSettingsChanged, invalidatePropsCache } from './settings';
import { ProjectService } from './projectService';
import { registerDocumentListener, invalidateIdentityCache } from './documentListener';
import { LocReportViewProvider } from './locReportView';
import { detectAll } from './genaiToolDetector';
import * as pending from './pendingLocEvent';
import { newPayload, nowIsoSeconds } from './model';

let projectService: ProjectService | undefined;
let reportView: LocReportViewProvider | undefined;
let sweepHandle: NodeJS.Timeout | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    log.init();
    log.info('==================================================================');
    log.info('  GenAI LOC Tracker — VS Code extension activating');
    log.info('==================================================================');

    projectService = new ProjectService();
    context.subscriptions.push(projectService);

    // Document listener (text changes -> LOC events)
    context.subscriptions.push(registerDocumentListener(projectService));

    // Settings change -> drop caches so identity/tool are re-resolved.
    context.subscriptions.push(onSettingsChanged(() => {
        invalidatePropsCache();
        invalidateIdentityCache();
    }));

    // Webview report
    reportView = new LocReportViewProvider(context.extensionUri, projectService);
    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(LocReportViewProvider.viewType, reportView),
    );

    // Commands
    context.subscriptions.push(
        vscode.commands.registerCommand('genaiLoc.testBackend', testBackend),
        vscode.commands.registerCommand('genaiLoc.flushNow', async () => {
            await projectService?.flushNow();
            vscode.window.showInformationMessage('GenAI LOC: Flush triggered.');
        }),
        vscode.commands.registerCommand('genaiLoc.replayFallback', async () => {
            await projectService?.replayFallback();
            vscode.window.showInformationMessage('GenAI LOC: Replay triggered.');
        }),
        vscode.commands.registerCommand('genaiLoc.showReport', () => {
            reportView?.reveal();
        }),
        vscode.commands.registerCommand('genaiLoc.openSettings', async () => {
            await vscode.commands.executeCommand('workbench.action.openSettings', 'genaiLoc');
        }),
    );

    // Pending event TTL sweep
    sweepHandle = setInterval(() => pending.sweepExpired(), 30_000);
    context.subscriptions.push({ dispose: () => { if (sweepHandle) { clearInterval(sweepHandle); } } });

    // Startup ping
    void runStartupPing();
}

export function deactivate(): void {
    log.info('GenAI LOC Tracker — deactivating');
    if (sweepHandle) {
        clearInterval(sweepHandle);
        sweepHandle = undefined;
    }
    projectService?.dispose();
    projectService = undefined;
    log.dispose();
}

async function runStartupPing(): Promise<void> {
    const s = snapshot();
    const detected = detectAll();
    const toolsSummary = detected.length === 0 ? 'none detected' : detected.join(', ');
    const csvPath = projectService?.projectLogger.csvFilePath() ?? 'n/a';
    const activityPath = projectService?.projectLogger.activityLogPath() ?? 'n/a';

    log.info('+----------------------------------------------------------+');
    log.info('|  GenAI LOC Tracker — PLUGIN STARTED                     |');
    log.info('+----------------------------------------------------------+');
    log.info(`|  Backend URL   : ${s.backendUrl}`);
    log.info(`|  Developer ID  : ${s.developerId}`);
    log.info(`|  Developer Name: ${s.developerName}`);
    log.info(`|  Project ID    : ${s.projectId}`);
    log.info(`|  Sprint ID     : ${s.sprintId}`);
    log.info(`|  AI Tools      : ${toolsSummary}`);
    log.info(`|  Plugin Enabled: ${s.enabled}`);
    log.info(`|  Batch Size    : ${s.batchSize}`);
    log.info(`|  CSV file      : ${csvPath}`);
    log.info(`|  Activity log  : ${activityPath}`);
    log.info('+----------------------------------------------------------+');

    const reachable = await pingBackend(s.backendUrl);
    const icon = reachable ? '[OK]' : '[X]';
    const statusText = reachable ? 'Backend REACHABLE' : 'Backend UNREACHABLE';
    const msg = `GenAI LOC Tracker active — ${icon} ${statusText}: ${s.backendUrl}. Tools: ${toolsSummary}.`;

    projectService?.projectLogger.logActivity(
        `Startup ping -> backend ${reachable ? 'REACHABLE' : 'UNREACHABLE'} | tools=${toolsSummary}`,
    );

    if (reachable) {
        vscode.window.showInformationMessage(msg);
    } else {
        vscode.window.showWarningMessage(msg);
    }
}

async function testBackend(): Promise<void> {
    const s = snapshot();
    const toolsSummary = detectAll().join(', ') || 'none detected';

    // Send a real test event through the dispatcher.
    let backendResult = 'skipped (no project service)';
    if (projectService) {
        const testEvt = newPayload({
            developerId: s.developerId || process.env.USERNAME || 'unknown',
            developerName: s.developerName || 'Test User',
            projectId: s.projectId || projectService.projectName,
            sprintId: s.sprintId || null,
            filePath: 'TEST_FILE.vsx',
            fileName: 'TEST_FILE.vsx',
            ideType: 'VSCODE',
            genAiTool: 'TEST',
            developmentMode: 'BROWNFIELD',
            linesAdded: 0,
            linesModified: 0,
            linesDeleted: 0,
            genAiGenerated: false,
            sessionId: projectService.sessionId,
            eventTimestamp: nowIsoSeconds(),
        });
        projectService.enqueue(testEvt);
        await projectService.flushNow();
        backendResult = 'test event sent — check Output > GenAI LOC Tracker for HTTP result';
    }

    const pingResult = await pingBackend(s.backendUrl);
    const status = pingResult ? 'UP (HTTP < 500)' : 'UNREACHABLE';
    const msg = `GenAI LOC Diagnostic\n`
        + `Backend URL: ${s.backendUrl}\n`
        + `Ping: ${status}\n`
        + `AI tools: ${toolsSummary}\n`
        + `Developer ID: ${s.developerId}\n`
        + `Plugin enabled: ${s.enabled}\n`
        + `Event send: ${backendResult}`;

    if (pingResult) {
        vscode.window.showInformationMessage(msg, { modal: false });
    } else {
        vscode.window.showErrorMessage(msg, { modal: false });
    }
    log.info('Test backend: ' + msg.replace(/\n/g, ' | '));
}

function pingBackend(eventsUrl: string): Promise<boolean> {
    return new Promise(resolve => {
        try {
            const health = eventsUrl.replace(/\/api\/v1\/genai-loc\/events.*/, '/actuator/health');
            const parsed = url.parse(health);
            const isHttps = parsed.protocol === 'https:';
            const lib = isHttps ? https : http;
            const opts: http.RequestOptions = {
                method: 'GET',
                protocol: parsed.protocol ?? 'http:',
                host: parsed.hostname ?? 'localhost',
                port: parsed.port ?? (isHttps ? 443 : 80),
                path: parsed.path ?? '/',
                timeout: 3_000,
            };
            const req = lib.request(opts, res => {
                const code = res.statusCode ?? 0;
                log.info(`Backend ping ${health} -> HTTP ${code}`);
                res.resume();
                resolve(code < 500);
            });
            req.on('error', err => {
                log.warn(`Backend ping failed: ${err.message}`);
                resolve(false);
            });
            req.on('timeout', () => {
                req.destroy(new Error('ping timeout'));
                resolve(false);
            });
            req.end();
        } catch (e) {
            log.warn(`Backend ping exception: ${(e as Error).message}`);
            resolve(false);
        }
    });
}