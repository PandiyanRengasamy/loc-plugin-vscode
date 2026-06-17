import { LOCRequestPayload } from './model';
import { log } from './logger';

/**
 * PendingLocEvent — VS Code analogue of PendingLocEvent.java.
 *
 * Holds AI-generated LOC events parked while we wait for the user to
 * confirm an AI suggestion (e.g. by pressing Tab to accept inline-completion
 * or by clicking "Keep All" in Copilot Chat). Drained by command handlers or
 * by a TTL sweep.
 */
const TTL_MS = 60_000;

interface Entry {
    request: LOCRequestPayload;
    createdAt: number;
}

const PENDING = new Map<string, Entry>();

function fileName(p: string): string {
    const sep = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return sep >= 0 ? p.substring(sep + 1) : p;
}

export function store(filePath: string, req: LOCRequestPayload): void {
    const replaced = PENDING.has(filePath);
    PENDING.set(filePath, { request: req, createdAt: Date.now() });
    log.info(`PendingLocEvent.store: file=${fileName(filePath)} +lines=${req.linesAdded} `
        + `~lines=${req.linesModified} tool=${req.genAiTool}${replaced ? ' [OVERWRITE]' : ''}`);
}

export function consume(filePath: string): LOCRequestPayload | null {
    const entry = PENDING.get(filePath);
    PENDING.delete(filePath);
    if (!entry) {
        return null;
    }
    if (Date.now() - entry.createdAt > TTL_MS) {
        log.info(`PendingLocEvent.consume: expired entry discarded for ${fileName(filePath)}`);
        return null;
    }
    log.info(`PendingLocEvent.consume: returning pending event for ${fileName(filePath)} `
        + `age=${Date.now() - entry.createdAt}ms`);
    return entry.request;
}

export function consumeLatest(): LOCRequestPayload | null {
    if (PENDING.size === 0) { return null; }
    let latestKey: string | null = null;
    let latestTs = -1;
    for (const [k, v] of PENDING.entries()) {
        if (Date.now() - v.createdAt <= TTL_MS && v.createdAt > latestTs) {
            latestTs = v.createdAt;
            latestKey = k;
        }
    }
    if (!latestKey) {
        PENDING.clear();
        return null;
    }
    return consume(latestKey);
}

export function discard(filePath: string): void {
    if (PENDING.delete(filePath)) {
        log.info(`PendingLocEvent.discard: pending event for ${fileName(filePath)} dropped`);
    }
}

export function size(): number {
    return PENDING.size;
}

export function clearAll(): void {
    PENDING.clear();
    log.info('PendingLocEvent.clearAll: all pending events cleared');
}

/** Periodic TTL sweep — wired up in extension.activate(). */
export function sweepExpired(): void {
    const cutoff = Date.now() - TTL_MS;
    for (const [k, v] of PENDING.entries()) {
        if (v.createdAt < cutoff) {
            PENDING.delete(k);
            log.info(`PendingLocEvent.sweepExpired: dropped expired entry ${fileName(k)}`);
        }
    }
}