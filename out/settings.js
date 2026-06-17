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
exports.snapshot = snapshot;
exports.invalidatePropsCache = invalidatePropsCache;
exports.onSettingsChanged = onSettingsChanged;
const vscode = __importStar(require("vscode"));
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const logger_1 = require("./logger");
const PROPS_FILE = 'genai-loc.properties';
let cachedProps;
function readProps() {
    if (cachedProps) {
        return cachedProps;
    }
    const candidates = [];
    candidates.push(path.join(os.homedir(), PROPS_FILE));
    const ws = vscode.workspace.workspaceFolders;
    if (ws && ws.length > 0) {
        candidates.push(path.join(ws[0].uri.fsPath, PROPS_FILE));
    }
    candidates.push(path.join(process.cwd(), PROPS_FILE));
    for (const file of candidates) {
        try {
            if (fs.existsSync(file)) {
                const content = fs.readFileSync(file, 'utf8');
                const map = {};
                for (const raw of content.split(/\r?\n/)) {
                    const line = raw.trim();
                    if (!line || line.startsWith('#') || line.startsWith('!')) {
                        continue;
                    }
                    const eq = line.indexOf('=');
                    if (eq <= 0) {
                        continue;
                    }
                    const key = line.substring(0, eq).trim();
                    const val = line.substring(eq + 1).trim();
                    map[key] = val;
                }
                logger_1.log.info(`Settings: loaded properties from ${file}`);
                cachedProps = map;
                return map;
            }
        }
        catch (e) {
            logger_1.log.warn(`Settings: failed to read ${file} — ${e.message}`);
        }
    }
    logger_1.log.warn(`Settings: ${PROPS_FILE} not found in user home / workspace — using defaults only`);
    cachedProps = {};
    return cachedProps;
}
function strFromProps(key, fallback) {
    const v = readProps()[key];
    return v !== undefined && v !== '' ? v : fallback;
}
function intFromProps(key, fallback) {
    const v = readProps()[key];
    if (v === undefined || v === '') {
        return fallback;
    }
    const n = parseInt(v, 10);
    return isNaN(n) ? fallback : n;
}
function boolFromProps(key, fallback) {
    const v = readProps()[key];
    if (v === undefined || v === '') {
        return fallback;
    }
    return v.toLowerCase() === 'true';
}
function settingOrProps(cfgKey, propsKey, type, hardDefault) {
    const cfg = vscode.workspace.getConfiguration('genaiLoc');
    const raw = cfg.get(cfgKey);
    if (raw !== undefined && raw !== null && (typeof raw !== 'string' || raw !== '')) {
        return raw;
    }
    switch (type) {
        case 'string':
            return strFromProps(propsKey, hardDefault);
        case 'int':
            return intFromProps(propsKey, hardDefault);
        case 'bool':
            return boolFromProps(propsKey, hardDefault);
    }
}
function snapshot() {
    return {
        backendUrl: settingOrProps('backendUrl', 'backend.url', 'string', 'http://localhost:8080/api/v1/genai-loc/events'),
        developerId: settingOrProps('developerId', 'developer.id', 'string', os.userInfo().username || ''),
        developerName: settingOrProps('developerName', 'developer.name', 'string', ''),
        projectId: settingOrProps('projectId', 'project.id', 'string', ''),
        sprintId: settingOrProps('sprintId', 'sprint.id', 'string', ''),
        defaultGenAiTool: settingOrProps('defaultGenAiTool', 'default.genai.tool', 'string', ''),
        enabled: settingOrProps('enabled', 'plugin.enabled', 'bool', true),
        batchSize: settingOrProps('batchSize', 'batch.size', 'int', 1),
        flushIntervalSeconds: settingOrProps('flushIntervalSeconds', 'flush.interval.seconds', 'int', 10),
        genAiLineThreshold: settingOrProps('genAiLineThreshold', 'genai.line.threshold', 'int', 3),
    };
}
function invalidatePropsCache() {
    cachedProps = undefined;
}
function onSettingsChanged(listener) {
    return vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('genaiLoc')) {
            logger_1.log.info('Settings: configuration changed — notifying listeners');
            listener();
        }
    });
}
//# sourceMappingURL=settings.js.map