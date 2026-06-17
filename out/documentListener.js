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
exports.invalidateIdentityCache = invalidateIdentityCache;
exports.registerDocumentListener = registerDocumentListener;
const vscode = __importStar(require("vscode"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const model_1 = require("./model");
const settings_1 = require("./settings");
const genaiToolDetector_1 = require("./genaiToolDetector");
const pending = __importStar(require("./pendingLocEvent"));
const logger_1 = require("./logger");
/**
 * DocumentListener — VS Code analogue of GenAiDocumentListenerImpl.java.
 *
 * Listens to `workspace.onDidChangeTextDocument` and classifies each edit as
 * either GenAI-generated (bulk insertion ≥ threshold while a GenAI extension
 * is installed) or manual. Mirrors the multi-tier detection strategy of the
 * IntelliJ plugin.
 */
// ── Thresholds ─────────────────────────────────────────────────────────────
const THRESHOLD_EXPLICIT = 1;
const THRESHOLD_KEEP = 1;
const THRESHOLD_SILENT_CHARS = 5;
const THRESHOLD_PASSIVE = 3;
const THRESHOLD_CLAUDE_PASSIVE = 5;
const THRESHOLD_CHATGPT_PASSIVE = 5;
const MIN_CHARS_BYPASS_EARLY_EXIT = 5;
function countNewlines(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) {
        if (s.charCodeAt(i) === 10) {
            n++;
        }
    }
    return n;
}
function confidence(insertedNewlines, threshold) {
    return Math.min(0.97, 0.70 + (insertedNewlines - threshold) * 0.02);
}
function result(isAi, tool, nl, threshold) {
    return { isGenAi: isAi, tool, confidence: confidence(nl, threshold) };
}
function detectGenAi(activeTool, insertedNewlines, insertedChars, _newText, configuredThreshold) {
    // Tier-2 / 2.5 / 2.6 — VS Code has no direct "command name" attached to a
    // text-document change, so we collapse the IntelliJ command-name tiers into
    // plugin-presence + size heuristics.
    if ((0, genaiToolDetector_1.isCopilotInstalled)()
        && (insertedNewlines >= THRESHOLD_KEEP && insertedChars >= THRESHOLD_SILENT_CHARS
            || insertedChars >= MIN_CHARS_BYPASS_EARLY_EXIT && insertedNewlines === 0
                && insertedChars >= 20)) {
        return result(true, 'COPILOT', Math.max(insertedNewlines, 1), THRESHOLD_KEEP);
    }
    if ((0, genaiToolDetector_1.isCopilotInstalled)() && insertedNewlines >= THRESHOLD_PASSIVE) {
        return result(true, 'COPILOT', insertedNewlines, THRESHOLD_PASSIVE);
    }
    if ((0, genaiToolDetector_1.isClaudeInstalled)() && insertedNewlines >= THRESHOLD_CLAUDE_PASSIVE) {
        return result(true, 'CLAUDE', insertedNewlines, THRESHOLD_CLAUDE_PASSIVE);
    }
    if ((0, genaiToolDetector_1.isChatGptInstalled)() && insertedNewlines >= THRESHOLD_CHATGPT_PASSIVE) {
        return result(true, 'CHATGPT', insertedNewlines, THRESHOLD_CHATGPT_PASSIVE);
    }
    if ((0, genaiToolDetector_1.isGeminiInstalled)() && insertedNewlines >= THRESHOLD_PASSIVE) {
        return result(true, 'GEMINI', insertedNewlines, THRESHOLD_PASSIVE);
    }
    // Tier-2.6 silent — any AI extension installed + meaningful insertion.
    if (insertedChars >= MIN_CHARS_BYPASS_EARLY_EXIT) {
        const anyTool = (0, genaiToolDetector_1.resolveAnyInstalledTool)();
        if (anyTool) {
            return result(true, anyTool, Math.max(insertedNewlines, 1), THRESHOLD_KEEP);
        }
    }
    // Fallback — configured tool + configured threshold.
    if (activeTool !== 'NONE' && activeTool !== 'OTHER' && insertedNewlines >= configuredThreshold) {
        return result(true, activeTool, insertedNewlines, configuredThreshold);
    }
    return { isGenAi: false, tool: activeTool, confidence: 0 };
}
let cachedTool = null;
let cachedIdentity = null;
function resolveActiveTool(configured) {
    if (cachedTool === null) {
        cachedTool = configured && configured.length > 0 ? configured : (0, genaiToolDetector_1.detectPrimary)();
    }
    return cachedTool;
}
function resolveDeveloperIdentity() {
    if (cachedIdentity) {
        return cachedIdentity;
    }
    const s = (0, settings_1.snapshot)();
    if (s.developerId) {
        cachedIdentity = [s.developerId, s.developerName || s.developerId];
        logger_1.log.info(`DocumentListener | identity from settings: id=${cachedIdentity[0]}`);
        return cachedIdentity;
    }
    const osUser = os.userInfo().username || 'unknown';
    const domainUser = process.env.USERNAME ?? osUser;
    const domain = process.env.USERDOMAIN ?? '';
    const id = domainUser || osUser;
    const name = domain ? `${domain}/${osUser}` : osUser;
    cachedIdentity = [id, name];
    logger_1.log.info(`DocumentListener | identity from OS: id=${id} name=${name}`);
    return cachedIdentity;
}
function invalidateIdentityCache() {
    cachedTool = null;
    cachedIdentity = null;
}
/**
 * Track prior line counts per file path. We use this — rather than reading the
 * pre-change document state — because VS Code only gives us the post-change
 * document on `onDidChangeTextDocument`.
 */
const priorLineCounts = new Map();
function registerDocumentListener(svc) {
    // Seed prior counts for already-open docs.
    for (const doc of vscode.workspace.textDocuments) {
        if (doc.uri.scheme === 'file') {
            priorLineCounts.set(doc.uri.fsPath, doc.lineCount);
        }
    }
    const openSub = vscode.workspace.onDidOpenTextDocument(doc => {
        if (doc.uri.scheme === 'file') {
            priorLineCounts.set(doc.uri.fsPath, doc.lineCount);
        }
    });
    const closeSub = vscode.workspace.onDidCloseTextDocument(doc => {
        if (doc.uri.scheme === 'file') {
            priorLineCounts.delete(doc.uri.fsPath);
        }
    });
    const changeSub = vscode.workspace.onDidChangeTextDocument(e => {
        try {
            handleChange(e, svc);
        }
        catch (err) {
            logger_1.log.error(`DocumentListener: error handling change ${err.message}`);
        }
    });
    return {
        dispose: () => {
            openSub.dispose();
            closeSub.dispose();
            changeSub.dispose();
            priorLineCounts.clear();
        },
    };
}
function handleChange(e, svc) {
    const s = (0, settings_1.snapshot)();
    if (!s.enabled) {
        return;
    }
    if (e.document.uri.scheme !== 'file') {
        return;
    }
    if (e.contentChanges.length === 0) {
        return;
    }
    const filePath = e.document.uri.fsPath;
    const fileName = path.basename(filePath);
    const currentLines = e.document.lineCount;
    const priorLines = priorLineCounts.get(filePath) ?? currentLines;
    // Aggregate the change set (Copilot/Claude inserts may arrive as one
    // multi-line content change).
    let insertedChars = 0;
    let removedChars = 0;
    let insertedNewlines = 0;
    let removedNewlines = 0;
    for (const c of e.contentChanges) {
        insertedChars += c.text.length;
        removedChars += c.rangeLength;
        insertedNewlines += countNewlines(c.text);
        removedNewlines += c.range.end.line - c.range.start.line;
    }
    const linesAdded = Math.max(0, currentLines - priorLines);
    const linesDeleted = Math.max(0, priorLines - currentLines);
    const linesModified = (removedNewlines > 0 && insertedNewlines > 0)
        ? Math.min(removedNewlines, insertedNewlines)
        : 0;
    const significantCharChange = insertedChars >= MIN_CHARS_BYPASS_EARLY_EXIT;
    if (linesAdded === 0 && linesModified === 0 && !significantCharChange) {
        priorLineCounts.set(filePath, currentLines);
        return;
    }
    logger_1.log.info(`RAW-CHANGE file=${fileName} +nl=${insertedNewlines} +chars=${insertedChars} `
        + `linesAdded=${linesAdded} linesMod=${linesModified} copilot=${(0, genaiToolDetector_1.isCopilotInstalled)()}`);
    const newTextSample = e.contentChanges.map(c => c.text).join('');
    const det = detectGenAi(resolveActiveTool(s.defaultGenAiTool), insertedNewlines, insertedChars, newTextSample, s.genAiLineThreshold);
    logger_1.log.info(`file=${fileName} +lines=${linesAdded} ~lines=${linesModified} -lines=${linesDeleted} `
        + `+chars=${insertedChars} -chars=${removedChars} | tool=${det.tool} `
        + `genAi=${det.isGenAi} conf=${det.confidence.toFixed(2)} insertedNL=${insertedNewlines}`);
    // Build event ────────────────────────────────────────────────────────────
    const [devId, devName] = resolveDeveloperIdentity();
    const projectId = s.projectId || svc.projectName || 'unknown';
    const sprintId = s.sprintId || null;
    const devMode = priorLines <= 1 ? 'GREENFIELD' : 'BROWNFIELD';
    let reportedLinesAdded = linesAdded;
    let reportedLinesModified = linesModified;
    if (det.isGenAi && linesAdded === 0 && linesModified === 0 && insertedNewlines > 0) {
        reportedLinesModified = insertedNewlines;
    }
    const ev = (0, model_1.newPayload)({
        developerId: devId,
        developerName: devName,
        projectId,
        sprintId,
        filePath,
        fileName,
        ideType: 'VSCODE',
        genAiTool: det.isGenAi ? det.tool : 'NONE',
        developmentMode: devMode,
        linesAdded: reportedLinesAdded,
        linesModified: reportedLinesModified,
        linesDeleted,
        genAiGenerated: det.isGenAi,
        genAiConfidenceScore: det.isGenAi ? det.confidence : null,
        eventTimestamp: (0, model_1.nowIsoSeconds)(),
        sessionId: svc.sessionId,
        acceptedLocation: 'CODE_EDITOR',
    });
    if (reportedLinesAdded > 0 && reportedLinesModified === 0 && linesDeleted === 0) {
        ev.totalFilesAdded = 1;
    }
    else if (linesDeleted > 0 && reportedLinesAdded === 0 && reportedLinesModified === 0) {
        ev.totalFilesDeleted = 1;
    }
    else {
        ev.totalFilesUpdated = 1;
    }
    // Dispatch logic — parallel to IntelliJ:
    //   • Copilot detection → park as pending so a follow-up "Keep All"
    //     consumer can confirm before sending. In VS Code we also auto-flush
    //     after a short delay since there is no global mouse listener.
    //   • All other AI tools / explicit changes → send immediately.
    const isCopilotEvent = det.isGenAi && det.tool === 'COPILOT';
    if (isCopilotEvent) {
        pending.store(filePath, ev);
        showDetectionNotification(det.tool, fileName, linesAdded, linesModified, insertedNewlines);
        // Auto-confirm Copilot insertion after a short grace period — VS Code
        // has no "Keep All" event we can hook universally.
        setTimeout(() => {
            const drained = pending.consume(filePath);
            if (drained) {
                svc.enqueue(drained);
                void svc.flushNow();
            }
        }, 1500);
    }
    else if (det.isGenAi) {
        svc.enqueue(ev);
        showDetectionNotification(det.tool, fileName, linesAdded, linesModified, insertedNewlines);
        void svc.flushNow();
    }
    else {
        svc.enqueue(ev);
    }
    priorLineCounts.set(filePath, currentLines);
}
function showDetectionNotification(tool, fileName, linesAdded, linesModified, insertedNewlines) {
    const effective = linesAdded > 0 ? linesAdded
        : (linesModified > 0 ? linesModified : insertedNewlines);
    const action = linesAdded > 0 ? 'added' : 'kept/modified';
    const msg = `GenAI LOC: Detected ${tool} code in ${fileName} (${effective} lines ${action}).`;
    vscode.window.setStatusBarMessage(msg, 4000);
}
//# sourceMappingURL=documentListener.js.map