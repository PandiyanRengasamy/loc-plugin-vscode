# GenAI LOC Tracker — VS Code Extension

> Automatically tracks **Lines of Code (LOC)** generated with AI coding
> assistants inside Visual Studio Code and reports them to a backend REST API.
>
> Functional port of the IntelliJ plugin `intellij-plugin-claude-ij`.

---

## Overview

GenAI LOC Tracker listens to every text-document change in VS Code and
classifies each change as either:

- **GenAI-generated** — a bulk insertion that exceeds the configured line
  threshold while a known AI extension (Copilot, Claude, Gemini, etc.) is
  installed.
- **Manual** — regular keystroke-by-keystroke developer code.

Each event is enriched with developer identity, project / sprint metadata
and a confidence score, then posted to a configurable backend REST API.
When the backend is unreachable, events are saved to a local CSV file and
replayed automatically once it recovers.

---

## Features

| Feature | Description |
|---|---|
| LOC tracking | Counts lines added, modified, and deleted per file change |
| GenAI detection | Detects bulk multi-line insertions as AI-assisted code |
| Extension auto-detection | Detects installed AI extensions (Copilot, Claude, Gemini, etc.) |
| Developer identity | Auto-resolves from OS login or extension setting |
| Greenfield / Brownfield detection | Classifies files based on whether they had prior content |
| REST API integration | Posts events to a configurable backend endpoint |
| CSV offline fallback | Saves events to CSV when the backend is down |
| Auto-replay | Replays CSV events automatically when the backend recovers |
| Settings UI | Native VS Code settings under `GenAI LOC Tracker` |
| Report Webview | Sidebar tool window with summary cards & last events |

---

## Supported GenAI Tools

| Tool | VS Code Extension ID |
|---|---|
| GitHub Copilot | `GitHub.copilot`, `GitHub.copilot-chat` |
| Anthropic Claude / Claude Code | `anthropic.claude-code`, `saoudrizwan.claude-dev` |
| Amazon Q / CodeWhisperer | `AmazonWebServices.amazon-q-vscode`, `AmazonWebServices.aws-toolkit-vscode` |
| ChatGPT | `openai.chatgpt`, `genieai.chatgpt-vscode` |
| Gemini Code Assist | `Google.geminicodeassist` |
| Tabnine | `TabNine.tabnine-vscode` |
| Codeium | `Codeium.codeium` |
| Continue | `Continue.continue` |

If none are detected the active tool defaults to `OTHER`. You can override
the choice in `genai-loc.properties` or in **Settings → GenAI LOC Tracker →
Default GenAi Tool**.

---

## Project Structure

```
vscode-loc-plugin/
├── package.json              # VS Code extension manifest (contributes settings, commands, view)
├── tsconfig.json
├── genai-loc.properties      # Sample runtime configuration
├── media/
│   ├── icon.png              # Marketplace icon
│   └── icon.svg              # Sidebar container icon
└── src/
    ├── extension.ts          # activate() / deactivate(), commands, startup ping
    ├── settings.ts           # VS Code config + genai-loc.properties loader
    ├── logger.ts             # OutputChannel-based logger
    ├── model.ts              # LOCRequestPayload, FileChange
    ├── eventDispatcher.ts    # Batching, HTTP POST, CSV fallback, retry-after-delay
    ├── csvFallbackStore.ts   # CSV read/write/clear for offline mode
    ├── projectEventLogger.ts # Per-workspace events CSV + activity log
    ├── pendingLocEvent.ts    # Pending-event registry (Keep-All confirmation)
    ├── genaiToolDetector.ts  # Detects installed VS Code AI extensions
    ├── documentListener.ts   # Text-change listener + multi-tier GenAI detection
    ├── locReportView.ts      # Sidebar webview (summary cards + events table)
    └── projectService.ts     # Holds dispatcher + project logger per workspace
```

---

## Prerequisites

| Requirement | Version |
|---|---|
| Node.js | 18+ |
| npm | 9+ |
| VS Code | 1.80+ |
| @vscode/vsce | 2.24+ (installed via `npm install`) |

---

## Configuration

### A — VS Code Settings (recommended)

Open **File → Preferences → Settings** and search for **GenAI LOC Tracker**.
All values shown in `genai-loc.properties` are available under the
`genaiLoc.*` keys:

```jsonc
{
  "genaiLoc.backendUrl": "http://localhost:8080/api/v1/genai-loc/events",
  "genaiLoc.developerId": "752004",
  "genaiLoc.developerName": "Pandiyan Rengasamy",
  "genaiLoc.projectId": "BaaC360",
  "genaiLoc.sprintId": "Sprint 1",
  "genaiLoc.defaultGenAiTool": "",
  "genaiLoc.enabled": true,
  "genaiLoc.batchSize": 1,
  "genaiLoc.flushIntervalSeconds": 10,
  "genaiLoc.genAiLineThreshold": 3
}
```

### B — `genai-loc.properties` (deployment-friendly)

Place a file named `genai-loc.properties` either in your user home
(`%USERPROFILE%\genai-loc.properties` on Windows) or in the workspace root.
VS Code settings take precedence; the properties file is used as a fallback
default for any keys you leave blank in settings.

```properties
backend.url=http://localhost:8080/api/v1/genai-loc/events
developer.id=752004
developer.name=Pandiyan Rengasamy
project.id=BaaC360
sprint.id=Sprint 1
default.genai.tool=
plugin.enabled=true
batch.size=1
flush.interval.seconds=10
genai.line.threshold=3
```

---

## Build

```powershell
cd "C:\Pandiyan\Workspace\GenAI\claude_plugins\vscode-loc-plugin"
npm install
npm run compile          # transpiles src/ -> out/
npm run package          # produces vscode-loc-plugin-1.0.0.vsix
```

The `.vsix` file is your installable artifact.

---

## Install

### Method 1 — From the `.vsix` (recommended)

1. Open **VS Code → Extensions** (Ctrl + Shift + X)
2. Click the `…` menu → **Install from VSIX...**
3. Select `vscode-loc-plugin-1.0.0.vsix`
4. Reload VS Code when prompted

### Method 2 — From the command line

```powershell
code --install-extension vscode-loc-plugin-1.0.0.vsix
```

### Method 3 — Run from source (dev mode)

```powershell
cd "C:\Pandiyan\Workspace\GenAI\claude_plugins\vscode-loc-plugin"
npm install
npm run watch        # leave running
# In VS Code: press F5 to launch the Extension Host
```

---

## Commands

| Command | Description |
|---|---|
| `GenAI LOC: Test Backend Connection` | Sends a test event and pings the backend |
| `GenAI LOC: Flush Pending Events` | Forces the dispatcher to flush its queue |
| `GenAI LOC: Replay CSV Fallback` | Re-sends any events that were saved offline |
| `GenAI LOC: Show Report` | Reveals the sidebar webview |
| `GenAI LOC: Open Settings` | Opens the Settings UI filtered to GenAI LOC |

All commands appear in the Command Palette (Ctrl + Shift + P).

---

## CSV Fallback (Offline Mode)

When the backend REST API is **unreachable**, events are automatically saved to:

```
%USERPROFILE%\.genai-loc\fallback-YYYYMMDD.csv
```

Recovery flow:

```
Backend DOWN                       Backend UP
---------------------------        --------------------------------
flush() fails                      flush() succeeds (HTTP 2xx)
  -> write to CSV                    -> replayFallback() triggered
                                       -> POST all CSV rows
                                       -> delete CSV file
```

---

## Per-Workspace Logs

Every workspace gets its own diagnostics under
`<workspace>/.genai-loc/`:

- `events-YYYYMMDD.csv` — one row per LOC event (SENT / FALLBACK / REPLAYED)
- `plugin-activity.log` — human-readable lifecycle log

Open VS Code's **Output → GenAI LOC Tracker** channel for live INFO/WARN
logs.

---

## API Contract

### Single Event — `POST /api/v1/genai-loc/events`

```json
{
  "developerId":          "752004",
  "developerName":        "Pandiyan",
  "projectId":            "TMG-ENROLL",
  "sprintId":             "SPRINT-12",
  "filePath":             "C:/work/UserService.ts",
  "fileName":             "UserService.ts",
  "className":            "UserService",
  "ideType":              "VSCODE",
  "genAiTool":            "COPILOT",
  "developmentMode":      "BROWNFIELD",
  "linesAdded":           15,
  "linesModified":        2,
  "linesDeleted":         0,
  "genAiGenerated":       true,
  "genAiConfidenceScore": 0.87,
  "eventTimestamp":       "2026-05-21T10:30:00",
  "sessionId":            "a1b2c3d4-e5f6-...",
  "llmModel":             null,
  "agentName":            null,
  "acceptedLocation":     "CODE_EDITOR",
  "fileChanges":          [ { ... } ],
  "totalFilesUpdated":    1,
  "totalFilesAdded":      0,
  "totalFilesDeleted":    0
}
```

### Batch Events — `POST /api/v1/genai-loc/events/batch`

```json
{ "events": [ { ...event1 }, { ...event2 } ] }
```

Expected response: HTTP 200 OK or HTTP 201 Created.

---

## Differences vs the IntelliJ plugin

| Concern | IntelliJ behaviour | VS Code behaviour |
|---|---|---|
| Command name detection | Uses `CommandProcessor.getCurrentCommandName` | Not available in VS Code — replaced by extension-presence + size heuristics |
| Mouse "Keep All" click | Global Swing mouse listener | Auto-confirm pending event after 1.5 s (no equivalent UI hook) |
| Settings UI | Custom Swing form under Tools | Native `contributes.configuration` |
| Report panel | Swing tool window | Native Webview view in the activity bar |
| Settings persistence | `genai-loc.xml` via PersistentStateComponent | VS Code workspace/user settings JSON |

The backend REST contract and the runtime behaviour for the dispatcher,
CSV fallback and auto-replay are byte-for-byte identical to the IntelliJ
plugin.

---

## Changelog

### 1.0.0 — 2026-05-21
- Initial VS Code port of the IntelliJ `GenAI LOC Tracker` plugin.
- Full feature parity for LOC tracking, GenAI detection, REST API delivery,
  CSV fallback with auto-replay, per-workspace event logger, and sidebar
  Webview report.

---

## License

Internal CTS use only. Not for public distribution.