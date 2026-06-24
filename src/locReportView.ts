import * as vscode from 'vscode';
import * as http from 'http';
import * as https from 'https';
import * as url from 'url';
import { snapshot } from './settings';
import { ProjectService } from './projectService';
import { detectAll } from './genaiToolDetector';
import { log } from './logger';
/**
 * LocReportViewProvider - VS Code Webview with two tabs:
 *   1. Summary  - KPI cards, adoption bar-chart, token usage, LOC breakdown
 *   2. Table    - full events list with input/output token columns
 */
export class LocReportViewProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'genaiLoc.reportView';
    private view: vscode.WebviewView | undefined;
    private _humanPct: number = 0;
    constructor(
        private readonly extensionUri: vscode.Uri,
        private readonly svc: ProjectService,
    ) {}
    resolveWebviewView(webviewView: vscode.WebviewView): void {
        this.view = webviewView;
        webviewView.webview.options = { enableScripts: true };
        webviewView.webview.html = this.renderHtml();
        webviewView.webview.onDidReceiveMessage(async (msg: { type: string; payload?: unknown; value?: any }) => {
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
                    log.show();
                    break;
                case 'saveHumanPct':
                    const pct = Number(msg.value);
                    if (!isNaN(pct) && pct >= 0 && pct <= 100) {
                        this._humanPct = pct;
                        if (this.view) {
                            this.view.webview.postMessage({ type: 'status', text: `Saved Human Contribution %: ${this._humanPct}`, humanPct: this._humanPct });
                        }
                    } else {
                        if (this.view) {
                            this.view.webview.postMessage({ type: 'status', text: 'Please enter a value between 0 and 100.', humanPct: this._humanPct });
                        }
                    }
                    break;
            }
        });
    }
    reveal(): void {
        if (this.view) {
            this.view.show?.(true);
        } else {
            void vscode.commands.executeCommand('workbench.view.extension.genaiLocContainer');
        }
    }
    async refresh(): Promise<void> {
        if (!this.view) { return; }
        const s = snapshot();
        const baseUrl = s.backendUrl.replace('/events', '');
        const devId = s.developerId;
        const days = 30;
        const isoDate = (d: Date) => d.toISOString().slice(0, 10);
        const today = new Date();
        const from = isoDate(new Date(today.getTime() - days * 86_400_000)) + 'T00:00:00';
        const to = isoDate(today) + 'T23:59:59';
        const target = `${baseUrl}/events/developer/${encodeURIComponent(devId)}/all?from=${from}&to=${to}`;
        this.view.webview.postMessage({ type: 'status', text: 'Loading...' });
        try {
            const body = await httpGet(target);
            const events = JSON.parse(body) as unknown[];
            this.view.webview.postMessage({
                type: 'data',
                events,
                stats: this.svc.getStats(),
                detectedTools: detectAll(),
                settings: s,
                humanPct: this._humanPct,
            });
        } catch (err) {
            const msg = (err as Error).message;
            log.warn(`LocReportView refresh failed: ${msg}`);
            this.view.webview.postMessage({
                type: 'error',
                text: `Could not fetch events: ${msg}`,
                stats: this.svc.getStats(),
                detectedTools: detectAll(),
                settings: s,
                humanPct: this._humanPct,
            });
        }
    }
    private renderHtml(): string {
        const nonce = randomNonce();
        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:var(--vscode-font-family);font-size:12px;color:var(--vscode-foreground);
    background:var(--vscode-editor-background);padding:8px;}
.toolbar{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:10px;align-items:center;}
.btn{background:var(--vscode-button-background);color:var(--vscode-button-foreground);
    border:1px solid var(--vscode-button-border,transparent);padding:4px 9px;
    cursor:pointer;font-size:11px;border-radius:2px;}
.btn:hover{background:var(--vscode-button-hoverBackground);}
.btn-secondary{background:var(--vscode-button-secondaryBackground,#3c3c3c);
    color:var(--vscode-button-secondaryForeground,#ccc);}
.btn-secondary:hover{background:var(--vscode-button-secondaryHoverBackground,#505050);}
.tabs{display:flex;border-bottom:2px solid var(--vscode-panel-border);margin-bottom:10px;}
.tab{padding:6px 14px;cursor:pointer;font-size:12px;font-weight:600;
    border-bottom:2px solid transparent;margin-bottom:-2px;
    color:var(--vscode-descriptionForeground);}
.tab.active{color:var(--vscode-foreground);border-bottom-color:var(--vscode-focusBorder);}
.tab-content{display:none;}
.tab-content.active{display:block;}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:10px;}
.card{border:1px solid var(--vscode-panel-border);border-radius:3px;padding:7px 8px;
    background:var(--vscode-sideBarSectionHeader-background);}
.card .lbl{font-size:9px;text-transform:uppercase;letter-spacing:.5px;
    color:var(--vscode-descriptionForeground);margin-bottom:3px;}
.card .val{font-size:17px;font-weight:700;line-height:1.1;}
.card.tok{border-left:3px solid var(--vscode-terminal-ansiCyan,#0bc);}
.card.ai{border-left:3px solid var(--vscode-terminal-ansiGreen,#4c4);}
.card.manual{border-left:3px solid var(--vscode-terminal-ansiYellow,#cc4);}
.card.lines{border-left:3px solid var(--vscode-terminal-ansiBrightBlue,#6af);}
.chart-section{margin:10px 0;}
.section-hdr{font-size:11px;font-weight:700;margin:10px 0 5px 0;
    display:flex;align-items:center;gap:6px;}
.bar-row{display:flex;align-items:center;gap:6px;margin:4px 0;}
.bar-label{width:90px;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.bar-track{flex:1;height:16px;background:var(--vscode-input-background);border-radius:2px;overflow:hidden;}
.bar-fill-ai{height:100%;background:var(--vscode-terminal-ansiGreen,#4c4);border-radius:2px;
    display:flex;align-items:center;padding-left:4px;font-size:9px;color:#fff;min-width:2px;transition:width .4s;}
.bar-fill-manual{height:100%;background:var(--vscode-terminal-ansiYellow,#cc4);border-radius:2px;
    display:flex;align-items:center;padding-left:4px;font-size:9px;color:#111;min-width:2px;transition:width .4s;}
.bar-fill-inTok{height:100%;background:var(--vscode-terminal-ansiCyan,#0bc);border-radius:2px;
    display:flex;align-items:center;padding-left:4px;font-size:9px;color:#fff;min-width:2px;}
.bar-fill-outTok{height:100%;background:var(--vscode-terminal-ansiBrightMagenta,#c6f);border-radius:2px;
    display:flex;align-items:center;padding-left:4px;font-size:9px;color:#fff;min-width:2px;}
.bar-val{width:50px;text-align:right;font-size:11px;font-weight:600;}
.token-block{border:1px solid var(--vscode-panel-border);border-radius:3px;
    padding:8px;margin:10px 0;background:var(--vscode-sideBarSectionHeader-background);}
.token-block h3{font-size:11px;font-weight:700;margin-bottom:7px;
    color:var(--vscode-terminal-ansiCyan,#0bc);}
.token-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:5px;}
.tok-item .tl{font-size:9px;text-transform:uppercase;color:var(--vscode-descriptionForeground);}
.tok-item .tv{font-size:14px;font-weight:700;}
.human-row{display:flex;align-items:center;gap:7px;margin:8px 0;font-size:12px;}
.human-row input{width:58px;font-size:12px;padding:2px 4px;
    background:var(--vscode-input-background);color:var(--vscode-input-foreground);
    border:1px solid var(--vscode-input-border,#555);}
.pill{display:inline-block;padding:1px 7px;border-radius:8px;font-size:10px;
    background:var(--vscode-badge-background);color:var(--vscode-badge-foreground);}
.scroll{max-height:380px;overflow-y:auto;border:1px solid var(--vscode-panel-border);scrollbar-width:thin;}
.scroll::-webkit-scrollbar{width:7px;background:var(--vscode-editor-background);}
.scroll::-webkit-scrollbar-thumb{background:var(--vscode-scrollbarSlider-background,#555);border-radius:4px;}
table{width:100%;border-collapse:collapse;font-size:11px;}
thead{position:sticky;top:0;z-index:1;}
th{background:var(--vscode-sideBarSectionHeader-background);padding:5px 6px;
    text-align:left;white-space:nowrap;font-size:10px;text-transform:uppercase;
    border-bottom:1px solid var(--vscode-panel-border);cursor:pointer;user-select:none;}
th:hover{background:var(--vscode-list-hoverBackground);}
td{padding:4px 6px;border-bottom:1px solid var(--vscode-panel-border);white-space:nowrap;}
tr:hover td{background:var(--vscode-list-hoverBackground);}
.right{text-align:right;}
.badge-ai{color:var(--vscode-terminal-ansiGreen,#4c4);font-weight:600;}
.badge-no{color:var(--vscode-descriptionForeground);}
.token-col{color:var(--vscode-terminal-ansiCyan,#0bc);font-weight:600;}
.status{font-size:10px;color:var(--vscode-descriptionForeground);margin-top:7px;
    border-top:1px solid var(--vscode-panel-border);padding-top:5px;}
.filter-bar{display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;align-items:center;}
.filter-bar input,.filter-bar select{background:var(--vscode-input-background);
    color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,#555);
    padding:3px 6px;font-size:11px;}
.filter-bar input{width:140px;}
.filter-bar select{width:110px;}
.info-box{font-size:10px;color:var(--vscode-descriptionForeground);
    background:var(--vscode-sideBarSectionHeader-background);
    border-left:3px solid var(--vscode-focusBorder);padding:5px 8px;margin:8px 0;}
</style>
</head>
<body>
<div class="toolbar">
    <button class="btn" id="btnRefresh">&#x21BA; Refresh</button>
    <button class="btn btn-secondary" id="btnTest">Test Backend</button>
    <button class="btn btn-secondary" id="btnFlush">Flush Now</button>
    <button class="btn btn-secondary" id="btnReplay">Replay CSV</button>
    <button class="btn btn-secondary" id="btnSettings">&#9881; Settings</button>
    <button class="btn btn-secondary" id="btnLog">Log</button>
</div>
<div class="tabs">
    <div class="tab active" data-tab="summary">&#128200; Summary</div>
    <div class="tab" data-tab="table">&#128203; Events Table</div>
</div>
<!-- SUMMARY TAB -->
<div id="tab-summary" class="tab-content active">
    <div class="info-box">
        Backend: <strong id="cBackend">-</strong> &nbsp;|&nbsp;
        Queue: <span class="pill" id="statsPill">-</span> &nbsp;|&nbsp;
        Tools: <strong id="cTools">-</strong>
    </div>
    <div class="section-hdr">&#9654; Event Counts</div>
    <div class="cards">
        <div class="card"><div class="lbl">Total Events</div><div class="val" id="cTotal">-</div></div>
        <div class="card ai"><div class="lbl">GenAI Events</div><div class="val" id="cAi">-</div></div>
        <div class="card manual"><div class="lbl">Manual Events</div><div class="val" id="cManual">-</div></div>
    </div>
    <div class="section-hdr">&#9654; Lines of Code</div>
    <div class="cards">
        <div class="card lines"><div class="lbl">Lines Added (+)</div><div class="val" id="cAdded">-</div></div>
        <div class="card lines"><div class="lbl">Lines Modified (~)</div><div class="val" id="cMod">-</div></div>
        <div class="card lines"><div class="lbl">Lines Deleted (-)</div><div class="val" id="cDel">-</div></div>
    </div>
    <div class="section-hdr">&#9654; Token Usage</div>
    <div class="cards">
        <div class="card tok"><div class="lbl">Total Input Tokens</div><div class="val" id="cInTok">-</div></div>
        <div class="card tok"><div class="lbl">Total Output Tokens</div><div class="val" id="cOutTok">-</div></div>
        <div class="card tok"><div class="lbl">Total Tokens</div><div class="val" id="cTokTotal">-</div></div>
    </div>
    <div class="section-hdr">&#9654; GenAI Adoption</div>
    <div class="chart-section">
        <div class="bar-row">
            <div class="bar-label">GenAI Events</div>
            <div class="bar-track"><div class="bar-fill-ai" id="barAi" style="width:0%"></div></div>
            <div class="bar-val" id="barAiPct">0%</div>
        </div>
        <div class="bar-row">
            <div class="bar-label">Manual Events</div>
            <div class="bar-track"><div class="bar-fill-manual" id="barManual" style="width:100%"></div></div>
            <div class="bar-val" id="barManualPct">100%</div>
        </div>
    </div>
    <div class="section-hdr">&#9654; Token Breakdown</div>
    <div class="chart-section">
        <div class="bar-row">
            <div class="bar-label">Input Tokens</div>
            <div class="bar-track"><div class="bar-fill-inTok" id="barInTok" style="width:0%"></div></div>
            <div class="bar-val" id="barInTokVal">0</div>
        </div>
        <div class="bar-row">
            <div class="bar-label">Output Tokens</div>
            <div class="bar-track"><div class="bar-fill-outTok" id="barOutTok" style="width:0%"></div></div>
            <div class="bar-val" id="barOutTokVal">0</div>
        </div>
    </div>
    <div class="token-block">
        <h3>&#128196; Token Usage Summary</h3>
        <div class="token-grid">
            <div class="tok-item"><div class="tl">Input Tokens (Prompt)</div><div class="tv" id="tokIn">-</div></div>
            <div class="tok-item"><div class="tl">Output Tokens (Completion)</div><div class="tv" id="tokOut">-</div></div>
            <div class="tok-item"><div class="tl">Avg Input / Event</div><div class="tv" id="tokAvgIn">-</div></div>
            <div class="tok-item"><div class="tl">Avg Output / Event</div><div class="tv" id="tokAvgOut">-</div></div>
            <div class="tok-item"><div class="tl">GenAI Adoption %</div><div class="tv" id="tokAdopt">-</div></div>
            <div class="tok-item"><div class="tl">Human Contribution %</div><div class="tv" id="tokHuman">-</div></div>
        </div>
    </div>
    <div class="human-row">
        <label for="humanPct">Human Contribution %</label>
        <input type="number" id="humanPct" min="0" max="100" value="0" />
        <button class="btn" id="btnSaveHumanPct">Save</button>
    </div>
</div>
<!-- TABLE TAB -->
<div id="tab-table" class="tab-content">
    <div class="filter-bar">
        <input type="text" id="filterFile" placeholder="Filter by file..." />
        <select id="filterTool">
            <option value="">All Tools</option>
            <option value="COPILOT">COPILOT</option>
            <option value="CLAUDE">CLAUDE</option>
            <option value="CHATGPT">CHATGPT</option>
            <option value="GEMINI">GEMINI</option>
            <option value="NONE">NONE</option>
        </select>
        <select id="filterAi">
            <option value="">All</option>
            <option value="yes">GenAI Only</option>
            <option value="no">Manual Only</option>
        </select>
        <button class="btn btn-secondary" id="btnClearFilter">Clear</button>
    </div>
    <div class="section-hdr">
        Recent Events (last 30 days) &nbsp;
        <span class="pill" id="tblCount">0</span>
    </div>
    <div class="scroll">
        <table>
            <thead>
                <tr>
                    <th>Timestamp</th>
                    <th>File</th>
                    <th>Tool</th>
                    <th class="right">Added</th>
                    <th class="right">Mod</th>
                    <th class="right">Del</th>
                    <th>GenAI?</th>
                    <th class="right">In Tokens</th>
                    <th class="right">Out Tokens</th>
                    <th class="right">Confidence</th>
                </tr>
            </thead>
            <tbody id="tbody">
                <tr><td colspan="10" style="text-align:center;padding:20px;">
                    Click <strong>Refresh</strong> to load data from backend.
                </td></tr>
            </tbody>
        </table>
    </div>
    <div class="cards" style="margin-top:10px;">
        <div class="card tok"><div class="lbl">Visible Input Tokens</div><div class="val" id="tblInTok">-</div></div>
        <div class="card tok"><div class="lbl">Visible Output Tokens</div><div class="val" id="tblOutTok">-</div></div>
        <div class="card"><div class="lbl">Visible Events</div><div class="val" id="tblEvtCount">-</div></div>
    </div>
</div>
<div class="status" id="status">Ready - click Refresh to load data.</div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
    });
});
document.getElementById('btnRefresh').onclick  = () => vscode.postMessage({ type: 'refresh' });
document.getElementById('btnTest').onclick     = () => vscode.postMessage({ type: 'test' });
document.getElementById('btnFlush').onclick    = () => vscode.postMessage({ type: 'flush' });
document.getElementById('btnReplay').onclick   = () => vscode.postMessage({ type: 'replay' });
document.getElementById('btnSettings').onclick = () => vscode.postMessage({ type: 'openSettings' });
document.getElementById('btnLog').onclick      = () => vscode.postMessage({ type: 'showLog' });
const humanInput = document.getElementById('humanPct');
const saveHumanBtn = document.getElementById('btnSaveHumanPct');
function validateHuman() {
    const v = Number(humanInput.value);
    saveHumanBtn.disabled = isNaN(v) || v < 0 || v > 100;
}
humanInput.addEventListener('input', validateHuman);
validateHuman();
saveHumanBtn.onclick = () => vscode.postMessage({ type: 'saveHumanPct', value: humanInput.value });
let _allEvents = [];
document.getElementById('filterFile').addEventListener('input', applyFilter);
document.getElementById('filterTool').addEventListener('change', applyFilter);
document.getElementById('filterAi').addEventListener('change', applyFilter);
document.getElementById('btnClearFilter').onclick = () => {
    document.getElementById('filterFile').value = '';
    document.getElementById('filterTool').value = '';
    document.getElementById('filterAi').value = '';
    applyFilter();
};
function applyFilter() {
    const fFile = document.getElementById('filterFile').value.toLowerCase();
    const fTool = document.getElementById('filterTool').value;
    const fAi   = document.getElementById('filterAi').value;
    const filtered = _allEvents.filter(e => {
        if (fFile && !(e.fileName || '').toLowerCase().includes(fFile)) return false;
        if (fTool && e.genAiTool !== fTool) return false;
        if (fAi === 'yes' && !e.genAiGenerated) return false;
        if (fAi === 'no'  &&  e.genAiGenerated) return false;
        return true;
    });
    renderTable(filtered);
}
function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = String(text);
}
function setWidth(id, pct) {
    const el = document.getElementById(id);
    if (el) el.style.width = Math.min(100, Math.max(0, pct)) + '%';
}
function fmt(n) { return Number(n || 0).toLocaleString(); }
function renderSummary(events) {
    let ai = 0, manual = 0, plus = 0, mod = 0, del = 0, inTok = 0, outTok = 0;
    for (const e of events) {
        if (e.genAiGenerated) { ai++; } else { manual++; }
        plus   += Number(e.linesAdded    || 0);
        mod    += Number(e.linesModified || 0);
        del    += Number(e.linesDeleted  || 0);
        inTok  += Number(e.inputTokens   || 0);
        outTok += Number(e.outputTokens  || 0);
    }
    const total    = events.length;
    const adoptPct = total > 0 ? Math.round(ai / total * 100) : 0;
    const manPct   = 100 - adoptPct;
    const maxTok   = Math.max(inTok, outTok, 1);
    setText('cTotal',    fmt(total));
    setText('cAi',       fmt(ai));
    setText('cManual',   fmt(manual));
    setText('cAdded',    fmt(plus));
    setText('cMod',      fmt(mod));
    setText('cDel',      fmt(del));
    setText('cInTok',    fmt(inTok));
    setText('cOutTok',   fmt(outTok));
    setText('cTokTotal', fmt(inTok + outTok));
    setWidth('barAi',     adoptPct);
    setWidth('barManual', manPct);
    setText('barAiPct',     adoptPct + '%');
    setText('barManualPct', manPct + '%');
    setWidth('barInTok',  (inTok  / maxTok) * 100);
    setWidth('barOutTok', (outTok / maxTok) * 100);
    setText('barInTokVal',  fmt(inTok));
    setText('barOutTokVal', fmt(outTok));
    setText('tokIn',     fmt(inTok));
    setText('tokOut',    fmt(outTok));
    setText('tokAvgIn',  total > 0 ? fmt(Math.round(inTok  / total)) : '-');
    setText('tokAvgOut', total > 0 ? fmt(Math.round(outTok / total)) : '-');
    setText('tokAdopt',  adoptPct + '%');
    setText('tokHuman',  manPct   + '%');
}
function renderTable(events) {
    const tbody = document.getElementById('tbody');
    tbody.innerHTML = '';
    let inTokSum = 0, outTokSum = 0;
    if (events.length === 0) {
        tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;padding:16px;">No matching events.</td></tr>';
        setText('tblCount',    '0');
        setText('tblInTok',    '0');
        setText('tblOutTok',   '0');
        setText('tblEvtCount', '0');
        return;
    }
    const frag = document.createDocumentFragment();
    for (const e of events) {
        const inT  = Number(e.inputTokens  || 0);
        const outT = Number(e.outputTokens || 0);
        inTokSum  += inT;
        outTokSum += outT;
        const tr = document.createElement('tr');
        tr.innerHTML =
            '<td>' + (e.eventTimestamp || '-') + '</td>' +
            '<td title="' + (e.filePath || '') + '">' + (e.fileName || '-') + '</td>' +
            '<td>' + (e.genAiTool || 'NONE') + '</td>' +
            '<td class="right">' + fmt(e.linesAdded)    + '</td>' +
            '<td class="right">' + fmt(e.linesModified) + '</td>' +
            '<td class="right">' + fmt(e.linesDeleted)  + '</td>' +
            '<td class="' + (e.genAiGenerated ? 'badge-ai' : 'badge-no') + '">' +
                (e.genAiGenerated ? '&#10004; Yes' : 'No') + '</td>' +
            '<td class="right token-col">' + fmt(inT)  + '</td>' +
            '<td class="right token-col">' + fmt(outT) + '</td>' +
            '<td class="right">' + (e.genAiConfidenceScore != null
                ? (Number(e.genAiConfidenceScore) * 100).toFixed(0) + '%' : '-') + '</td>';
        frag.appendChild(tr);
    }
    tbody.appendChild(frag);
    setText('tblCount',    String(events.length));
    setText('tblInTok',    fmt(inTokSum));
    setText('tblOutTok',   fmt(outTokSum));
    setText('tblEvtCount', fmt(events.length));
}
window.addEventListener('message', evt => {
    const msg = evt.data;
    if (msg.type === 'data') {
        _allEvents = msg.events || [];
        setText('cTools',   (msg.detectedTools || []).join(', ') || 'none');
        setText('cBackend', (msg.settings && msg.settings.backendUrl) || '-');
        document.getElementById('statsPill').textContent = msg.stats || '';
        setText('status', 'Last refreshed: ' + new Date().toLocaleTimeString()
            + '  |  ' + _allEvents.length + ' events loaded.');
        renderSummary(_allEvents);
        applyFilter();
        if (msg.humanPct !== undefined) { humanInput.value = msg.humanPct; validateHuman(); }
    } else if (msg.type === 'error') {
        setText('cTools',   (msg.detectedTools || []).join(', ') || 'none');
        setText('cBackend', (msg.settings && msg.settings.backendUrl) || '-');
        document.getElementById('statsPill').textContent = msg.stats || '';
        setText('status', 'Error: ' + msg.text);
        if (msg.humanPct !== undefined) { humanInput.value = msg.humanPct; validateHuman(); }
    } else if (msg.type === 'status') {
        setText('status', msg.text);
        if (msg.humanPct !== undefined) { humanInput.value = msg.humanPct; validateHuman(); }
    }
});
</script>
</body>
</html>`;
    }
}
function randomNonce(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < 32; i++) {
        out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
}
function httpGet(target: string): Promise<string> {
    return new Promise((resolve, reject) => {
        try {
            const parsed = url.parse(target);
            const isHttps = parsed.protocol === 'https:';
            const lib = isHttps ? https : http;
            const opts: http.RequestOptions = {
                method: 'GET',
                protocol: parsed.protocol ?? 'http:',
                host: parsed.hostname ?? 'localhost',
                port: parsed.port ?? (isHttps ? 443 : 80),
                path: parsed.path ?? '/',
                timeout: 10_000,
                headers: { 'Accept': 'application/json' },
            };
            const req = lib.request(opts, res => {
                const chunks: Buffer[] = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => {
                    const text = Buffer.concat(chunks).toString('utf8');
                    const code = res.statusCode ?? 0;
                    if (code >= 200 && code < 300) {
                        resolve(text);
                    } else {
                        reject(new Error(`HTTP ${code}: ${text.slice(0, 200)}`));
                    }
                });
            });
            req.on('error', err => reject(err));
            req.on('timeout', () => req.destroy(new Error('Request timed out after 10s')));
            req.end();
        } catch (e) {
            reject(e);
        }
    });
}