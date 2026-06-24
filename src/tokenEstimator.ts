/**
 * TokenEstimator — estimates LLM input (prompt) and output (completion) tokens
 * for a GenAI code-generation event.
 *
 * The VS Code plugin has no direct access to the LLM provider's token-usage API,
 * so these values are *estimates* derived from the code that was changed and the
 * file context the model worked against. The approximation uses the common GPT
 * rule of thumb of ~4 characters per token for English text and source code.
 */

/** Approx characters per token (OpenAI/GPT rule of thumb for English & code). */
export const CHARS_PER_TOKEN = 4;

/** Default characters-per-line when the real average cannot be computed. */
export const DEFAULT_CHARS_PER_LINE = 40;

/**
 * Fixed token overhead representing the system / instruction prompt that always
 * accompanies a code-generation request.
 */
export const PROMPT_OVERHEAD_TOKENS = 20;

/** Estimate tokens from a raw character count (>= 0). */
export function estimateTokensFromChars(charCount: number): number {
    if (!charCount || charCount <= 0) {
        return 0;
    }
    return Math.ceil(charCount / CHARS_PER_TOKEN);
}

/**
 * Estimate input (prompt) tokens from the file context the model saw before
 * generating, plus a fixed instruction-prompt overhead.
 *
 * @param contextChars number of characters in the file before the change
 */
export function estimateInputTokens(contextChars: number): number {
    return estimateTokensFromChars(Math.max(0, contextChars)) + PROMPT_OVERHEAD_TOKENS;
}

/**
 * Estimate output (completion) tokens from the amount of code the model
 * produced — the larger of the generated character count or the
 * added/modified line volume.
 *
 * @param generatedChars  characters inserted by the AI
 * @param addedLines      lines added by the AI
 * @param modifiedLines   lines modified by the AI
 * @param avgCharsPerLine average characters per line in the file
 */
export function estimateOutputTokens(
    generatedChars: number,
    addedLines = 0,
    modifiedLines = 0,
    avgCharsPerLine: number = DEFAULT_CHARS_PER_LINE,
): number {
    const cpl = avgCharsPerLine > 0 ? avgCharsPerLine : DEFAULT_CHARS_PER_LINE;
    const byChars = Math.max(0, generatedChars);
    const byLines = Math.round(Math.max(0, addedLines + modifiedLines) * cpl);
    return estimateTokensFromChars(Math.max(byChars, byLines));
}

