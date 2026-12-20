import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityBar } from "./components/ActivityBar";
import { AgentManagerView } from "./components/AgentManagerView";
import { AgentPanel } from "./components/AgentPanel";
import { CodeEditorPane } from "./components/CodeEditorPane";
import { CommandPalette } from "./components/CommandPalette";
import { ExplorerPanel } from "./components/ExplorerPanel";
import { GitPanel } from "./components/GitPanel";
import { PluginsMcpPanel } from "./components/PluginsMcpPanel";
import { SettingsModal } from "./components/SettingsModal";
import { TerminalPanel } from "./components/TerminalPanel";
import { TitleBar } from "./components/TitleBar";
import { TouchShortcutBar } from "./components/TouchShortcutBar";
import {
  AcpSocketClient,
  bridgeApi,
  getBridgeConfig,
  getSavedWorkspace,
  saveWorkspace,
  type SessionStatePayload,
} from "./lib/bridge";
import { eventToCombo } from "./lib/shortcuts";
import type {
  ActivityView,
  AgentMessageItem,
  AgyModel,
  AgyMode,
  BridgeConnState,
  ChangedFile,
  ContextChip,
  EditorTab,
  GitStatus,
  PermissionRequest,
  SlashCommand,
} from "./types";

function isMobileWidth() {
  return window.innerWidth < 900;
}

function basename(p: string) {
  return p.replace(/\/+$/, "").split("/").pop() || p;
}

export const App: React.FC = () => {
  const [workspace, setWorkspace] = useState<string>(getSavedWorkspace);
  const [connState, setConnState] = useState<BridgeConnState>("disconnected");
  const [bridgeNote, setBridgeNote] = useState<string>("");

  // Layout state
  const [managerMode, setManagerMode] = useState(false);
  const [leftView, setLeftView] = useState<ActivityView>("explorer");
  const [leftOpen, setLeftOpen] = useState(() => !isMobileWidth());
  const [rightOpen, setRightOpen] = useState(() => !isMobileWidth());
  const [termOpen, setTermOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState<"files" | "commands">("files");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inlineAiOpen, setInlineAiOpen] = useState(false);
  const [ctrlSticky, setCtrlSticky] = useState(false);

  // Editor preferences
  const [fontSize, setFontSize] = useState(13);
  const [wordWrap, setWordWrap] = useState(true);
  const [showTouchBar, setShowTouchBar] = useState(() => isMobileWidth());

  // Editor tabs
  const [tabs, setTabs] = useState<EditorTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [explorerTick, setExplorerTick] = useState(0);
  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null);

  // ACP / Agent state
  const acpRef = useRef<AcpSocketClient | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [models, setModels] = useState<AgyModel[]>([]);
  const [currentModelId, setCurrentModelId] = useState<string>("");
  const [modes, setModes] = useState<AgyMode[]>([]);
  const [currentModeId, setCurrentModeId] = useState<string>("default");
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [usage, setUsage] = useState({ used: 0, size: 1048576 });
  const [messages, setMessages] = useState<AgentMessageItem[]>([]);
  const [agentBusy, setAgentBusy] = useState(false);
  const [permissions, setPermissions] = useState<PermissionRequest[]>([]);
  const [changedFiles, setChangedFiles] = useState<ChangedFile[]>([]);
  const [contextChips, setContextChips] = useState<ContextChip[]>([]);
  const [conversations, setConversations] = useState<{ id: string; line: string }[]>([]);

  const getSelectionRef = useRef<(() => { filePath: string; text: string; from: number; to: number } | null) | null>(null);
  const termSenderRef = useRef<((data: string) => void) | null>(null);
  const activeAgentMsgIdRef = useRef<string | null>(null);
  const activeThoughtMsgIdRef = useRef<string | null>(null);

  const connected = connState === "connected";

  const triggerTermuxStart = useCallback(() => {
    const android = window.AndroidBridge;
    const cfg = getBridgeConfig();
    if (android?.isAndroidApp()) {
      const res = android.startTermuxBridge(cfg.port, cfg.token);
      if (res === "TERMUX_BACKGROUND_BLOCKED") {
        setBridgeNote("Android blocked cold Termux start. Tap Wake Termux.");
      } else if (res === "NO_TERMUX") {
        setBridgeNote("Termux is not installed.");
      } else if (res === "NO_PERMISSION") {
        setBridgeNote("Grant Termux RUN_COMMAND permission.");
        android.requestTermuxPermission();
      } else {
        setBridgeNote("Starting Termux bridge...");
      }
    }
    acpRef.current?.connect();
  }, []);

  const refreshConversations = useCallback(async () => {
    try {
      const res = await bridgeApi.agyConversations();
      setConversations(res.items || []);
    } catch {}
  }, []);

  const startNewSession = useCallback(
    async (cwdOverride?: string) => {
      const client = acpRef.current;
      if (!client) return;
      try {
        const sess = await client.request<SessionStatePayload>("session/new", {
          cwd: cwdOverride || workspace,
        });
        setSessionId(sess.sessionId);
        if (sess.models?.length) setModels(sess.models);
        if (sess.currentModelId) setCurrentModelId(sess.currentModelId);
        if (sess.modes?.length) setModes(sess.modes);
        if (sess.currentModeId) setCurrentModeId(sess.currentModeId);
        if (sess.commands?.length) setCommands(sess.commands);
        if (sess.usage) setUsage(sess.usage);
        setMessages([]);
        activeAgentMsgIdRef.current = null;
        activeThoughtMsgIdRef.current = null;
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          { id: `sys_${Date.now()}`, kind: "system", text: `Session init failed: ${(err as Error).message}` },
        ]);
      }
    },
    [workspace]
  );

  // Setup ACP WebSocket
  useEffect(() => {
    const client = new AcpSocketClient({
      onStateChange: (state) => {
        setConnState(state);
        if (state === "connected") {
          setBridgeNote("");
        }
      },
      onEvent: (ev) => {
        const type = String(ev.type || "");
        if (type === "acp_state") {
          if (Array.isArray(ev.pendingPermissions)) {
            setPermissions(ev.pendingPermissions as PermissionRequest[]);
          }
          if (Array.isArray(ev.changedFiles)) {
            setChangedFiles(ev.changedFiles as ChangedFile[]);
          }
          return;
        }
        if (type === "changed_files_update") {
          setChangedFiles((ev.files as ChangedFile[]) || []);
          setExplorerTick((t) => t + 1);
          return;
        }
        if (type === "permission_request") {
          const perm = ev as unknown as PermissionRequest;
          setPermissions((prev) => [...prev.filter((p) => p.requestId !== perm.requestId), perm]);
          return;
        }
        if (type === "permission_resolved") {
          const reqId = String(ev.requestId || "");
          setPermissions((prev) => prev.filter((p) => p.requestId !== reqId));
          return;
        }
        if (type === "session_update") {
          const update = (ev.update || {}) as Record<string, unknown>;
          const kind = String(update.sessionUpdate || update.type || "");

          if (kind === "available_commands_update" && Array.isArray(update.availableCommands)) {
            setCommands(update.availableCommands as SlashCommand[]);
            return;
          }
          if (kind === "usage_update") {
            setUsage({ used: Number(update.used || 0), size: Number(update.size || 1048576) });
            return;
          }
          if (kind === "current_mode_update" && typeof update.currentModeId === "string") {
            setCurrentModeId(update.currentModeId);
            return;
          }
          if (kind === "agent_message_chunk") {
            const content = (update.content || {}) as { text?: string };
            const chunkText = String(content.text || "");
            if (!chunkText) return;
            activeThoughtMsgIdRef.current = null;
            setMessages((prev) => {
              const id = activeAgentMsgIdRef.current;
              if (id && prev.some((m) => m.id === id)) {
                return prev.map((m) => (m.id === id ? { ...m, text: m.text + chunkText } : m));
              }
              const newId = `ag_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
              activeAgentMsgIdRef.current = newId;
              return [...prev, { id: newId, kind: "agent", text: chunkText }];
            });
            return;
          }
          if (kind === "agent_thought_chunk") {
            const content = (update.content || {}) as { text?: string };
            const chunkText = String(content.text || "");
            if (!chunkText) return;
            setMessages((prev) => {
              const id = activeThoughtMsgIdRef.current;
              if (id && prev.some((m) => m.id === id)) {
                return prev.map((m) => (m.id === id ? { ...m, text: m.text + chunkText } : m));
              }
              const newId = `th_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
              activeThoughtMsgIdRef.current = newId;
              return [...prev, { id: newId, kind: "thought", text: chunkText, collapsed: true }];
            });
            return;
          }
          if (kind === "tool_call" || kind === "tool_call_update") {
            activeAgentMsgIdRef.current = null;
            const callId = String(update.toolCallId || update.id || `tc_${Date.now()}`);
            setMessages((prev) => {
              const exists = prev.find((m) => m.toolCallId === callId);
              if (exists) {
                return prev.map((m) =>
                  m.toolCallId === callId
                    ? {
                        ...m,
                        title: String(update.title || m.title || "Tool Call"),
                        status: String(update.status || m.status || "running"),
                        rawInput: update.rawInput !== undefined ? update.rawInput : m.rawInput,
                        rawOutput: update.rawOutput !== undefined ? update.rawOutput : m.rawOutput,
                      }
                    : m
                );
              }
              return [
                ...prev,
                {
                  id: `tool_${callId}`,
                  kind: "tool",
                  toolCallId: callId,
                  title: String(update.title || "Tool Call"),
                  status: String(update.status || "running"),
                  rawInput: update.rawInput,
                  rawOutput: update.rawOutput,
                  text: "",
                  collapsed: true,
                },
              ];
            });
            return;
          }
          if (kind === "plan" && Array.isArray(update.entries)) {
            const lines = (update.entries as { content?: string; status?: string }[])
              .map((e) => `${e.status === "completed" ? "✓" : e.status === "in_progress" ? "▸" : "○"} ${e.content || ""}`)
              .join("\n");
            setMessages((prev) => [...prev, { id: `plan_${Date.now()}`, kind: "plan", text: lines }]);
          }
        }
      },
    });
    acpRef.current = client;
    client.connect();

    // Auto-start Termux bridge on Android if unreachable
    const timer = window.setTimeout(() => {
      bridgeApi.health().catch(() => {
        triggerTermuxStart();
      });
    }, 600);

    return () => {
      clearTimeout(timer);
      client.disconnect();
    };
  }, [triggerTermuxStart]);

  // Auto-create ACP session & load models/conversations once connected
  useEffect(() => {
    if (!connected) return;
    if (!sessionId) startNewSession(workspace);
    refreshConversations();
    bridgeApi
      .agyModels()
      .then((res) => {
        if (res.models?.length) {
          setModels((prev) => (prev.length > 0 ? prev : res.models));
        }
      })
      .catch(() => {});
  }, [connected, sessionId, startNewSession, workspace, refreshConversations]);

  // File & Diff helpers
  const openFile = useCallback(async (filePath: string) => {
    const existing = tabs.find((t) => t.path === filePath && !t.isDiff);
    if (existing) {
      setActiveTabId(existing.id);
      if (isMobileWidth()) setLeftOpen(false);
      return;
    }
    try {
      const res = await bridgeApi.readFile(filePath);
      const id = `file:${res.path}`;
      const newTab: EditorTab = {
        id,
        path: res.path,
        name: basename(res.path),
        content: res.content,
        savedContent: res.content,
        dirty: false,
      };
      setTabs((prev) => [...prev.filter((t) => t.id !== id), newTab]);
      setActiveTabId(id);
      setManagerMode(false);
      if (isMobileWidth()) setLeftOpen(false);
    } catch (err) {
      window.alert(`Failed to open file: ${(err as Error).message}`);
    }
  }, [tabs]);

  const saveTab = useCallback(async (id: string) => {
    const tab = tabs.find((t) => t.id === id);
    if (!tab || tab.isDiff) return;
    await bridgeApi.writeFile(tab.path, tab.content);
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, savedContent: t.content, dirty: false } : t)));
  }, [tabs]);

  const closeTab = useCallback((id: string) => {
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === id);
      const next = prev.filter((t) => t.id !== id);
      if (activeTabId === id) {
        setActiveTabId(next[Math.max(0, idx - 1)]?.id || null);
      }
      return next;
    });
  }, [activeTabId]);

  const openGitDiff = useCallback(async (relPath: string, staged: boolean) => {
    const res = await bridgeApi.gitDiff(workspace, relPath, staged);
    const id = `diff:git:${res.absPath}:${staged}`;
    const tab: EditorTab = {
      id,
      path: res.absPath,
      name: `${basename(res.path)} (diff)`,
      content: "",
      savedContent: "",
      dirty: false,
      isDiff: true,
      diffSource: "git",
      diffOriginal: res.original,
      diffModified: res.modified,
    };
    setTabs((prev) => [...prev.filter((t) => t.id !== id), tab]);
    setActiveTabId(id);
    setManagerMode(false);
  }, [workspace]);

  const openChangedDiff = useCallback((cf: ChangedFile) => {
    const id = `diff:agent:${cf.path}`;
    const tab: EditorTab = {
      id,
      path: cf.path,
      name: `${basename(cf.path)} (agent)`,
      content: "",
      savedContent: "",
      dirty: false,
      isDiff: true,
      diffSource: "agent",
      diffOriginal: cf.original,
      diffModified: cf.modified,
    };
    setTabs((prev) => [...prev.filter((t) => t.id !== id), tab]);
    setActiveTabId(id);
    setManagerMode(false);
  }, []);

  // Central shortcut dispatcher
  const dispatchShortcut = useCallback(
    (combo: string) => {
      switch (combo) {
        case "Ctrl+Shift+P":
          setPaletteMode("commands");
          setPaletteOpen(true);
          break;
        case "Ctrl+P":
          setPaletteMode("files");
          setPaletteOpen(true);
          break;
        case "Ctrl+E":
          setManagerMode((v) => !v);
          break;
        case "Ctrl+B":
          setLeftOpen((v) => !v);
          break;
        case "Ctrl+`":
          setTermOpen((v) => !v);
          break;
        case "Ctrl+,":
          setSettingsOpen(true);
          break;
        case "Ctrl+N":
          startNewSession(workspace);
          setRightOpen(true);
          break;
        case "Ctrl+I":
          setInlineAiOpen((v) => !v);
          break;
        case "Ctrl+L": {
          const sel = getSelectionRef.current?.();
          if (sel && sel.text.trim()) {
            const id = `chip_${Date.now()}`;
            setContextChips((prev) => [
              ...prev,
              {
                id,
                label: `${basename(sel.filePath)} (sel)`,
                path: sel.filePath,
                content: `File: ${sel.filePath}\n\`\`\`\n${sel.text}\n\`\`\``,
              },
            ]);
            setRightOpen(true);
          } else {
            setRightOpen((v) => !v);
          }
          break;
        }
        case "Ctrl+S":
          if (activeTabId) saveTab(activeTabId);
          break;
        case "Ctrl+W":
          if (activeTabId) closeTab(activeTabId);
          break;
        case "Esc":
          if (inlineAiOpen) setInlineAiOpen(false);
          else if (paletteOpen) setPaletteOpen(false);
          else if (settingsOpen) setSettingsOpen(false);
          else if (isMobileWidth() && (leftOpen || rightOpen)) {
            setLeftOpen(false);
            setRightOpen(false);
          }
          break;
      }
    },
    [activeTabId, closeTab, inlineAiOpen, leftOpen, paletteOpen, rightOpen, saveTab, settingsOpen, startNewSession, workspace]
  );

  // Bind global key listener + Android bridge hooks
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const combo = eventToCombo(e);
      if (combo) {
        if (combo === "Esc") {
          dispatchShortcut("Esc");
          return;
        }
        e.preventDefault();
        dispatchShortcut(combo);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.__agyDispatchShortcut = dispatchShortcut;
    window.__agyOnTermuxResult = (payload: string) => {
      if (payload === "resume") {
        acpRef.current?.connect();
        return;
      }
      if (payload === "exit=0") {
        setBridgeNote("Bridge running in Termux; connecting...");
      } else {
        setBridgeNote(`Termux: ${payload}`);
      }
      bridgeApi
        .health()
        .then(() => acpRef.current?.connect())
        .catch((err) => {
          setBridgeNote(`Bridge unreachable (${(err as Error).message}). Tap Wake Termux.`);
          acpRef.current?.connect();
        });
    };
    window.__agyHandleBack = () => {
      if (paletteOpen || settingsOpen || inlineAiOpen) {
        dispatchShortcut("Esc");
        return true;
      }
      if (isMobileWidth() && (leftOpen || rightOpen)) {
        setLeftOpen(false);
        setRightOpen(false);
        return true;
      }
      return false;
    };
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dispatchShortcut, inlineAiOpen, leftOpen, paletteOpen, rightOpen, settingsOpen]);

  const handleSendPrompt = async (text: string) => {
    let activeSid = sessionId;
    if (!activeSid) {
      await startNewSession(workspace);
      activeSid = sessionId;
    }
    const client = acpRef.current;
    if (!client) return;

    const chipPrefix = contextChips.map((c) => c.content).join("\n\n");
    const fullText = chipPrefix ? `${chipPrefix}\n\n${text}` : text;
    setContextChips([]);
    setMessages((prev) => [...prev, { id: `u_${Date.now()}`, kind: "user", text }]);
    setAgentBusy(true);
    activeAgentMsgIdRef.current = null;
    activeThoughtMsgIdRef.current = null;

    try {
      let sid = activeSid;
      if (!sid) {
        const s = await client.request<SessionStatePayload>("session/new", { cwd: workspace });
        sid = s.sessionId;
        setSessionId(sid);
      }
      await client.request("session/prompt", {
        sessionId: sid,
        prompt: [{ type: "text", text: fullText }],
      });
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `err_${Date.now()}`, kind: "system", text: `Error: ${(err as Error).message}` },
      ]);
    } finally {
      setAgentBusy(false);
      activeAgentMsgIdRef.current = null;
      activeThoughtMsgIdRef.current = null;
    }
  };

  const handlePickWorkspace = () => {
    const next = window.prompt("Open workspace folder path:", workspace);
    if (!next?.trim()) return;
    const clean = next.trim();
    setWorkspace(clean);
    saveWorkspace(clean);
    setSessionId(null);
    setExplorerTick((t) => t + 1);
  };

  const handleLocalSlash = (cmd: string): boolean => {
    if (cmd === "clear") {
      startNewSession(workspace);
      return true;
    }
    if (cmd === "usage" || cmd === "config") {
      setSettingsOpen(true);
      return true;
    }
    if (cmd === "mcp" || cmd === "plugins") {
      setLeftView("plugins");
      setLeftOpen(true);
      return true;
    }
    return false;
  };

  const agentNode = (
    <AgentPanel
      workspace={workspace}
      connected={connected}
      sessionId={sessionId}
      models={models}
      currentModelId={currentModelId}
      modes={modes}
      currentModeId={currentModeId}
      commands={commands}
      usage={usage}
      messages={messages}
      busy={agentBusy}
      permissions={permissions}
      contextChips={contextChips}
      onNewConversation={() => startNewSession(workspace)}
      onChangeModel={(modelId) => {
        setCurrentModelId(modelId);
        if (sessionId) acpRef.current?.request("session/set_model", { sessionId, modelId }).catch(() => {});
      }}
      onChangeMode={(modeId) => {
        setCurrentModeId(modeId);
        if (sessionId) acpRef.current?.request("session/set_mode", { sessionId, modeId }).catch(() => {});
      }}
      onSendPrompt={handleSendPrompt}
      onCancel={() => {
        if (sessionId) acpRef.current?.request("session/cancel", { sessionId }).catch(() => {});
      }}
      onReplyPermission={(requestId, optionId) => {
        acpRef.current?.request("permission/reply", { requestId, optionId }).catch(() => {});
      }}
      onRemoveChip={(id) => setContextChips((prev) => prev.filter((c) => c.id !== id))}
      onLocalSlash={handleLocalSlash}
      onShellOutput={(cmd, output) => {
        setMessages((prev) => [
          ...prev,
          { id: `sh_${Date.now()}`, kind: "shell", title: `$ ${cmd}`, text: output },
        ]);
      }}
      onToggleCollapse={(msgId) =>
        setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, collapsed: !m.collapsed } : m)))
      }
    />
  );

  const gitCount = (gitStatus?.staged.length || 0) + (gitStatus?.unstaged.length || 0) + (gitStatus?.untracked.length || 0);

  return (
    <div className="app-shell">
      <TitleBar
        workspace={workspace}
        connState={connState}
        managerMode={managerMode}
        leftOpen={leftOpen}
        rightOpen={rightOpen}
        termOpen={termOpen}
        onToggleManager={() => setManagerMode((v) => !v)}
        onToggleLeft={() => setLeftOpen((v) => !v)}
        onToggleRight={() => setRightOpen((v) => !v)}
        onToggleTerm={() => setTermOpen((v) => !v)}
        onOpenPalette={(m) => {
          setPaletteMode(m);
          setPaletteOpen(true);
        }}
        onPickWorkspace={handlePickWorkspace}
        onReconnect={triggerTermuxStart}
      />

      {!connected && (
        <div className="bridge-banner">
          <span>{bridgeNote || "Termux bridge disconnected (127.0.0.1:" + getBridgeConfig().port + ")."}</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" style={{ padding: "2px 8px", fontSize: 11 }} onClick={triggerTermuxStart}>
              Start / Reconnect
            </button>
            {window.AndroidBridge?.isAndroidApp() && (
              <button
                className="btn"
                style={{ padding: "2px 8px", fontSize: 11 }}
                onClick={() => {
                  const cfg = getBridgeConfig();
                  window.AndroidBridge?.wakeTermuxAndStart(cfg.port, cfg.token);
                }}
              >
                Wake Termux
              </button>
            )}
          </div>
        </div>
      )}

      {managerMode ? (
        <AgentManagerView
          workspace={workspace}
          sessionId={sessionId}
          connected={connected}
          changedFiles={changedFiles}
          conversations={conversations}
          onRefreshConversations={refreshConversations}
          onNewConversation={() => startNewSession(workspace)}
          onOpenChangedDiff={openChangedDiff}
          onAcceptChange={(p) => bridgeApi.changesAccept(p).then((r) => setChangedFiles(r.files))}
          onRevertChange={(p) => bridgeApi.changesRevert(p).then((r) => setChangedFiles(r.files))}
          onPickWorkspace={handlePickWorkspace}
        >
          {agentNode}
        </AgentManagerView>
      ) : (
        <div className="workbench">
          <ActivityBar
            active={leftView}
            leftOpen={leftOpen}
            gitCount={gitCount}
            onSelect={(view) => {
              if (leftOpen && leftView === view) setLeftOpen(false);
              else {
                setLeftView(view);
                setLeftOpen(true);
              }
            }}
            onOpenSettings={() => setSettingsOpen(true)}
          />

          {(leftOpen || rightOpen) && (
            <div
              className="drawer-backdrop"
              onClick={() => {
                setLeftOpen(false);
                setRightOpen(false);
              }}
            />
          )}

          {leftOpen && (
            <aside className="left-sidebar">
              {leftView === "explorer" && (
                <ExplorerPanel
                  workspace={workspace}
                  activeFile={tabs.find((t) => t.id === activeTabId)?.path || null}
                  onOpenFile={openFile}
                  refreshTick={explorerTick}
                  connected={connected}
                />
              )}
              {leftView === "git" && (
                <GitPanel
                  workspace={workspace}
                  connected={connected}
                  onStatusChange={setGitStatus}
                  onOpenDiff={openGitDiff}
                />
              )}
              {leftView === "plugins" && <PluginsMcpPanel connected={connected} />}
              {leftView === "conversations" && (
                <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                  <div className="panel-header">
                    <span>Conversations</span>
                  </div>
                  <div className="panel-scroll" style={{ padding: 6 }}>
                    {conversations.length === 0 ? (
                      <div className="empty-state">No saved conversations.</div>
                    ) : (
                      conversations.map((c) => (
                        <div key={c.id} className="tree-row" title={c.line}>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", fontSize: 11.5 }}>{c.line}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </aside>
          )}

          <div className="center-col">
            <CodeEditorPane
              tabs={tabs}
              activeTabId={activeTabId}
              workspace={workspace}
              fontSize={fontSize}
              wordWrap={wordWrap}
              inlineAiOpen={inlineAiOpen}
              currentModel={currentModelId || undefined}
              onSelectTab={setActiveTabId}
              onCloseTab={closeTab}
              onChangeContent={(id, content) =>
                setTabs((prev) =>
                  prev.map((t) => (t.id === id ? { ...t, content, dirty: content !== t.savedContent } : t))
                )
              }
              onSaveTab={saveTab}
              onAcceptDiff={async (tab) => {
                if (tab.diffSource === "agent") {
                  await bridgeApi.changesAccept(tab.path);
                  closeTab(tab.id);
                } else if (tab.diffSource === "inline") {
                  await bridgeApi.writeFile(tab.path, tab.diffModified || "");
                  setTabs((prev) =>
                    prev.map((t) =>
                      t.path === tab.path && !t.isDiff
                        ? { ...t, content: tab.diffModified || "", savedContent: tab.diffModified || "", dirty: false }
                        : t
                    )
                  );
                  closeTab(tab.id);
                }
              }}
              onRejectDiff={async (tab) => {
                if (tab.diffSource === "agent") {
                  await bridgeApi.changesRevert(tab.path);
                }
                closeTab(tab.id);
              }}
              onCloseInlineAi={() => setInlineAiOpen(false)}
              onApplyInlineAi={(tabId, original, modified) => {
                const srcTab = tabs.find((t) => t.id === tabId);
                if (!srcTab) return;
                const diffId = `diff:inline:${srcTab.path}`;
                setTabs((prev) => [
                  ...prev.filter((t) => t.id !== diffId),
                  {
                    id: diffId,
                    path: srcTab.path,
                    name: `${srcTab.name} (inline)`,
                    content: "",
                    savedContent: "",
                    dirty: false,
                    isDiff: true,
                    diffSource: "inline",
                    diffOriginal: original,
                    diffModified: modified,
                  },
                ]);
                setActiveTabId(diffId);
              }}
              onRegisterGetSelection={(fn) => {
                getSelectionRef.current = fn;
              }}
            />

            {termOpen && (
              <TerminalPanel
                workspace={workspace}
                connected={connected}
                onClose={() => setTermOpen(false)}
                onRegisterSender={(fn) => {
                  termSenderRef.current = fn;
                }}
              />
            )}
          </div>

          {rightOpen && <aside className="right-agent-panel">{agentNode}</aside>}
        </div>
      )}

      {showTouchBar && (
        <TouchShortcutBar
          ctrlSticky={ctrlSticky}
          onToggleCtrl={() => setCtrlSticky((v) => !v)}
          onShortcut={dispatchShortcut}
          onSendTerminal={(seq) => {
            if (!termOpen) setTermOpen(true);
            termSenderRef.current?.(seq);
          }}
        />
      )}

      <footer className="statusbar">
        <div className="statusbar-group">
          <span>{gitStatus?.branch ? `⎇ ${gitStatus.branch}` : "Antigravity"}</span>
          <span>{connState === "connected" ? "Bridge OK" : "Offline"}</span>
        </div>
        <div className="statusbar-group">
          <span>{models.find((m) => (m.modelId || m.id) === currentModelId)?.name || currentModelId || "No Model"}</span>
          <span>{changedFiles.length > 0 ? `${changedFiles.length} agent edits` : "UTF-8"}</span>
        </div>
      </footer>

      <CommandPalette
        open={paletteOpen}
        mode={paletteMode}
        workspace={workspace}
        connected={connected}
        onClose={() => setPaletteOpen(false)}
        onOpenFile={openFile}
        onRunCommand={dispatchShortcut}
      />

      <SettingsModal
        open={settingsOpen}
        connState={connState}
        fontSize={fontSize}
        wordWrap={wordWrap}
        showTouchBar={showTouchBar}
        onChangeFontSize={setFontSize}
        onChangeWordWrap={setWordWrap}
        onChangeShowTouchBar={setShowTouchBar}
        onReconnect={triggerTermuxStart}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
};
