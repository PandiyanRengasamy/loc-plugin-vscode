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
exports.ProjectEventLogger = void 0;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const logger_1 = require("./logger");
/**
 * ProjectEventLogger — writes per-workspace CSV + activity log under
 *   <workspace>/.genai-loc/events-YYYYMMDD.csv
 *   <workspace>/.genai-loc/plugin-activity.log
 *
 * VS Code analogue of ProjectEventLogger.java.
 */
const DIR_NAME = '.genai-loc';
const ACTIVITY_LOG = 'plugin-activity.log';
const CSV_HEADER = 'timestamp,developerId,developerName,projectId,sprintId,'
    + 'fileName,filePath,ideType,genAiTool,developmentMode,'
    + 'linesAdded,linesModified,linesDeleted,'
    + 'genAiGenerated,confidenceScore,sessionId,status';
function ts() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} `
        + `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function dateStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}
function escape(val) {
    if (val === null || val === undefined) {
        return '';
    }
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
        return '"' + val.replace(/"/g, '""') + '"';
    }
    return val;
}
class ProjectEventLogger {
    constructor(projectBasePath, sessionId) {
        this.logDir = path.join(projectBasePath, DIR_NAME);
        this.activityLogFile = path.join(this.logDir, ACTIVITY_LOG);
        this.init(projectBasePath, sessionId);
    }
    init(projectBasePath, sessionId) {
        try {
            if (!fs.existsSync(this.logDir)) {
                fs.mkdirSync(this.logDir, { recursive: true });
            }
            const tsNow = ts();
            const sep = '='.repeat(70);
            const header = `${sep}\n`
                + `${tsNow} | GenAI LOC Tracker STARTED\n`
                + `${tsNow} | Project     : ${projectBasePath}\n`
                + `${tsNow} | Session ID  : ${sessionId}\n`
                + `${tsNow} | CSV file    : ${this.csvFilePath()}\n`
                + `${sep}`;
            this.appendActivity(header);
            logger_1.log.info(`ProjectEventLogger: initialized — dir=${this.logDir}`);
        }
        catch (e) {
            logger_1.log.warn(`ProjectEventLogger: init failed — ${e.message}`);
        }
    }
    logEvent(event, status) {
        const tsNow = ts();
        const file = this.csvFilePath();
        try {
            if (!fs.existsSync(this.logDir)) {
                fs.mkdirSync(this.logDir, { recursive: true });
            }
            const exists = fs.existsSync(file);
            const row = `${escape(tsNow)},`
                + `${escape(event.developerId)},`
                + `${escape(event.developerName)},`
                + `${escape(event.projectId)},`
                + `${escape(event.sprintId ?? '')},`
                + `${escape(event.fileName)},`
                + `${escape(event.filePath)},`
                + `${escape(event.ideType)},`
                + `${escape(event.genAiTool)},`
                + `${escape(event.developmentMode)},`
                + `${event.linesAdded},`
                + `${event.linesModified},`
                + `${event.linesDeleted},`
                + `${event.genAiGenerated},`
                + `${event.genAiConfidenceScore !== null ? event.genAiConfidenceScore : ''},`
                + `${escape(event.sessionId)},`
                + `${escape(status)}`;
            const data = (exists ? '' : CSV_HEADER + '\n') + row + '\n';
            fs.appendFileSync(file, data);
        }
        catch (e) {
            logger_1.log.warn(`ProjectEventLogger: failed to write CSV — ${e.message}`);
        }
        const flag = event.genAiGenerated ? '[AI]    ' : '[manual]';
        this.appendActivity(`${tsNow} | ${status} | ${flag} | tool=${event.genAiTool} `
            + `| +lines=${event.linesAdded} ~lines=${event.linesModified} | file=${event.fileName}`);
    }
    logActivity(message) {
        this.appendActivity(`${ts()} | ${message}`);
    }
    appendActivity(line) {
        try {
            if (!fs.existsSync(this.logDir)) {
                fs.mkdirSync(this.logDir, { recursive: true });
            }
            fs.appendFileSync(this.activityLogFile, line + '\n');
        }
        catch (e) {
            logger_1.log.warn(`ProjectEventLogger: failed to write activity log — ${e.message}`);
        }
    }
    csvFilePath() {
        return path.join(this.logDir, `events-${dateStamp()}.csv`);
    }
    activityLogPath() {
        return this.activityLogFile;
    }
}
exports.ProjectEventLogger = ProjectEventLogger;
//# sourceMappingURL=projectEventLogger.js.map