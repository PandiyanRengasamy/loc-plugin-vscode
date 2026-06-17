# Changelog

## 1.0.0 — 2026-05-21
- Initial VS Code port of the IntelliJ `GenAI LOC Tracker` plugin.
- Listens to text document changes and classifies them as GenAI vs manual.
- Auto-detects installed AI extensions (Copilot, Claude, ChatGPT, Gemini,
  Tabnine, Codeium, Continue, Amazon Q).
- POSTs every event to a configurable backend REST API.
- Buffers events to `%USERPROFILE%/.genai-loc/fallback-YYYYMMDD.csv` when
  the backend is unreachable; replays automatically on recovery.
- Per-workspace `events-YYYYMMDD.csv` and `plugin-activity.log` for local
  inspection.
- Sidebar Webview with summary cards (Total Events, GenAI vs Manual,
  Lines +/~/-, Adoption %) and a recent-events table.
- Commands: Test Backend, Flush Now, Replay CSV, Show Report, Open Settings.