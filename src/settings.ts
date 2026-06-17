import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { log } from './logger';

/**
 * Settings — VS Code analogue of GenAiLocSettings.
 *
 * Resolution order for each value:
 *   1. VS Code workspace/user setting (`genaiLoc.*` keys)
 *   2. `genai-loc.properties` in user home  (%USERPROFILE%\genai-loc.properties)
 *   3. `genai-loc.properties` in workspace root
 *   4. Hard-coded default
 */
export interface SettingsSnapshot {
    backendUrl: string;
    developerId: string;
    developerName: string;
    projectId: string;
    sprintId: string;
    defaultGenAiTool: string;
    enabled: boolean;
    batchSize: number;
    flushIntervalSeconds: number;
    genAiLineThreshold: number;
}

const PROPS_FILE = 'genai-loc.properties';

let cachedProps: Record<string, string> | undefined;

function readProps(): Record<string, string> {
    if (cachedProps) {
        return cachedProps;
    }
    const candidates: string[] = [];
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
                const map: Record<string, string> = {};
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
                log.info(`Settings: loaded properties from ${file}`);
                cachedProps = map;
                return map;
            }
        } catch (e) {
            log.warn(`Settings: failed to read ${file} — ${(e as Error).message}`);
        }
    }
    log.warn(`Settings: ${PROPS_FILE} not found in user home / workspace — using defaults only`);
    cachedProps = {};
    return cachedProps;
}

function strFromProps(key: string, fallback: string): string {
    const v = readProps()[key];
    return v !== undefined && v !== '' ? v : fallback;
}

function intFromProps(key: string, fallback: number): number {
    const v = readProps()[key];
    if (v === undefined || v === '') {
        return fallback;
    }
    const n = parseInt(v, 10);
    return isNaN(n) ? fallback : n;
}

function boolFromProps(key: string, fallback: boolean): boolean {
    const v = readProps()[key];
    if (v === undefined || v === '') {
        return fallback;
    }
    return v.toLowerCase() === 'true';
}

function settingOrProps<T>(
    cfgKey: string,
    propsKey: string,
    type: 'string' | 'int' | 'bool',
    hardDefault: T
): T {
    const cfg = vscode.workspace.getConfiguration('genaiLoc');
    const raw = cfg.get<T>(cfgKey);
    if (raw !== undefined && raw !== null && (typeof raw !== 'string' || raw !== '')) {
        return raw;
    }
    switch (type) {
        case 'string':
            return strFromProps(propsKey, hardDefault as unknown as string) as unknown as T;
        case 'int':
            return intFromProps(propsKey, hardDefault as unknown as number) as unknown as T;
        case 'bool':
            return boolFromProps(propsKey, hardDefault as unknown as boolean) as unknown as T;
    }
}

export function snapshot(): SettingsSnapshot {
    return {
        backendUrl: settingOrProps<string>('backendUrl', 'backend.url', 'string',
            'http://localhost:8080/api/v1/genai-loc/events'),
        developerId: settingOrProps<string>('developerId', 'developer.id', 'string',
            os.userInfo().username || ''),
        developerName: settingOrProps<string>('developerName', 'developer.name', 'string', ''),
        projectId: settingOrProps<string>('projectId', 'project.id', 'string', ''),
        sprintId: settingOrProps<string>('sprintId', 'sprint.id', 'string', ''),
        defaultGenAiTool: settingOrProps<string>('defaultGenAiTool', 'default.genai.tool', 'string', ''),
        enabled: settingOrProps<boolean>('enabled', 'plugin.enabled', 'bool', true),
        batchSize: settingOrProps<number>('batchSize', 'batch.size', 'int', 1),
        flushIntervalSeconds: settingOrProps<number>('flushIntervalSeconds', 'flush.interval.seconds', 'int', 10),
        genAiLineThreshold: settingOrProps<number>('genAiLineThreshold', 'genai.line.threshold', 'int', 3),
    };
}

export function invalidatePropsCache(): void {
    cachedProps = undefined;
}

export function onSettingsChanged(listener: () => void): vscode.Disposable {
    return vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('genaiLoc')) {
            log.info('Settings: configuration changed — notifying listeners');
            listener();
        }
    });
}