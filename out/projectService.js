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
exports.ProjectService = void 0;
exports.projectIdOr = projectIdOr;
exports.genaiLocDirFor = genaiLocDirFor;
const vscode = __importStar(require("vscode"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const crypto = __importStar(require("crypto"));
const projectEventLogger_1 = require("./projectEventLogger");
const eventDispatcher_1 = require("./eventDispatcher");
const logger_1 = require("./logger");
/**
 * ProjectService — one instance per VS Code window.
 *
 * Holds the EventDispatcher and ProjectEventLogger for the current workspace,
 * mirroring GenAiLocProjectService.java. We use the first workspace folder as
 * the "project base path" when one exists; otherwise we fall back to the
 * user's home directory.
 */
class ProjectService {
    constructor() {
        this.sessionId = crypto.randomUUID();
        const folders = vscode.workspace.workspaceFolders;
        if (folders && folders.length > 0) {
            this.projectBasePath = folders[0].uri.fsPath;
            this.projectName = folders[0].name;
        }
        else {
            this.projectBasePath = os.homedir();
            this.projectName = 'no-workspace';
        }
        this.projectLogger = new projectEventLogger_1.ProjectEventLogger(this.projectBasePath, this.sessionId);
        this.dispatcher = new eventDispatcher_1.EventDispatcher(this.projectLogger);
        logger_1.log.info(`ProjectService initialised — project=${this.projectName} sessionId=${this.sessionId} `
            + `csv=${this.projectLogger.csvFilePath()} log=${this.projectLogger.activityLogPath()}`);
        this.projectLogger.logActivity(`Plugin started — sessionId=${this.sessionId} | project=${this.projectName}`);
    }
    enqueue(event) {
        logger_1.log.debug(`ProjectService.enqueue: file=${event.fileName} tool=${event.genAiTool}`);
        this.dispatcher.enqueue(event);
    }
    async flushNow() {
        logger_1.log.info('ProjectService.flushNow: triggered');
        await this.dispatcher.flush();
    }
    async replayFallback() {
        await this.dispatcher.replayFallback();
    }
    getStats() {
        return this.dispatcher.getStats();
    }
    dispose() {
        const stats = this.dispatcher.getStats();
        logger_1.log.info(`ProjectService disposing — final stats: ${stats} sessionId=${this.sessionId}`);
        this.projectLogger.logActivity(`Plugin stopped — final stats: ${stats}`);
        this.dispatcher.dispose();
    }
}
exports.ProjectService = ProjectService;
/**
 * Helper — derive `projectId` from settings or fall back to workspace name.
 */
function projectIdOr(fallback) {
    const folders = vscode.workspace.workspaceFolders;
    if (folders && folders.length > 0) {
        return folders[0].name;
    }
    return fallback || 'unknown';
}
/** Returns "<workspace>/.genai-loc" for documentation/UI purposes. */
function genaiLocDirFor(p) {
    return path.join(p, '.genai-loc');
}
//# sourceMappingURL=projectService.js.map