import * as http from 'http';
import * as https from 'https';
import * as url from 'url';
import * as vscode from 'vscode';
import { LOCRequestPayload } from './model';
import { snapshot } from './settings';
import * as csv from './csvFallbackStore';
import { ProjectEventLogger } from './projectEventLogger';
import { log } from './logger';

/**
 * EventDispatcher — batches & posts LOC events to the backend REST API.
 * Mirrors EventDispatcher.java behaviour: per-event POST, CSV fallback on
 * failure, auto-replay on backend recovery, retry-after-delay loop.
 */
export class EventDispatcher implements vscode.Disposable {
    private queue: LOCRequestPayload[] = [];
    private sentTotal = 0;
    private failTotal = 0;
    private serviceDown = false;
    private flushTimer: NodeJS.Timeout | undefined;
    private disposed = false;

    constructor(private readonly projectLogger: ProjectEventLogger) {
        const s = snapshot();
        log.info(`EventDispatcher initialised — batchSize=${s.batchSize} backendUrl=${s.backendUrl}`);
        projectLogger.logActivity(`EventDispatcher started — batchSize=${s.batchSize}`);
        this.scheduleFlushTimer(s.flushIntervalSeconds);
    }

    private scheduleFlushTimer(intervalSec: number): void {
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
        }
        this.flushTimer = setInterval(() => {
            if (this.queue.length > 0) {
                this.flush().catch(err => log.error('EventDispatcher: timer flush failed: ' + err.message));
            }
        }, Math.max(1000, intervalSec * 1000));
    }

    enqueue(event: LOCRequestPayload): void {
        const s = snapshot();
        if (!s.enabled) {
            log.info(`EventDispatcher.enqueue — plugin disabled, dropped file=${event.fileName}`);
            return;
        }
        this.queue.push(event);
        log.info(`EventDispatcher.enqueue — queued file=${event.fileName} tool=${event.genAiTool} `
            + `+lines=${event.linesAdded} ~lines=${event.linesModified} genAi=${event.genAiGenerated} `
            + `queueSize=${this.queue.length}`);
        if (this.queue.length >= s.batchSize) {
            log.info(`EventDispatcher.enqueue — batch threshold reached, flushing now`);
            void this.flush();
        }
    }

    async flush(): Promise<void> {
        if (this.queue.length === 0) {
            return;
        }
        const s = snapshot();
        const batch = this.queue.splice(0, this.queue.length);
        const singleUrl = s.backendUrl;
        log.info(`EventDispatcher.flush — START: flushing ${batch.length} event(s) to ${singleUrl}`);

        let okCount = 0;
        let failCount = 0;
        const failed: LOCRequestPayload[] = [];

        for (const e of batch) {
            const payloadJson = JSON.stringify(this.buildStandardPayload(e));
            log.info(`EventDispatcher.flush — POST file=${e.fileName} payloadLen=${payloadJson.length}`);
            try {
                const status = await this.post(singleUrl, payloadJson);
                if (status >= 200 && status < 300) {
                    okCount++;
                    this.sentTotal++;
                    this.projectLogger.logEvent(e, 'SENT');
                    log.info(`EventDispatcher.flush — POST OK: file=${e.fileName} httpStatus=${status} `
                        + `totalSent=${this.sentTotal}`);
                } else {
                    failCount++;
                    failed.push(e);
                    this.projectLogger.logEvent(e, `FALLBACK(HTTP-${status})`);
                    log.warn(`EventDispatcher.flush — POST FAILED file=${e.fileName} httpStatus=${status}`);
                }
            } catch (err) {
                failCount++;
                failed.push(e);
                this.projectLogger.logEvent(e, 'FALLBACK(ERROR)');
                log.warn(`EventDispatcher.flush — POST ERROR file=${e.fileName} error=${(err as Error).message}`);
            }
        }

        log.info(`EventDispatcher.flush — END: ok=${okCount} failed=${failCount} totalSent=${this.sentTotal} `
            + `serviceDown=${this.serviceDown}`);

        if (okCount > 0) {
            this.projectLogger.logActivity(`Flush OK — ${okCount} event(s) -> ${singleUrl} | total=${this.sentTotal}`);
            if (this.serviceDown && failCount === 0) {
                this.serviceDown = false;
                log.info('EventDispatcher.flush — backend recovered, scheduling fallback replay');
                this.projectLogger.logActivity('Backend recovered — replaying fallback CSV');
                void this.replayFallback();
            }
        }

        if (failCount > 0) {
            this.serviceDown = true;
            csv.write(failed);
            log.warn(`EventDispatcher.flush — ${failCount} event(s) written to CSV fallback`);
            this.projectLogger.logActivity(`Flush partial failure — ${failCount} -> fallback, ${okCount} OK`);
            for (const fe of failed) {
                const json = JSON.stringify(this.buildStandardPayload(fe));
                this.retryAfterDelay(singleUrl, json, [fe]);
            }
        }
    }

    async replayFallback(): Promise<void> {
        if (!csv.hasPending()) {
            log.info('EventDispatcher.replayFallback — no pending CSV events');
            return;
        }
        const pending = csv.readAll();
        if (pending.length === 0) {
            log.info('EventDispatcher.replayFallback — CSV empty, clearing');
            csv.clear();
            return;
        }
        const s = snapshot();
        log.info(`EventDispatcher.replayFallback — START: replaying ${pending.length} event(s)`);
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
                log.info(`EventDispatcher.replayFallback — OK: ${pending.length} delivered, CSV cleared`);
            } else {
                this.projectLogger.logActivity(`Replay HTTP ${status} — CSV retained`);
                log.warn(`EventDispatcher.replayFallback — FAILED httpStatus=${status}`);
            }
        } catch (err) {
            this.projectLogger.logActivity(`Replay ERROR — ${(err as Error).message}`);
            log.warn(`EventDispatcher.replayFallback — ERROR ${(err as Error).message}`);
        }
    }

    getStats(): string {
        return `Sent=${this.sentTotal} Failed=${this.failTotal} Pending=${this.queue.length} `
            + `CsvFallback=${csv.hasPending() ? 'yes' : 'no'}`;
    }

    dispose(): void {
        if (this.disposed) { return; }
        this.disposed = true;
        log.info(`EventDispatcher.dispose — flushing remaining queue (size=${this.queue.length})`);
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
            this.flushTimer = undefined;
        }
        void this.flush().catch(err =>
            log.warn('EventDispatcher.dispose: final flush error ' + err.message));
        log.info(`EventDispatcher.dispose — DONE. finalStats=${this.getStats()}`);
    }

    // ── Private ──────────────────────────────────────────────────────────────

    private buildStandardPayload(e: LOCRequestPayload): Record<string, unknown> {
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
            inputTokens: e.inputTokens,
            outputTokens: e.outputTokens,
        };
    }

    private post(targetUrl: string, body: string): Promise<number> {
        return new Promise((resolve, reject) => {
            try {
                const parsed = url.parse(targetUrl);
                const isHttps = parsed.protocol === 'https:';
                const lib = isHttps ? https : http;
                const opts: http.RequestOptions = {
                    method: 'POST',
                    protocol: parsed.protocol ?? 'http:',
                    host: parsed.hostname ?? 'localhost',
                    port: parsed.port ?? (isHttps ? 443 : 80),
                    path: parsed.path ?? '/',
                    timeout: 10_000,
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                        'Content-Length': Buffer.byteLength(body),
                    },
                };
                const req = lib.request(opts, res => {
                    const status = res.statusCode ?? 0;
                    const chunks: Buffer[] = [];
                    res.on('data', c => chunks.push(c));
                    res.on('end', () => {
                        const text = Buffer.concat(chunks).toString('utf8');
                        if (status >= 200 && status < 300) {
                            log.info(`EventDispatcher.post — Response OK status=${status} body=${text.slice(0, 200)}`);
                        } else {
                            log.warn(`EventDispatcher.post — Response ERR status=${status} body=${text.slice(0, 200)}`);
                        }
                        resolve(status);
                    });
                });
                req.on('error', err => reject(err));
                req.on('timeout', () => req.destroy(new Error('Request timed out after 10s')));
                req.write(body);
                req.end();
            } catch (e) {
                reject(e);
            }
        });
    }

    private retryAfterDelay(targetUrl: string, json: string, batch: LOCRequestPayload[]): void {
        log.info(`EventDispatcher.retryAfterDelay — scheduling retry in 5s for ${batch.length} event(s)`);
        setTimeout(async () => {
            try {
                const status = await this.post(targetUrl, json);
                if (status >= 200 && status < 300) {
                    this.sentTotal += batch.length;
                    for (const e of batch) {
                        this.projectLogger.logEvent(e, 'RETRY-OK');
                    }
                    this.projectLogger.logActivity(`Retry OK — ${batch.length} delivered`);
                    log.info(`EventDispatcher.retryAfterDelay — RETRY OK: ${batch.length} delivered`);
                } else {
                    this.failTotal += batch.length;
                    this.projectLogger.logActivity(`Retry FAILED HTTP ${status}`);
                    log.error(`EventDispatcher.retryAfterDelay — RETRY FAILED httpStatus=${status}`);
                }
            } catch (err) {
                this.failTotal += batch.length;
                this.projectLogger.logActivity(`Retry ERROR — ${(err as Error).message}`);
                log.error(`EventDispatcher.retryAfterDelay — RETRY ERROR: ${(err as Error).message}`);
            }
        }, 5000);
    }
}