/**
 * FileChange — per-file LOC entry inside a multi-file LOC event.
 */
export interface FileChange {
    filePath: string;
    fileName: string;
    className: string;
    linesAdded: number;
    linesModified: number;
    linesDeleted: number;
    /** Estimated LLM input (prompt) tokens for this file's change. */
    inputTokens: number;
    /** Estimated LLM output (completion) tokens for this file's change. */
    outputTokens: number;
}

export function makeFileChange(
    filePath: string,
    fileName: string,
    linesAdded: number,
    linesModified: number,
    linesDeleted: number,
    inputTokens = 0,
    outputTokens = 0,
): FileChange {
    const idx = fileName.lastIndexOf('.');
    const className = idx > 0 ? fileName.substring(0, idx) : fileName;
    return { filePath, fileName, className, linesAdded, linesModified, linesDeleted, inputTokens, outputTokens };
}

/**
 * LOCRequestPayload — mirrors the IntelliJ plugin's backend contract exactly.
 * Serialized to JSON for HTTP POST to the LOC backend.
 */
export interface LOCRequestPayload {
    developerId: string;
    developerName: string;
    projectId: string;
    sprintId: string | null;
    filePath: string;
    fileName: string;
    className: string;
    ideType: string;
    genAiTool: string;
    developmentMode: string;
    linesAdded: number;
    linesModified: number;
    linesDeleted: number;
    genAiGenerated: boolean;
    genAiConfidenceScore: number | null;
    eventTimestamp: string;
    sessionId: string;
    llmModel: string | null;
    agentName: string | null;
    acceptedLocation: string | null;
    fileChanges: FileChange[];
    totalFilesUpdated: number;
    totalFilesAdded: number;
    totalFilesDeleted: number;
    /** Aggregated estimated LLM input (prompt) tokens across all files in this event. */
    inputTokens: number;
    /** Aggregated estimated LLM output (completion) tokens across all files in this event. */
    outputTokens: number;
}

export function newPayload(init: Partial<LOCRequestPayload> & {
    developerId: string;
    developerName: string;
    projectId: string;
    filePath: string;
    fileName: string;
    sessionId: string;
    eventTimestamp: string;
}): LOCRequestPayload {
    const fileName = init.fileName;
    const idx = fileName.lastIndexOf('.');
    const className = init.className ?? (idx > 0 ? fileName.substring(0, idx) : fileName);

    const fileChanges = init.fileChanges ?? [];
    if (fileChanges.length === 0) {
        fileChanges.push({
            filePath: init.filePath,
            fileName,
            className,
            linesAdded: init.linesAdded ?? 0,
            linesModified: init.linesModified ?? 0,
            linesDeleted: init.linesDeleted ?? 0,
            inputTokens: init.inputTokens ?? 0,
            outputTokens: init.outputTokens ?? 0,
        });
    }

    return {
        developerId: init.developerId,
        developerName: init.developerName,
        projectId: init.projectId,
        sprintId: init.sprintId ?? null,
        filePath: init.filePath,
        fileName,
        className,
        ideType: init.ideType ?? 'VSCODE',
        genAiTool: init.genAiTool ?? 'NONE',
        developmentMode: init.developmentMode ?? 'BROWNFIELD',
        linesAdded: init.linesAdded ?? 0,
        linesModified: init.linesModified ?? 0,
        linesDeleted: init.linesDeleted ?? 0,
        genAiGenerated: init.genAiGenerated ?? false,
        genAiConfidenceScore: init.genAiConfidenceScore ?? null,
        eventTimestamp: init.eventTimestamp,
        sessionId: init.sessionId,
        llmModel: init.llmModel ?? null,
        agentName: init.agentName ?? null,
        acceptedLocation: init.acceptedLocation ?? null,
        fileChanges,
        totalFilesUpdated: init.totalFilesUpdated ?? 0,
        totalFilesAdded: init.totalFilesAdded ?? 0,
        totalFilesDeleted: init.totalFilesDeleted ?? 0,
        inputTokens: init.inputTokens ?? 0,
        outputTokens: init.outputTokens ?? 0,
    };
}

export function nowIsoSeconds(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T`
        + `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}