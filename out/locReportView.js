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
exports.LocReportViewProvider = void 0;
const vscode = __importStar(require("vscode"));
const http = __importStar(require("http"));
const https = __importStar(require("https"));
const url = __importStar(require("url"));
const settings_1 = require("./settings");
const genaiToolDetector_1 = require("./genaiToolDetector");
const logger_1 = require("./logger");
/**
 * LocReportViewProvider — VS Code Webview that mirrors the IntelliJ
 * LocReportPanel. Shows summary cards (Total Events, GenAI vs Manual,
 * Lines +/~/-, Adoption %), an events table, plus Refresh / Test / Flush /
 * Replay buttons.
 */
class LocReportViewProvider {
    constructor(extensionUri, svc) {
        this.extensionUri = extensionUri;
        this.svc = svc;
        this._humanPct = 0;
    }
    resolveWebviewView(webviewView) {
        this.view = webviewView;
        webviewView.webview.options = { enableScripts: true };
        webviewView.webview.html = this.renderHtml();
        webviewView.webview.onDidReceiveMessage(async (msg) => {
            switch (msg.type) {
                case 'refresh':
                    await this.refresh();
                    break;
                case 'test':
                    await vscode.commands.executeCommand('genaiLoc.testBackend');
                    break;
                case 'flush':
                    await vscode.commands.executeCommand('genaiLoc.flushNow');
                    break;
                case 'replay':
                    await vscode.commands.executeCommand('genaiLoc.replayFallback');
                    break;
                case 'openSettings':
                    await vscode.commands.executeCommand('genaiLoc.openSettings');
                    break;
                case 'showLog':
                    logger_1.log.show();
                    break;
                case 'saveHumanPct':
                    // Validate and save the human contribution % value (in memory for now)
                    const pct = Number(msg.value);
                    if (!isNaN(pct) && pct >= 0 && pct <= 100) {
                        this._humanPct = pct;
                        if (this.view) {
                            this.view.webview.postMessage({ type: 'status', text: `Saved Human Contribution %: ${this._humanPct}`, humanPct: this._humanPct });
                        }
                    }
                    else {
                        if (this.view) {
                            this.view.webview.postMessage({ type: 'status', text: 'Please enter a valid number between 0 and 100.', humanPct: this._humanPct });
                        }
                    }
                    break;
            }
        });
    }
    reveal() {
        if (this.view) {
            this.view.show?.(true);
        }
        else {
            void vscode.commands.executeCommand('workbench.view.extension.genaiLocContainer');
        }
    }
    async refresh() {
        if (!this.view) {
            return;
        }
        const s = (0, settings_1.snapshot)();
        const baseUrl = s.backendUrl.replace('/events', '');
        const devId = s.developerId;
        const projId = s.projectId || this.svc.projectName;
        const days = 30;
        const isoDate = (d) => d.toISOString().slice(0, 10);
        const today = new Date();
        const from = isoDate(new Date(today.getTime() - days * 86400000)) + 'T00:00:00';
        const to = isoDate(today) + 'T23:59:59';
        const target = `${baseUrl}/events/developer/${encodeURIComponent(devId)}/all?from=${from}&to=${to}`;
        this.view.webview.postMessage({ type: 'status', text: 'Loading…' });
        try {
            const body = await httpGet(target);
            const events = JSON.parse(body);
            this.view.webview.postMessage({
                type: 'data',
                events,
                stats: this.svc.getStats(),
                detectedTools: (0, genaiToolDetector_1.detectAll)(),
                settings: s,
                humanPct: this._humanPct,
            });
        }
        catch (err) {
            const msg = err.message;
            logger_1.log.warn(`LocReportView refresh failed: ${msg}`);
            this.view.webview.postMessage({
                type: 'error',
                text: `Could not fetch events: ${msg}`,
                stats: this.svc.getStats(),
                detectedTools: (0, genaiToolDetector_1.detectAll)(),
                settings: s,
                humanPct: this._humanPct,
            });
        }
    }
    renderHtml() {
        const nonce = randomNonce();
        return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground);
        background: var(--vscode-editor-background); margin: 0; padding: 8px; }
    h2 { font-size: 13px; margin: 8px 0 4px 0; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
    button { background: var(--vscode-button-background); color: var(--vscode-button-foreground);
        border: 1px solid var(--vscode-button-border, transparent); padding: 4px 10px;
        cursor: pointer; font-size: 12px; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 6px 0 10px 0; }
    .card { border: 1px solid var(--vscode-panel-border); padding: 6px 8px; }
    .card .label { font-size: 10px; color: var(--vscode-descriptionForeground); }
    .card .value { font-size: 16px; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border-bottom: 1px solid var(--vscode-panel-border); text-align: left;
        padding: 3px 4px; white-space: nowrap; }
    th { background: var(--vscode-sideBarSectionHeader-background); position: sticky; top: 0; }
    .right { text-align: right; }
    .status { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 6px; }
    .pill { display: inline-block; padding: 1px 6px; border-radius: 8px; font-size: 10px;
        background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
    .scroll { max-height: 280px; overflow-y: scroll; border: 1px solid var(--vscode-panel-border); scrollbar-width: thin; scrollbar-color: var(--vscode-scrollbarSlider-background) var(--vscode-editor-background); }
    table, th, td { user-select: text; }
    /* For Webkit browsers */
    .scroll::-webkit-scrollbar { width: 10px; background: var(--vscode-editor-background); }
    .scroll::-webkit-scrollbar-thumb { background: var(--vscode-scrollbarSlider-background, #888); border-radius: 5px; }
</style>
</head>
<body>
    <div class="toolbar">
        <button id="btnRefresh">Refresh</button>
        <button id="btnTest">Test Backend</button>
        <button id="btnFlush">Flush Now</button>
        <button id="btnReplay">Replay CSV</button>
        <button id="btnSettings">Settings</button>
        <button id="btnLog">Show Log</button>
    </div>

    <h2>Local stats <span class="pill" id="statsPill">—</span></h2>
    <div class="cards">
        <div class="card"><div class="label">Total Events</div><div class="value" id="cTotal">—</div></div>
        <div class="card"><div class="label">GenAI Events</div><div class="value" id="cAi">—</div></div>
        <div class="card"><div class="label">Manual Events</div><div class="value" id="cManual">—</div></div>
        <div class="card"><div class="label">Lines +</div><div class="value" id="cAdded">—</div></div>
        <div class="card"><div class="label">Lines ~</div><div class="value" id="cMod">—</div></div>
        <div class="card"><div class="label">Lines −</div><div class="value" id="cDel">—</div></div>
        <div class="card"><div class="label">Adoption %</div><div class="value" id="cAdopt">—</div></div>
        <div class="card"><div class="label">Detected Tools</div><div class="value" id="cTools">—</div></div>
        <div class="card"><div class="label">Backend</div><div class="value" id="cBackend">—</div></div>
    </div>

    <div style="display: flex; align-items: center; gap: 8px; margin: 10px 0 10px 0;">
        <label for="humanPct" style="font-size:12px;">Human Contribution %</label>
        <input type="number" id="humanPct" min="0" max="100" value="0" aria-label="Human Contribution Percent" style="width:60px; font-size:12px; padding:2px 4px;" />
        <button id="btnSaveHumanPct">Save</button>
    </div>

    <h2>Recent events (last 30 days)</h2>
    <div class="scroll" style="overflow-y: scroll; scrollbar-width: auto;">
        <table>
            <thead>
                <tr>
                    <th>Timestamp</th>
                    <th>File</th>
                    <th>Tool</th>
                    <th class="right">+</th>
                    <th class="right">~</th>
                    <th class="right">−</th>
                    <th>GenAI</th>
                </tr>
            </thead>
            <tbody id="tbody"><tr><td colspan="7">Click Refresh to load data</td></tr></tbody>
        </table>
    </div>

    <div class="status" id="status"></div>

<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const humanPctInput = document.getElementById('humanPct');
const saveBtn = document.getElementById('btnSaveHumanPct');

function validateHumanPct() {
    const val = Number(humanPctInput.value);
    saveBtn.disabled = isNaN(val) || val < 0 || val > 100;
}
humanPctInput.addEventListener('input', validateHumanPct);
validateHumanPct();

document.getElementById('btnRefresh').onclick = () => vscode.postMessage({ type: 'refresh' });
document.getElementById('btnTest').onclick = () => vscode.postMessage({ type: 'test' });
document.getElementById('btnFlush').onclick = () => vscode.postMessage({ type: 'flush' });
document.getElementById('btnReplay').onclick = () => vscode.postMessage({ type: 'replay' });
document.getElementById('btnSettings').onclick = () => vscode.postMessage({ type: 'openSettings' });
document.getElementById('btnLog').onclick = () => vscode.postMessage({ type: 'showLog' });
saveBtn.onclick = () => {
    const val = humanPctInput.value;
    vscode.postMessage({ type: 'saveHumanPct', value: val });
};

function setText(id, text) { document.getElementById(id).textContent = text; }

function setHumanPct(val) {
    humanPctInput.value = val !== undefined ? val : '0';
    validateHumanPct();
}

function render(events) {
    const tbody = document.getElementById('tbody');
    tbody.innerHTML = '';
    let total = events.length;
    let ai = 0, manual = 0, plus = 0, mod = 0, del = 0;
    for (const e of events) {
        if (e.genAiGenerated) ai++; else manual++;
        plus += Number(e.linesAdded || 0);
        mod  += Number(e.linesModified || 0);
        del  += Number(e.linesDeleted || 0);
        const tr = document.createElement('tr');
        tr.innerHTML = '<td>' + (e.eventTimestamp || '—') + '</td>'
            + '<td>' + (e.fileName || '—') + '</td>'
            + '<td>' + (e.genAiTool || '—') + '</td>'
            + '<td class="right">' + (e.linesAdded || 0) + '</td>'
            + '<td class="right">' + (e.linesModified || 0) + '</td>'
            + '<td class="right">' + (e.linesDeleted || 0) + '</td>'
            + '<td>' + (e.genAiGenerated ? 'Yes' : 'No') + '</td>';
        tbody.appendChild(tr);
    }
    setText('cTotal', String(total));
    setText('cAi', String(ai));
    setText('cManual', String(manual));
    setText('cAdded', String(plus));
    setText('cMod', String(mod));
    setText('cDel', String(del));
    const totalLoc = plus + mod + del;
    const pct = totalLoc > 0 ? Math.round((plus + mod) / totalLoc * 100) : 0;
    setText('cAdopt', pct + '%');
}

window.addEventListener('message', evt => {
    const msg = evt.data;
    if (msg.type === 'data') {
        setText('cTools', (msg.detectedTools || []).join(', ') || 'none');
        setText('cBackend', (msg.settings && msg.settings.backendUrl) || '');
        document.getElementById('statsPill').textContent = msg.stats || '';
        document.getElementById('status').textContent = 'Last refreshed: ' + new Date().toLocaleTimeString();
        render(msg.events || []);
        setHumanPct(msg.humanPct);
    } else if (msg.type === 'error') {
        setText('cTools', (msg.detectedTools || []).join(', ') || 'none');
        setText('cBackend', (msg.settings && msg.settings.backendUrl) || '');
        document.getElementById('statsPill').textContent = msg.stats || '';
        document.getElementById('status').textContent = msg.text;
        setHumanPct(msg.humanPct);
    } else if (msg.type === 'status') {
        document.getElementById('status').textContent = msg.text;
        if ('humanPct' in msg) setHumanPct(msg.humanPct);
    }
});
</script>
</body>
</html>`;
    }
}
exports.LocReportViewProvider = LocReportViewProvider;
LocReportViewProvider.viewType = 'genaiLoc.reportView';
function randomNonce() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < 32; i++) {
        out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
}
function httpGet(target) {
    return new Promise((resolve, reject) => {
        try {
            const parsed = url.parse(target);
            const isHttps = parsed.protocol === 'https:';
            const lib = isHttps ? https : http;
            const opts = {
                method: 'GET',
                protocol: parsed.protocol ?? 'http:',
                host: parsed.hostname ?? 'localhost',
                port: parsed.port ?? (isHttps ? 443 : 80),
                path: parsed.path ?? '/',
                timeout: 10000,
                headers: { 'Accept': 'application/json' },
            };
            const req = lib.request(opts, res => {
                const chunks = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => {
                    const text = Buffer.concat(chunks).toString('utf8');
                    const code = res.statusCode ?? 0;
                    if (code >= 200 && code < 300) {
                        resolve(text);
                    }
                    else {
                        reject(new Error(`HTTP ${code}: ${text.slice(0, 200)}`));
                    }
                });
            });
            req.on('error', err => reject(err));
            req.on('timeout', () => req.destroy(new Error('Request timed out after 10s')));
            req.end();
        }
        catch (e) {
            reject(e);
        }
    });
}
//# sourceMappingURL=locReportView.js.map