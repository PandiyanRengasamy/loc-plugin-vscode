"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.makeFileChange = makeFileChange;
exports.newPayload = newPayload;
exports.nowIsoSeconds = nowIsoSeconds;
function makeFileChange(filePath, fileName, linesAdded, linesModified, linesDeleted) {
    const idx = fileName.lastIndexOf('.');
    const className = idx > 0 ? fileName.substring(0, idx) : fileName;
    return { filePath, fileName, className, linesAdded, linesModified, linesDeleted };
}
function newPayload(init) {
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
    };
}
function nowIsoSeconds() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T`
        + `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
//# sourceMappingURL=model.js.map