import * as fs from 'fs';
import * as path from 'path';
import { LOCRequestPayload } from './model';
import { log } from './logger';

/**
 * ProjectEventLogger — writes per-workspace CSV + activity log under
 *   <workspace>/.genai-loc/events-YYYYMMDD.csv
 *   <workspace>/.genai-loc/plugin-activity.log
 *
 * VS Code analogue of ProjectEventLogger.java.
 */
const DIR_NAME = '.genai-loc';
const ACTIVITY_LOG = 'plugin-activity.log';

const CSV_HEADER =
    'timestamp,developerId,developerName,projectId,sprintId,'
    + 'fileName,filePath,ideType,genAiTool,developmentMode,'
    + 'linesAdded,linesModified,linesDeleted,'
    + 'genAiGenerated,confidenceScore,sessionId,status';

function ts(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} `
        + `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function dateStamp(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

function escape(val: string | null | undefined): string {
    if (val === null || val === undefined) { return ''; }
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
        return '"' + val.replace(/"/g, '""') + '"';
    }
    return val;
}

export class ProjectEventLogger {
    private readonly logDir: string;
    private readonly activityLogFile: string;

    constructor(projectBasePath: string, sessionId: string) {
        this.logDir = path.join(projectBasePath, DIR_NAME);
        this.activityLogFile = path.join(this.logDir, ACTIVITY_LOG);
        this.init(projectBasePath, sessionId);
    }

    private init(projectBasePath: string, sessionId: string): void {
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
            log.info(`ProjectEventLogger: initialized — dir=${this.logDir}`);
        } catch (e) {
            log.warn(`ProjectEventLogger: init failed — ${(e as Error).message}`);
        }
    }

    logEvent(event: LOCRequestPayload, status: string): void {
        const tsNow = ts();
        const file = this.csvFilePath();
        try {
            if (!fs.existsSync(this.logDir)) {
                fs.mkdirSync(this.logDir, { recursive: true });
            }
            const exists = fs.existsSync(file);
            const row =
                `${escape(tsNow)},`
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
        } catch (e) {
            log.warn(`ProjectEventLogger: failed to write CSV — ${(e as Error).message}`);
        }
        const flag = event.genAiGenerated ? '[AI]    ' : '[manual]';
        this.appendActivity(`${tsNow} | ${status} | ${flag} | tool=${event.genAiTool} `
            + `| +lines=${event.linesAdded} ~lines=${event.linesModified} | file=${event.fileName}`);
    }

    logActivity(message: string): void {
        this.appendActivity(`${ts()} | ${message}`);
    }

    private appendActivity(line: string): void {
        try {
            if (!fs.existsSync(this.logDir)) {
                fs.mkdirSync(this.logDir, { recursive: true });
            }
            fs.appendFileSync(this.activityLogFile, line + '\n');
        } catch (e) {
            log.warn(`ProjectEventLogger: failed to write activity log — ${(e as Error).message}`);
        }
    }

    csvFilePath(): string {
        return path.join(this.logDir, `events-${dateStamp()}.csv`);
    }

    activityLogPath(): string {
        return this.activityLogFile;
    }
}