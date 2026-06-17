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
exports.EventDispatcher = void 0;
const http = __importStar(require("http"));
const https = __importStar(require("https"));
const url = __importStar(require("url"));
const settings_1 = require("./settings");
const csv = __importStar(require("./csvFallbackStore"));
const logger_1 = require("./logger");
/**
 * EventDispatcher — batches & posts LOC events to the backend REST API.
 * Mirrors EventDispatcher.java behaviour: per-event POST, CSV fallback on
 * failure, auto-replay on backend recovery, retry-after-delay loop.
 */
class EventDispatcher {
    constructor(projectLogger) {
        this.projectLogger = projectLogger;
        this.queue = [];
        this.sentTotal = 0;
        this.failTotal = 0;
        this.serviceDown = false;
        this.disposed = false;
        const s = (0, settings_1.snapshot)();
        logger_1.log.info(`EventDispatcher initialised — batchSize=${s.batchSize} backendUrl=${s.backendUrl}`);
        projectLogger.logActivity(`EventDispatcher started — batchSize=${s.batchSize}`);
        this.scheduleFlushTimer(s.flushIntervalSeconds);
    }
    scheduleFlushTimer(intervalSec) {
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
        }
        this.flushTimer = setInterval(() => {
            if (this.queue.length > 0) {
                this.flush().catch(err => logger_1.log.error('EventDispatcher: timer flush failed: ' + err.message));
            }
        }, Math.max(1000, intervalSec * 1000));
    }
    enqueue(event) {
        const s = (0, settings_1.snapshot)();
        if (!s.enabled) {
            logger_1.log.info(`EventDispatcher.enqueue — plugin disabled, dropped file=${event.fileName}`);
            return;
        }
        this.queue.push(event);
        logger_1.log.info(`EventDispatcher.enqueue — queued file=${event.fileName} tool=${event.genAiTool} `
            + `+lines=${event.linesAdded} ~lines=${event.linesModified} genAi=${event.genAiGenerated} `
            + `queueSize=${this.queue.length}`);
        if (this.queue.length >= s.batchSize) {
            logger_1.log.info(`EventDispatcher.enqueue — batch threshold reached, flushing now`);
            void this.flush();
        }
    }
    async flush() {
        if (this.queue.length === 0) {
            return;
        }
        const s = (0, settings_1.snapshot)();
        const batch = this.queue.splice(0, this.queue.length);
        const singleUrl = s.backendUrl;
        logger_1.log.info(`EventDispatcher.flush — START: flushing ${batch.length} event(s) to ${singleUrl}`);
        let okCount = 0;
        let failCount = 0;
        const failed = [];
        for (const e of batch) {
            const payloadJson = JSON.stringify(this.buildStandardPayload(e));
            logger_1.log.info(`EventDispatcher.flush — POST file=${e.fileName} payloadLen=${payloadJson.length}`);
            try {
                const status = await this.post(singleUrl, payloadJson);
                if (status >= 200 && status < 300) {
                    okCount++;
                    this.sentTotal++;
                    this.projectLogger.logEvent(e, 'SENT');
                    logger_1.log.info(`EventDispatcher.flush — POST OK: file=${e.fileName} httpStatus=${status} `
                        + `totalSent=${this.sentTotal}`);
                }
                else {
                    failCount++;
                    failed.push(e);
                    this.projectLogger.logEvent(e, `FALLBACK(HTTP-${status})`);
                    logger_1.log.warn(`EventDispatcher.flush — POST FAILED file=${e.fileName} httpStatus=${status}`);
                }
            }
            catch (err) {
                failCount++;
                failed.push(e);
                this.projectLogger.logEvent(e, 'FALLBACK(ERROR)');
                logger_1.log.warn(`EventDispatcher.flush — POST ERROR file=${e.fileName} error=${err.message}`);
            }
        }
        logger_1.log.info(`EventDispatcher.flush — END: ok=${okCount} failed=${failCount} totalSent=${this.sentTotal} `
            + `serviceDown=${this.serviceDown}`);
        if (okCount > 0) {
            this.projectLogger.logActivity(`Flush OK — ${okCount} event(s) -> ${singleUrl} | total=${this.sentTotal}`);
            if (this.serviceDown && failCount === 0) {
                this.serviceDown = false;
                logger_1.log.info('EventDispatcher.flush — backend recovered, scheduling fallback replay');
                this.projectLogger.logActivity('Backend recovered — replaying fallback CSV');
                void this.replayFallback();
            }
        }
        if (failCount > 0) {
            this.serviceDown = true;
            csv.write(failed);
            logger_1.log.warn(`EventDispatcher.flush — ${failCount} event(s) written to CSV fallback`);
            this.projectLogger.logActivity(`Flush partial failure — ${failCount} -> fallback, ${okCount} OK`);
            for (const fe of failed) {
                const json = JSON.stringify(this.buildStandardPayload(fe));
                this.retryAfterDelay(singleUrl, json, [fe]);
            }
        }
    }
    async replayFallback() {
        if (!csv.hasPending()) {
            logger_1.log.info('EventDispatcher.replayFallback — no pending CSV events');
            return;
        }
        const pending = csv.readAll();
        if (pending.length === 0) {
            logger_1.log.info('EventDispatcher.replayFallback — CSV empty, clearing');
            csv.clear();
            return;
        }
        const s = (0, settings_1.snapshot)();
        logger_1.log.info(`EventDispatcher.replayFallback — START: replaying ${pending.length} event(s)`);
        this.projectLogger.logActivity(`Replaying ${pending.length} fallback events...`);
        const urlStr = pending.length === 1
            ? s.backendUrl
            : s.backendUrl.replace('/events', '/events/batch');
        const payload = pending.length === 1
            ? this.buildStandardPayload(pending[0])
            : { events: pending.map(e => this.buildStandardPayload(e)) };
        const json = JSON.stringify(payload);
        try {
            const status = await this.post(urlStr, json);
            if (status >= 200 && status < 300) {
                this.sentTotal += pending.length;
                this.serviceDown = false;
                csv.clear();
                for (const e of pending) {
                    this.projectLogger.logEvent(e, 'REPLAYED');
                }
                this.projectLogger.logActivity(`Replay OK — ${pending.length} delivered, CSV cleared`);
                logger_1.log.info(`EventDispatcher.replayFallback — OK: ${pending.length} delivered, CSV cleared`);
            }
            else {
                this.projectLogger.logActivity(`Replay HTTP ${status} — CSV retained`);
                logger_1.log.warn(`EventDispatcher.replayFallback — FAILED httpStatus=${status}`);
            }
        }
        catch (err) {
            this.projectLogger.logActivity(`Replay ERROR — ${err.message}`);
            logger_1.log.warn(`EventDispatcher.replayFallback — ERROR ${err.message}`);
        }
    }
    getStats() {
        return `Sent=${this.sentTotal} Failed=${this.failTotal} Pending=${this.queue.length} `
            + `CsvFallback=${csv.hasPending() ? 'yes' : 'no'}`;
    }
    dispose() {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        logger_1.log.info(`EventDispatcher.dispose — flushing remaining queue (size=${this.queue.length})`);
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
            this.flushTimer = undefined;
        }
        void this.flush().catch(err => logger_1.log.warn('EventDispatcher.dispose: final flush error ' + err.message));
        logger_1.log.info(`EventDispatcher.dispose — DONE. finalStats=${this.getStats()}`);
    }
    // ── Private ──────────────────────────────────────────────────────────────
    buildStandardPayload(e) {
        return {
            developerId: e.developerId,
            developerName: e.developerName,
            projectId: e.projectId,
            sprintId: e.sprintId,
            filePath: e.filePath,
            fileName: e.fileName,
            className: e.className,
            ideType: e.ideType ?? 'VSCODE',
            genAiTool: e.genAiTool ?? 'NONE',
            developmentMode: e.developmentMode ?? 'BROWNFIELD',
            linesAdded: e.linesAdded,
            linesModified: e.linesModified,
            linesDeleted: e.linesDeleted,
            genAiGenerated: e.genAiGenerated,
            genAiConfidenceScore: e.genAiConfidenceScore,
            eventTimestamp: e.eventTimestamp,
            sessionId: e.sessionId,
            llmModel: e.llmModel,
            agentName: e.agentName,
            acceptedLocation: e.acceptedLocation,
            fileChanges: e.fileChanges,
            totalFilesUpdated: e.totalFilesUpdated,
            totalFilesAdded: e.totalFilesAdded,
            totalFilesDeleted: e.totalFilesDeleted,
        };
    }
    post(targetUrl, body) {
        return new Promise((resolve, reject) => {
            try {
                const parsed = url.parse(targetUrl);
                const isHttps = parsed.protocol === 'https:';
                const lib = isHttps ? https : http;
                const opts = {
                    method: 'POST',
                    protocol: parsed.protocol ?? 'http:',
                    host: parsed.hostname ?? 'localhost',
                    port: parsed.port ?? (isHttps ? 443 : 80),
                    path: parsed.path ?? '/',
                    timeout: 10000,
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                        'Content-Length': Buffer.byteLength(body),
                    },
                };
                const req = lib.request(opts, res => {
                    const status = res.statusCode ?? 0;
                    const chunks = [];
                    res.on('data', c => chunks.push(c));
                    res.on('end', () => {
                        const text = Buffer.concat(chunks).toString('utf8');
                        if (status >= 200 && status < 300) {
                            logger_1.log.info(`EventDispatcher.post — Response OK status=${status} body=${text.slice(0, 200)}`);
                        }
                        else {
                            logger_1.log.warn(`EventDispatcher.post — Response ERR status=${status} body=${text.slice(0, 200)}`);
                        }
                        resolve(status);
                    });
                });
                req.on('error', err => reject(err));
                req.on('timeout', () => req.destroy(new Error('Request timed out after 10s')));
                req.write(body);
                req.end();
            }
            catch (e) {
                reject(e);
            }
        });
    }
    retryAfterDelay(targetUrl, json, batch) {
        logger_1.log.info(`EventDispatcher.retryAfterDelay — scheduling retry in 5s for ${batch.length} event(s)`);
        setTimeout(async () => {
            try {
                const status = await this.post(targetUrl, json);
                if (status >= 200 && status < 300) {
                    this.sentTotal += batch.length;
                    for (const e of batch) {
                        this.projectLogger.logEvent(e, 'RETRY-OK');
                    }
                    this.projectLogger.logActivity(`Retry OK — ${batch.length} delivered`);
                    logger_1.log.info(`EventDispatcher.retryAfterDelay — RETRY OK: ${batch.length} delivered`);
                }
                else {
                    this.failTotal += batch.length;
                    this.projectLogger.logActivity(`Retry FAILED HTTP ${status}`);
                    logger_1.log.error(`EventDispatcher.retryAfterDelay — RETRY FAILED httpStatus=${status}`);
                }
            }
            catch (err) {
                this.failTotal += batch.length;
                this.projectLogger.logActivity(`Retry ERROR — ${err.message}`);
                logger_1.log.error(`EventDispatcher.retryAfterDelay — RETRY ERROR: ${err.message}`);
            }
        }, 5000);
    }
}
exports.EventDispatcher = EventDispatcher;
//# sourceMappingURL=eventDispatcher.js.map