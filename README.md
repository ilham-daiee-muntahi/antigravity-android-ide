# Antigravity Android IDE

Android IDE replicating the Windows/Linux **Google Antigravity IDE** workbench and toggleable **Agent Manager** (`Ctrl+E`), powered by your local Termux `agy` CLI over a zero-dependency Node.js bridge launched via `com.termux.RUN_COMMAND`.

## Features

### IDE Workbench
- **Antigravity Layout**: Activity Bar, collapsible Explorer, multi-tab **CodeMirror 6** editor, Bottom `xterm.js` Terminal (`bash`, live `agy` TUI, `Problems`, `Quota`), and Right Agent Panel.
- **Responsive Android Ergonomics**: Full multi-pane desktop layout in landscape/tablet; slide-over drawers + scrollable touch shortcut bar in portrait; hardware keyboard shortcut interception.
- **Editor Power-Ups**:
  - **Go-to-Line (`Ctrl+G`)** & **Symbol Outline (`Ctrl+Shift+O`)** for fast navigation.
  - **Auto-reload open tabs** on Agent disk edits (dirty tabs show a `Reload` / `View Diff` / `Dismiss` banner).
  - **Live Markdown & HTML Preview Split** directly in the editor breadcrumbs bar.
  - **Inline AI (`Ctrl+I`)** diff preview with Accept/Reject and **Send Selection to Agent (`Ctrl+L`)**.
- **Global Search & Replace (`Ctrl+Shift+F`)**: Workspace-wide search powered by `ripgrep` (`rg`) with regex, case-sensitivity, include globs, jump-to-line, per-file Replace, and Replace All.
- **Problems Panel & Fix with Agent**: Auto-detects `tsc`, `cargo check`, `go vet`, `python3 -m compileall`, or custom commands; parses clickable `file:line:col` diagnostics with one-tap **Fix** and **Fix All**.
- **Multi-Folder Explorer & Device Folder Picker**: Browse device storage visually with the built-in workspace folder picker (defaults to `/storage/emulated/0`, quick root chips, and new folder creation) and add extra workspace folders alongside your primary project.
- **Git Source Control & Worktrees**: Branch switcher, worktree create/open/remove, full branch diff review, staged/unstaged/untracked diffs with tap-to-comment lines sent to Agent, stage/unstage/discard, commit, amend, AI commit message generation, pull, and push.
- **Color Themes & Custom Controls**: Includes 20 popular VS Code dark/light themes (synced to editor, terminal, and Android system bars) and themed dropdown pickers.

### Agent Panel & Mission Control
- **Clean Scrolling & De-crowded UI**:
  - Grouped collapsible **Steps (N)** trays keep consecutive thinking/tool/plan events compact.
  - **Pinned Permission Dock** above the composer shows one active request at a time (`1 of N`), scrollable tool args, and **Allow All** for queued requests.
  - Smart sticky auto-scroll with a floating **↓ Latest** jump-to-bottom button.
- **Agent Manager (`Ctrl+E`)**: Multi-workspace rail, collapsible left/right sidebars, maximize/restore Agent Chat button, live Agent canvas, Files Changed diff review (Accept/Revert), and Artifacts viewer.
- **Previous Conversations & Full-Text Search (`Ctrl+K`)**: Newest-first searchable conversation list in both the Left Sidebar and Agent Manager, plus global full-text transcript search (`Ctrl+K`) — click to load recent `transcript.jsonl` history, live-resume via ACP `session/load` (`session/resume` fallback), or **Fork**.
- **Quote & Turn Navigator**: Quote Agent/code snippets into the composer and jump across conversation turns with the message navigator.
- **Scheduled Automations & Deep Links**: Create, schedule, and run automated Agent tasks with native Android completion notifications, or launch prompts directly via `antigravity://open?prompt=...`.
- **Security, Hooks, Rules, Skills & Remote Control**: Configure security settings, inspect hooks/rules/skills/workflows, and manage `agy` remote control directly from the IDE.
- **Agent Checkpoints & Rewind**: Automatic per-turn file snapshots let you **↺ Restore checkpoint** to revert file edits from any turn onward without touching git history.
- **Image Attach & Voice Dictation**: Attach Android screenshots/images (ACP image blocks) and dictate prompts using native Android speech recognition.
- **Dual-Mode `agy` Integration**:
  - **Orchestrator Mode**: One-tap **Orchestrator** pill in the Agent toolbar, `Orchestrator (Neon)` & `Orchestrator (Carbon)` pinned at the top of the model picker, plus searchable **Planner** & **Executor** selectors synced with `~/.gemini/antigravity-cli/settings.json`.
  - Structured Agent GUI over `agy acp --stdio` (streaming text, `/` slash commands, `@` file mentions, `!` shell commands, model & mode pickers).
  - Native GUI managers for `agy models`, `conversations`, `mcp`, `plugin`, `usage`, and `settings.json`.
  - Full interactive `agy` PTY terminal tab.
  - **Footer Usage Bars**: Live full-word **Context** and **Quota** progress bars in the status bar footer.

## Download & Install
1. Download `antigravity-android-ide-v1.1.0-debug.apk` from the [GitHub Releases](https://github.com/ilham-daiee-muntahi/antigravity-android-ide/releases) page and install it on your Android device (Android 7.0+ / API 24+).
2. Configure Termux:
   - Ensure `~/.termux/termux.properties` contains:
     ```properties
     allow-external-apps = true
     ```
     Then run `termux-reload-settings`.
   - Clone or download the repo and install the local bridge:
     ```bash
     bash ~/Code/projects/antigravity-android-ide/bridge/install.sh
     ```
   - Ensure `node`, `python3`, `git`, `rg`, and `agy` are installed in Termux and authenticated (`agy login`).
3. Open **Antigravity IDE** and grant **Termux RUN_COMMAND** permission when prompted (or via Android Settings → Apps → Antigravity IDE → Permissions).
4. On Android 12–16, if Termux was cold-killed by the OS, tap **Wake Termux** in the top banner to launch the bridge.

## Keyboard Shortcuts
| Shortcut | Action |
|---|---|
| `Ctrl+Shift+P` | Command Palette |
| `Ctrl+K` | Search Conversations & Full Text |
| `Ctrl+Shift+K` | Quick-Approve Pending Permission |
| `Ctrl+M` | Voice Dictation |
| `Ctrl+P` | Quick Open File |
| `Ctrl+Shift+F` | Global Search & Replace |
| `Ctrl+G` | Go to Line |
| `Ctrl+Shift+O` | Symbol Outline |
| `Ctrl+E` | Toggle Agent Manager / IDE |
| `Ctrl+L` | Toggle Agent Panel / Attach Selection |
| `Ctrl+I` | Inline AI Command |
| `Ctrl+N` | New Agent Conversation |
| `Ctrl+B` | Toggle Left Sidebar |
| `` Ctrl+` `` / `Ctrl+J` | Toggle Terminal Panel |
| `Ctrl+S` | Save Active File |
| `Ctrl+W` | Close Active Tab |
| `Ctrl+,` | Open Settings |
| `Esc` | Close Overlay / Cancel |

## Build APK
APK builds run via GitHub Actions (`.github/workflows/android-build.yml`) on `ubuntu-latest`.
