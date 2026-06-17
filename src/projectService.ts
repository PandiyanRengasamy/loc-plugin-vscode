import * as vscode from 'vscode';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import { ProjectEventLogger } from './projectEventLogger';
import { EventDispatcher } from './eventDispatcher';
import { LOCRequestPayload } from './model';
import { log } from './logger';

/**
 * ProjectService — one instance per VS Code window.
 *
 * Holds the EventDispatcher and ProjectEventLogger for the current workspace,
 * mirroring GenAiLocProjectService.java. We use the first workspace folder as
 * the "project base path" when one exists; otherwise we fall back to the
 * user's home directory.
 */
export class ProjectService implements vscode.Disposable {
    readonly sessionId: string = crypto.randomUUID();
    readonly projectName: string;
    readonly projectBasePath: string;
    readonly projectLogger: ProjectEventLogger;
    readonly dispatcher: EventDispatcher;

    constructor() {
        const folders = vscode.workspace.workspaceFolders;
        if (folders && folders.length > 0) {
            this.projectBasePath = folders[0].uri.fsPath;
            this.projectName = folders[0].name;
        } else {
            this.projectBasePath = os.homedir();
            this.projectName = 'no-workspace';
        }
        this.projectLogger = new ProjectEventLogger(this.projectBasePath, this.sessionId);
        this.dispatcher = new EventDispatcher(this.projectLogger);

        log.info(`ProjectService initialised — project=${this.projectName} sessionId=${this.sessionId} `
            + `csv=${this.projectLogger.csvFilePath()} log=${this.projectLogger.activityLogPath()}`);
        this.projectLogger.logActivity(`Plugin started — sessionId=${this.sessionId} | project=${this.projectName}`);
    }

    enqueue(event: LOCRequestPayload): void {
        log.debug(`ProjectService.enqueue: file=${event.fileName} tool=${event.genAiTool}`);
        this.dispatcher.enqueue(event);
    }

    async flushNow(): Promise<void> {
        log.info('ProjectService.flushNow: triggered');
        await this.dispatcher.flush();
    }

    async replayFallback(): Promise<void> {
        await this.dispatcher.replayFallback();
    }

    getStats(): string {
        return this.dispatcher.getStats();
    }

    dispose(): void {
        const stats = this.dispatcher.getStats();
        log.info(`ProjectService disposing — final stats: ${stats} sessionId=${this.sessionId}`);
        this.projectLogger.logActivity(`Plugin stopped — final stats: ${stats}`);
        this.dispatcher.dispose();
    }
}

/**
 * Helper — derive `projectId` from settings or fall back to workspace name.
 */
export function projectIdOr(fallback: string): string {
    const folders = vscode.workspace.workspaceFolders;
    if (folders && folders.length > 0) {
        return folders[0].name;
    }
    return fallback || 'unknown';
}

/** Returns "<workspace>/.genai-loc" for documentation/UI purposes. */
export function genaiLocDirFor(p: string): string {
    return path.join(p, '.genai-loc');
}