"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const http = __importStar(require("http"));
const https = __importStar(require("https"));
const url = __importStar(require("url"));
const logger_1 = require("./logger");
const settings_1 = require("./settings");
const projectService_1 = require("./projectService");
const documentListener_1 = require("./documentListener");
const locReportView_1 = require("./locReportView");
const genaiToolDetector_1 = require("./genaiToolDetector");
const pending = __importStar(require("./pendingLocEvent"));
const model_1 = require("./model");
let projectService;
let reportView;
let sweepHandle;
async function activate(context) {
    logger_1.log.init();
    logger_1.log.info('==================================================================');
    logger_1.log.info('  GenAI LOC Tracker — VS Code extension activating');
    logger_1.log.info('==================================================================');
    projectService = new projectService_1.ProjectService();
    context.subscriptions.push(projectService);
    // Document listener (text changes -> LOC events)
    context.subscriptions.push((0, documentListener_1.registerDocumentListener)(projectService));
    // Settings change -> drop caches so identity/tool are re-resolved.
    context.subscriptions.push((0, settings_1.onSettingsChanged)(() => {
        (0, settings_1.invalidatePropsCache)();
        (0, documentListener_1.invalidateIdentityCache)();
    }));
    // Webview report
    reportView = new locReportView_1.LocReportViewProvider(context.extensionUri, projectService);
    context.subscriptions.push(vscode.window.registerWebviewViewProvider(locReportView_1.LocReportViewProvider.viewType, reportView));
    // Commands
    context.subscriptions.push(vscode.commands.registerCommand('genaiLoc.testBackend', testBackend), vscode.commands.registerCommand('genaiLoc.flushNow', async () => {
        await projectService?.flushNow();
        vscode.window.showInformationMessage('GenAI LOC: Flush triggered.');
    }), vscode.commands.registerCommand('genaiLoc.replayFallback', async () => {
        await projectService?.replayFallback();
        vscode.window.showInformationMessage('GenAI LOC: Replay triggered.');
    }), vscode.commands.registerCommand('genaiLoc.showReport', () => {
        reportView?.reveal();
    }), vscode.commands.registerCommand('genaiLoc.openSettings', async () => {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'genaiLoc');
    }));
    // Pending event TTL sweep
    sweepHandle = setInterval(() => pending.sweepExpired(), 30000);
    context.subscriptions.push({ dispose: () => { if (sweepHandle) {
            clearInterval(sweepHandle);
        } } });
    // Startup ping
    void runStartupPing();
}
function deactivate() {
    logger_1.log.info('GenAI LOC Tracker — deactivating');
    if (sweepHandle) {
        clearInterval(sweepHandle);
        sweepHandle = undefined;
    }
    projectService?.dispose();
    projectService = undefined;
    logger_1.log.dispose();
}
async function runStartupPing() {
    const s = (0, settings_1.snapshot)();
    const detected = (0, genaiToolDetector_1.detectAll)();
    const toolsSummary = detected.length === 0 ? 'none detected' : detected.join(', ');
    const csvPath = projectService?.projectLogger.csvFilePath() ?? 'n/a';
    const activityPath = projectService?.projectLogger.activityLogPath() ?? 'n/a';
    logger_1.log.info('+----------------------------------------------------------+');
    logger_1.log.info('|  GenAI LOC Tracker — PLUGIN STARTED                     |');
    logger_1.log.info('+----------------------------------------------------------+');
    logger_1.log.info(`|  Backend URL   : ${s.backendUrl}`);
    logger_1.log.info(`|  Developer ID  : ${s.developerId}`);
    logger_1.log.info(`|  Developer Name: ${s.developerName}`);
    logger_1.log.info(`|  Project ID    : ${s.projectId}`);
    logger_1.log.info(`|  Sprint ID     : ${s.sprintId}`);
    logger_1.log.info(`|  AI Tools      : ${toolsSummary}`);
    logger_1.log.info(`|  Plugin Enabled: ${s.enabled}`);
    logger_1.log.info(`|  Batch Size    : ${s.batchSize}`);
    logger_1.log.info(`|  CSV file      : ${csvPath}`);
    logger_1.log.info(`|  Activity log  : ${activityPath}`);
    logger_1.log.info('+----------------------------------------------------------+');
    const reachable = await pingBackend(s.backendUrl);
    const icon = reachable ? '[OK]' : '[X]';
    const statusText = reachable ? 'Backend REACHABLE' : 'Backend UNREACHABLE';
    const msg = `GenAI LOC Tracker active — ${icon} ${statusText}: ${s.backendUrl}. Tools: ${toolsSummary}.`;
    projectService?.projectLogger.logActivity(`Startup ping -> backend ${reachable ? 'REACHABLE' : 'UNREACHABLE'} | tools=${toolsSummary}`);
    if (reachable) {
        vscode.window.showInformationMessage(msg);
    }
    else {
        vscode.window.showWarningMessage(msg);
    }
}
async function testBackend() {
    const s = (0, settings_1.snapshot)();
    const toolsSummary = (0, genaiToolDetector_1.detectAll)().join(', ') || 'none detected';
    // Send a real test event through the dispatcher.
    let backendResult = 'skipped (no project service)';
    if (projectService) {
        const testEvt = (0, model_1.newPayload)({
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
            eventTimestamp: (0, model_1.nowIsoSeconds)(),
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
    }
    else {
        vscode.window.showErrorMessage(msg, { modal: false });
    }
    logger_1.log.info('Test backend: ' + msg.replace(/\n/g, ' | '));
}
function pingBackend(eventsUrl) {
    return new Promise(resolve => {
        try {
            const health = eventsUrl.replace(/\/api\/v1\/genai-loc\/events.*/, '/actuator/health');
            const parsed = url.parse(health);
            const isHttps = parsed.protocol === 'https:';
            const lib = isHttps ? https : http;
            const opts = {
                method: 'GET',
                protocol: parsed.protocol ?? 'http:',
                host: parsed.hostname ?? 'localhost',
                port: parsed.port ?? (isHttps ? 443 : 80),
                path: parsed.path ?? '/',
                timeout: 3000,
            };
            const req = lib.request(opts, res => {
                const code = res.statusCode ?? 0;
                logger_1.log.info(`Backend ping ${health} -> HTTP ${code}`);
                res.resume();
                resolve(code < 500);
            });
            req.on('error', err => {
                logger_1.log.warn(`Backend ping failed: ${err.message}`);
                resolve(false);
            });
            req.on('timeout', () => {
                req.destroy(new Error('ping timeout'));
                resolve(false);
            });
            req.end();
        }
        catch (e) {
            logger_1.log.warn(`Backend ping exception: ${e.message}`);
            resolve(false);
        }
    });
}
//# sourceMappingURL=extension.js.map