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
exports.isExtensionActive = isExtensionActive;
exports.detectAll = detectAll;
exports.detectPrimary = detectPrimary;
exports.isCopilotInstalled = isCopilotInstalled;
exports.isClaudeInstalled = isClaudeInstalled;
exports.isChatGptInstalled = isChatGptInstalled;
exports.isGeminiInstalled = isGeminiInstalled;
exports.resolveAnyInstalledTool = resolveAnyInstalledTool;
const vscode = __importStar(require("vscode"));
const logger_1 = require("./logger");
/**
 * GenAiToolDetector — VS Code equivalent of the IntelliJ detector.
 *
 * Detects which AI coding-assistant extensions are installed and enabled
 * in the running VS Code instance. Returns canonical tool names that match
 * the backend contract (COPILOT, CLAUDE, etc.).
 */
const KNOWN_TOOLS = [
    ['COPILOT', 'GitHub.copilot'],
    ['COPILOT', 'GitHub.copilot-chat'],
    ['CLAUDE', 'anthropic.claude-code'],
    ['CLAUDE', 'Anthropic.claude-code'],
    ['CLAUDE', 'anthropic.claude-vscode'],
    ['CLAUDE', 'saoudrizwan.claude-dev'], // Cline (Claude Dev)
    ['CLAUDE', 'AmazonWebServices.amazon-q-vscode'], // Amazon Q (Claude-based)
    ['CLAUDE', 'AmazonWebServices.aws-toolkit-vscode'],
    ['CHATGPT', 'openai.chatgpt'],
    ['CHATGPT', 'genieai.chatgpt-vscode'],
    ['GEMINI', 'Google.geminicodeassist'],
    ['GEMINI', 'google.geminicodeassist'],
    ['CODEWHISPERER', 'AmazonWebServices.aws-toolkit-vscode'],
    ['TABNINE', 'TabNine.tabnine-vscode'],
    ['CODEIUM', 'Codeium.codeium'],
    ['CONTINUE', 'Continue.continue'],
];
function isExtensionActive(extensionId) {
    const ext = vscode.extensions.getExtension(extensionId);
    return ext !== undefined;
}
function detectAll() {
    const found = [];
    for (const [tool, extId] of KNOWN_TOOLS) {
        if (isExtensionActive(extId) && !found.includes(tool)) {
            logger_1.log.info(`GenAiToolDetector: detected extension [${extId}] -> tool=${tool}`);
            found.push(tool);
        }
    }
    if (found.length === 0) {
        logger_1.log.warn('GenAiToolDetector: no known GenAI extensions detected, defaulting to OTHER');
    }
    else {
        logger_1.log.info(`GenAiToolDetector: all detected tools -> ${found.join(', ')}`);
    }
    return found;
}
function detectPrimary() {
    const all = detectAll();
    const primary = all.length > 0 ? all[0] : 'OTHER';
    logger_1.log.info(`GenAiToolDetector: primary tool detected -> ${primary}`);
    return primary;
}
function isCopilotInstalled() {
    return isExtensionActive('GitHub.copilot')
        || isExtensionActive('GitHub.copilot-chat');
}
function isClaudeInstalled() {
    return isExtensionActive('anthropic.claude-code')
        || isExtensionActive('Anthropic.claude-code')
        || isExtensionActive('saoudrizwan.claude-dev')
        || isExtensionActive('AmazonWebServices.amazon-q-vscode');
}
function isChatGptInstalled() {
    return isExtensionActive('openai.chatgpt')
        || isExtensionActive('genieai.chatgpt-vscode');
}
function isGeminiInstalled() {
    return isExtensionActive('Google.geminicodeassist')
        || isExtensionActive('google.geminicodeassist');
}
/**
 * Returns the first detected AI tool of ANY family, or null if none.
 * Used by silent-change detection (Tier 2.6 from IntelliJ port).
 */
function resolveAnyInstalledTool() {
    if (isCopilotInstalled()) {
        return 'COPILOT';
    }
    if (isClaudeInstalled()) {
        return 'CLAUDE';
    }
    if (isChatGptInstalled()) {
        return 'CHATGPT';
    }
    if (isGeminiInstalled()) {
        return 'GEMINI';
    }
    return null;
}
//# sourceMappingURL=genaiToolDetector.js.map