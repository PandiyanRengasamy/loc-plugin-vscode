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
exports.write = write;
exports.hasPending = hasPending;
exports.readAll = readAll;
exports.clear = clear;
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const model_1 = require("./model");
const logger_1 = require("./logger");
/**
 * CsvFallbackStore — VS Code equivalent of CsvFallbackStore.java.
 *
 * Writes unsent events to <user.home>/.genai-loc/fallback-YYYYMMDD.csv when the
 * backend is unreachable. EventDispatcher reads & replays the CSV once the
 * backend recovers and deletes it on success.
 */
const STORE_DIR = path.join(os.homedir(), '.genai-loc');
function dateStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}
function csvFile() {
    return path.join(STORE_DIR, `fallback-${dateStamp()}.csv`);
}
const HEADER = 'developerId,developerName,projectId,sprintId,filePath,fileName,className,'
    + 'ideType,genAiTool,developmentMode,'
    + 'linesAdded,linesModified,linesDeleted,'
    + 'genAiGenerated,genAiConfidenceScore,eventTimestamp,sessionId';
function escape(val) {
    if (val === null || val === undefined) {
        return '';
    }
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
        return '"' + val.replace(/"/g, '""') + '"';
    }
    return val;
}
function unescape(val) {
    if (!val) {
        return '';
    }
    let s = val.trim();
    if (s.startsWith('"') && s.endsWith('"')) {
        s = s.substring(1, s.length - 1).replace(/""/g, '"');
    }
    return s;
}
function toCsvRow(e) {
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
    ].join(',');
}
function fromCsvRow(row) {
    // Handle quoted fields by splitting respecting quotes.
    const cells = [];
    let current = '';
    let inQuote = false;
    for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === '"') {
            if (inQuote && row[i + 1] === '"') {
                current += '"';
                i++;
            }
            else {
                inQuote = !inQuote;
            }
        }
        else if (ch === ',' && !inQuote) {
            cells.push(current);
            current = '';
        }
        else {
            current += ch;
        }
    }
    cells.push(current);
    return (0, model_1.newPayload)({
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
    });
}
function write(events) {
    try {
        if (!fs.existsSync(STORE_DIR)) {
            fs.mkdirSync(STORE_DIR, { recursive: true });
        }
        const file = csvFile();
        const exists = fs.existsSync(file);
        const stream = fs.createWriteStream(file, { flags: 'a' });
        if (!exists) {
            stream.write(HEADER + '\n');
            logger_1.log.info(`CsvFallbackStore: created new fallback file -> ${file}`);
        }
        for (const e of events) {
            stream.write(toCsvRow(e) + '\n');
        }
        stream.end();
        logger_1.log.warn(`CsvFallbackStore: wrote ${events.length} events to fallback CSV -> ${file}`);
    }
    catch (e) {
        logger_1.log.error(`CsvFallbackStore: failed to write fallback CSV -> ${e.message}`);
    }
}
function hasPending() {
    return fs.existsSync(csvFile());
}
function readAll() {
    const file = csvFile();
    if (!fs.existsSync(file)) {
        return [];
    }
    try {
        const content = fs.readFileSync(file, 'utf8');
        const lines = content.split(/\r?\n/);
        const events = [];
        let first = true;
        for (const line of lines) {
            if (first) {
                first = false;
                continue;
            }
            if (!line.trim()) {
                continue;
            }
            try {
                events.push(fromCsvRow(line));
            }
            catch (e) {
                logger_1.log.warn(`CsvFallbackStore: skipping malformed row -> ${line}`);
            }
        }
        logger_1.log.info(`CsvFallbackStore: read ${events.length} pending events from ${file}`);
        return events;
    }
    catch (e) {
        logger_1.log.error(`CsvFallbackStore: failed to read fallback CSV -> ${e.message}`);
        return [];
    }
}
function clear() {
    try {
        const file = csvFile();
        if (fs.existsSync(file)) {
            fs.unlinkSync(file);
            logger_1.log.info(`CsvFallbackStore: fallback CSV cleared -> ${file}`);
        }
    }
    catch (e) {
        logger_1.log.error(`CsvFallbackStore: failed to delete fallback CSV -> ${e.message}`);
    }
}
//# sourceMappingURL=csvFallbackStore.js.map