import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { LOCRequestPayload, newPayload } from './model';
import { log } from './logger';

/**
 * CsvFallbackStore — VS Code equivalent of CsvFallbackStore.java.
 *
 * Writes unsent events to <user.home>/.genai-loc/fallback-YYYYMMDD.csv when the
 * backend is unreachable. EventDispatcher reads & replays the CSV once the
 * backend recovers and deletes it on success.
 */
const STORE_DIR = path.join(os.homedir(), '.genai-loc');

function dateStamp(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

function csvFile(): string {
    return path.join(STORE_DIR, `fallback-${dateStamp()}.csv`);
}

const HEADER =
    'developerId,developerName,projectId,sprintId,filePath,fileName,className,'
    + 'ideType,genAiTool,developmentMode,'
    + 'linesAdded,linesModified,linesDeleted,'
    + 'genAiGenerated,genAiConfidenceScore,eventTimestamp,sessionId,'
    + 'inputTokens,outputTokens';

function escape(val: string | null | undefined): string {
    if (val === null || val === undefined) {
        return '';
    }
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
        return '"' + val.replace(/"/g, '""') + '"';
    }
    return val;
}

function unescape(val: string): string {
    if (!val) { return ''; }
    let s = val.trim();
    if (s.startsWith('"') && s.endsWith('"')) {
        s = s.substring(1, s.length - 1).replace(/""/g, '"');
    }
    return s;
}

function toCsvRow(e: LOCRequestPayload): string {
    return [
        escape(e.developerId),
        escape(e.developerName),
        escape(e.projectId),
        escape(e.sprintId ?? ''),
        escape(e.filePath),
        escape(e.fileName),
        escape(e.className),
        escape(e.ideType),
        escape(e.genAiTool),
        escape(e.developmentMode),
        String(e.linesAdded),
        String(e.linesModified),
        String(e.linesDeleted),
        String(e.genAiGenerated),
        e.genAiConfidenceScore !== null ? String(e.genAiConfidenceScore) : '',
        escape(e.eventTimestamp),
        escape(e.sessionId),
        String(e.inputTokens ?? 0),
        String(e.outputTokens ?? 0),
    ].join(',');
}

function fromCsvRow(row: string): LOCRequestPayload {
    // Handle quoted fields by splitting respecting quotes.
    const cells: string[] = [];
    let current = '';
    let inQuote = false;
    for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === '"') {
            if (inQuote && row[i + 1] === '"') {
                current += '"';
                i++;
            } else {
                inQuote = !inQuote;
            }
        } else if (ch === ',' && !inQuote) {
            cells.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    cells.push(current);

    return newPayload({
        developerId: unescape(cells[0]),
        developerName: unescape(cells[1]),
        projectId: unescape(cells[2]),
        sprintId: unescape(cells[3]) || null,
        filePath: unescape(cells[4]),
        fileName: unescape(cells[5]),
        className: unescape(cells[6]),
        ideType: unescape(cells[7]),
        genAiTool: unescape(cells[8]),
        developmentMode: unescape(cells[9]),
        linesAdded: parseInt(cells[10], 10) || 0,
        linesModified: parseInt(cells[11], 10) || 0,
        linesDeleted: parseInt(cells[12], 10) || 0,
        genAiGenerated: cells[13] === 'true',
        genAiConfidenceScore: cells[14] ? parseFloat(cells[14]) : null,
        eventTimestamp: unescape(cells[15]),
        sessionId: unescape(cells[16]),
        inputTokens: parseInt(cells[17], 10) || 0,
        outputTokens: parseInt(cells[18], 10) || 0,
    });
}

export function write(events: LOCRequestPayload[]): void {
    try {
        if (!fs.existsSync(STORE_DIR)) {
            fs.mkdirSync(STORE_DIR, { recursive: true });
        }
        const file = csvFile();
        const exists = fs.existsSync(file);
        const stream = fs.createWriteStream(file, { flags: 'a' });
        if (!exists) {
            stream.write(HEADER + '\n');
            log.info(`CsvFallbackStore: created new fallback file -> ${file}`);
        }
        for (const e of events) {
            stream.write(toCsvRow(e) + '\n');
        }
        stream.end();
        log.warn(`CsvFallbackStore: wrote ${events.length} events to fallback CSV -> ${file}`);
    } catch (e) {
        log.error(`CsvFallbackStore: failed to write fallback CSV -> ${(e as Error).message}`);
    }
}

export function hasPending(): boolean {
    return fs.existsSync(csvFile());
}

export function readAll(): LOCRequestPayload[] {
    const file = csvFile();
    if (!fs.existsSync(file)) {
        return [];
    }
    try {
        const content = fs.readFileSync(file, 'utf8');
        const lines = content.split(/\r?\n/);
        const events: LOCRequestPayload[] = [];
        let first = true;
        for (const line of lines) {
            if (first) { first = false; continue; }
            if (!line.trim()) { continue; }
            try {
                events.push(fromCsvRow(line));
            } catch (e) {
                log.warn(`CsvFallbackStore: skipping malformed row -> ${line}`);
            }
        }
        log.info(`CsvFallbackStore: read ${events.length} pending events from ${file}`);
        return events;
    } catch (e) {
        log.error(`CsvFallbackStore: failed to read fallback CSV -> ${(e as Error).message}`);
        return [];
    }
}

export function clear(): void {
    try {
        const file = csvFile();
        if (fs.existsSync(file)) {
            fs.unlinkSync(file);
            log.info(`CsvFallbackStore: fallback CSV cleared -> ${file}`);
        }
    } catch (e) {
        log.error(`CsvFallbackStore: failed to delete fallback CSV -> ${(e as Error).message}`);
    }
}