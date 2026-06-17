"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.store = store;
exports.consume = consume;
exports.consumeLatest = consumeLatest;
exports.discard = discard;
exports.size = size;
exports.clearAll = clearAll;
exports.sweepExpired = sweepExpired;
const logger_1 = require("./logger");
/**
 * PendingLocEvent — VS Code analogue of PendingLocEvent.java.
 *
 * Holds AI-generated LOC events parked while we wait for the user to
 * confirm an AI suggestion (e.g. by pressing Tab to accept inline-completion
 * or by clicking "Keep All" in Copilot Chat). Drained by command handlers or
 * by a TTL sweep.
 */
const TTL_MS = 60000;
const PENDING = new Map();
function fileName(p) {
    const sep = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return sep >= 0 ? p.substring(sep + 1) : p;
}
function store(filePath, req) {
    const replaced = PENDING.has(filePath);
    PENDING.set(filePath, { request: req, createdAt: Date.now() });
    logger_1.log.info(`PendingLocEvent.store: file=${fileName(filePath)} +lines=${req.linesAdded} `
        + `~lines=${req.linesModified} tool=${req.genAiTool}${replaced ? ' [OVERWRITE]' : ''}`);
}
function consume(filePath) {
    const entry = PENDING.get(filePath);
    PENDING.delete(filePath);
    if (!entry) {
        return null;
    }
    if (Date.now() - entry.createdAt > TTL_MS) {
        logger_1.log.info(`PendingLocEvent.consume: expired entry discarded for ${fileName(filePath)}`);
        return null;
    }
    logger_1.log.info(`PendingLocEvent.consume: returning pending event for ${fileName(filePath)} `
        + `age=${Date.now() - entry.createdAt}ms`);
    return entry.request;
}
function consumeLatest() {
    if (PENDING.size === 0) {
        return null;
    }
    let latestKey = null;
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
function discard(filePath) {
    if (PENDING.delete(filePath)) {
        logger_1.log.info(`PendingLocEvent.discard: pending event for ${fileName(filePath)} dropped`);
    }
}
function size() {
    return PENDING.size;
}
function clearAll() {
    PENDING.clear();
    logger_1.log.info('PendingLocEvent.clearAll: all pending events cleared');
}
/** Periodic TTL sweep — wired up in extension.activate(). */
function sweepExpired() {
    const cutoff = Date.now() - TTL_MS;
    for (const [k, v] of PENDING.entries()) {
        if (v.createdAt < cutoff) {
            PENDING.delete(k);
            logger_1.log.info(`PendingLocEvent.sweepExpired: dropped expired entry ${fileName(k)}`);
        }
    }
}
//# sourceMappingURL=pendingLocEvent.js.map