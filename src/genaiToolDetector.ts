import * as vscode from 'vscode';
import { log } from './logger';

/**
 * GenAiToolDetector — VS Code equivalent of the IntelliJ detector.
 *
 * Detects which AI coding-assistant extensions are installed and enabled
 * in the running VS Code instance. Returns canonical tool names that match
 * the backend contract (COPILOT, CLAUDE, etc.).
 */
const KNOWN_TOOLS: Array<[string, string]> = [
    ['COPILOT', 'GitHub.copilot'],
    ['COPILOT', 'GitHub.copilot-chat'],
    ['CLAUDE', 'anthropic.claude-code'],
    ['CLAUDE', 'Anthropic.claude-code'],
    ['CLAUDE', 'anthropic.claude-vscode'],
    ['CLAUDE', 'saoudrizwan.claude-dev'],            // Cline (Claude Dev)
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

export function isExtensionActive(extensionId: string): boolean {
    const ext = vscode.extensions.getExtension(extensionId);
    return ext !== undefined;
}

export function detectAll(): string[] {
    const found: string[] = [];
    for (const [tool, extId] of KNOWN_TOOLS) {
        if (isExtensionActive(extId) && !found.includes(tool)) {
            log.info(`GenAiToolDetector: detected extension [${extId}] -> tool=${tool}`);
            found.push(tool);
        }
    }
    if (found.length === 0) {
        log.warn('GenAiToolDetector: no known GenAI extensions detected, defaulting to OTHER');
    } else {
        log.info(`GenAiToolDetector: all detected tools -> ${found.join(', ')}`);
    }
    return found;
}

export function detectPrimary(): string {
    const all = detectAll();
    const primary = all.length > 0 ? all[0] : 'OTHER';
    log.info(`GenAiToolDetector: primary tool detected -> ${primary}`);
    return primary;
}

export function isCopilotInstalled(): boolean {
    return isExtensionActive('GitHub.copilot')
        || isExtensionActive('GitHub.copilot-chat');
}

export function isClaudeInstalled(): boolean {
    return isExtensionActive('anthropic.claude-code')
        || isExtensionActive('Anthropic.claude-code')
        || isExtensionActive('saoudrizwan.claude-dev')
        || isExtensionActive('AmazonWebServices.amazon-q-vscode');
}

export function isChatGptInstalled(): boolean {
    return isExtensionActive('openai.chatgpt')
        || isExtensionActive('genieai.chatgpt-vscode');
}

export function isGeminiInstalled(): boolean {
    return isExtensionActive('Google.geminicodeassist')
        || isExtensionActive('google.geminicodeassist');
}

/**
 * Returns the first detected AI tool of ANY family, or null if none.
 * Used by silent-change detection (Tier 2.6 from IntelliJ port).
 */
export function resolveAnyInstalledTool(): string | null {
    if (isCopilotInstalled()) { return 'COPILOT'; }
    if (isClaudeInstalled())  { return 'CLAUDE'; }
    if (isChatGptInstalled()) { return 'CHATGPT'; }
    if (isGeminiInstalled())  { return 'GEMINI'; }
    return null;
}