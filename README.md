# Antigravity Android IDE

Android IDE replicating the Windows/Linux **Google Antigravity IDE** workbench + toggleable **Agent Manager** (`Ctrl+E`), powered by your local Termux `agy` CLI over a zero-dependency Node.js bridge launched via `com.termux.RUN_COMMAND`.

## Features
- **Antigravity IDE Workbench**: Activity Bar, Explorer, CodeMirror 6 tabs with Antigravity Dark theme, Bottom `xterm.js` Terminal (`bash` + live `agy` TUI + Quota), and Right Agent Panel.
- **Agent Manager (`Ctrl+E`)**: Multi-workspace rail, conversation history, live Agent canvas, Files Changed diff review (Accept/Revert), and Artifacts viewer.
- **Dual-Mode `agy` Integration**:
  - Structured Agent GUI over `agy acp --stdio` (streaming text, collapsible Thinking & Tool cards, Plan checklist, Permission Approval cards, live `/` slash commands, `@` file mentions, `!` shell commands, model & mode pickers).
  - Native GUI wrappers for `agy models`, `conversations`, `mcp`, `plugin`, `usage`, and `settings.json`.
  - Full interactive `agy` PTY terminal tab.
- **Inline AI (`Ctrl+I`) & Git Source Control**: Inline diff preview with Accept/Reject, branch switcher, stage/unstage/discard, commit, pull/push.
- **Adaptive Android Ergonomics**: Full multi-pane desktop layout in landscape/tablet; collapsible drawers + touch shortcut bar in portrait; hardware keyboard shortcut interception.

## Termux Setup
1. Ensure `~/.termux/termux.properties` includes:
   ```properties
   allow-external-apps = true
   ```
   Then run `termux-reload-settings`.
2. Install the bridge locally:
   ```bash
   bash ~/Code/projects/antigravity-android-ide/bridge/install.sh
   ```
3. Grant the Android app **Termux RUN_COMMAND** permission when prompted (or in Android Settings -> Apps -> Antigravity IDE -> Permissions).
4. On Android 12–16, if Termux is cold-killed, tap **Wake Termux** in the app banner to start the bridge.

## Keyboard Shortcuts
| Shortcut | Action |
|---|---|
| `Ctrl+Shift+P` | Command Palette |
| `Ctrl+P` | Quick Open File |
| `Ctrl+E` | Toggle Agent Manager / IDE |
| `Ctrl+L` | Toggle Agent Panel / Attach Selection |
| `Ctrl+I` | Inline AI Command |
| `Ctrl+N` | New Agent Conversation |
| `Ctrl+B` | Toggle Left Sidebar |
| `` Ctrl+` `` | Toggle Terminal Panel |
| `Ctrl+S` | Save Active File |
| `Ctrl+W` | Close Active Tab |
| `Ctrl+,` | Open Settings |
| `Esc` | Close Overlay / Cancel |

## Build APK
APK builds run via GitHub Actions (`.github/workflows/android-build.yml`) on `ubuntu-latest`.
