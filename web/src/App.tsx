import React, { useCallback, useEffect, useRef, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { ActivityBar } from "./components/ActivityBar";
import { AgentManagerView } from "./components/AgentManagerView";
import { AgentPanel } from "./components/AgentPanel";
import { AutomationsPanel } from "./components/AutomationsPanel";
import { CodeEditorPane } from "./components/CodeEditorPane";
import { CommandPalette, type PaletteMode } from "./components/CommandPalette";
import { ExplorerPanel } from "./components/ExplorerPanel";
import { FolderPickerModal } from "./components/FolderPickerModal";
import { GitPanel } from "./components/GitPanel";
import { PluginsMcpPanel } from "./components/PluginsMcpPanel";
import { GoToLineModal, SymbolOutlineModal } from "./components/QuickModals";
import { SearchPanel } from "./components/SearchPanel";
import { SettingsModal, type SettingsTab } from "./components/SettingsModal";
import { TerminalPanel } from "./components/TerminalPanel";
import { TitleBar } from "./components/TitleBar";
import { TouchShortcutBar } from "./components/TouchShortcutBar";
import {
  AcpSocketClient,
  bridgeApi,
  getBridgeConfig,
  getNotificationPrefs,
  getRememberYolo,
  getSavedSession,
  getSavedWorkspace,
  getSavedYoloEnabled,
  saveActiveSession,
  saveNotificationPrefs,
  saveRememberYolo,
  saveWorkspace,
  saveYoloEnabled,
  type SessionStatePayload,
} from "./lib/bridge";
import { eventToCombo } from "./lib/shortcuts";
import { applyThemeToDocument, getSavedThemeId, getThemeById, saveThemeId } from "./lib/themes";
import type {
  ActivityView,
  AgentMessageItem,
  AgyModel,
  AgyMode,
  BridgeConnState,
  ChangedFile,
  CheckpointInfo,
  ContextChip,
  ConversationSummary,
  EditorTab,
  GitStatus,
  ImageAttachment,
  LayoutMode,
  NotificationPrefs,
  OrchestratorConfig,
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
  const [managerRailOpen, setManagerRailOpen] = useState(() => !isMobileWidth());
  const [managerAuxOpen, setManagerAuxOpen] = useState(() => !isMobileWidth());
  const [agentMaximized, setAgentMaximized] = useState(false);
  const [termOpen, setTermOpen] = useState(false);
  const [quotaRows, setQuotaRows] = useState<{ modelGroup: string; window: string; remaining: string; resetsAt: string }[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState<PaletteMode>("files");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("bridge");
  const [themeId, setThemeId] = useState<string>(getSavedThemeId);
  const activeTheme = getThemeById(themeId);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() =>
    localStorage.getItem("agy_ide_layout") === "knowledge" ? "knowledge" : "engineering"
  );
  const [extraFolders, setExtraFolders] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("agy_ide_extra_folders") || "[]"); } catch { return []; }
  });
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("agy_ide_pinned_convs") || "[]"); } catch { return []; }
  });
  const [externalQuote, setExternalQuote] = useState<{ text: string; nonce: number } | null>(null);
  const [voiceTriggerNonce, setVoiceTriggerNonce] = useState(0);
  const [inlineAiOpen, setInlineAiOpen] = useState(false);
  const [folderPickerMode, setFolderPickerMode] = useState<"workspace" | "add" | null>(null);
  const [goToLineOpen, setGoToLineOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [ctrlSticky, setCtrlSticky] = useState(false);
  const [jumpTarget, setJumpTarget] = useState<{ path: string; line: number; col?: number; nonce: number } | null>(null);
  const [problemsCount, setProblemsCount] = useState(0);
  const [convFilter, setConvFilter] = useState("");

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
  const [orchestrator, setOrchestrator] = useState<OrchestratorConfig>({
    model: "Orchestrator (Neon)",
    planner: "Gemini Neon (High)",
    executor: "Gemini Helium (Medium)",
  });
  const [modes, setModes] = useState<AgyMode[]>([]);
  const [currentModeId, setCurrentModeId] = useState<string>("default");
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [usage, setUsage] = useState({ used: 0, size: 1048576 });
  const [messages, setMessages] = useState<AgentMessageItem[]>([]);
  const [agentBusy, setAgentBusy] = useState(false);
  const [permissions, setPermissions] = useState<PermissionRequest[]>([]);
  const [changedFiles, setChangedFiles] = useState<ChangedFile[]>([]);
  const [checkpoints, setCheckpoints] = useState<CheckpointInfo[]>([]);
  const [contextChips, setContextChips] = useState<ContextChip[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [yoloMode, setYoloMode] = useState(false);
  const [yoloAutoApprovedCount, setYoloAutoApprovedCount] = useState(0);
  const [rememberYolo, setRememberYolo] = useState<boolean>(getRememberYolo);
  const [notifyPrefs, setNotifyPrefs] = useState<NotificationPrefs>(getNotificationPrefs);

  const isForegroundRef = useRef(true);
  const notifyPrefsRef = useRef<NotificationPrefs>(notifyPrefs);
  notifyPrefsRef.current = notifyPrefs;

  const getSelectionRef = useRef<(() => { filePath: string; text: string; from: number; to: number } | null) | null>(null);
  const termSenderRef = useRef<((data: string) => void) | null>(null);
  const activeAgentMsgIdRef = useRef<string | null>(null);
  const activeThoughtMsgIdRef = useRef<string | null>(null);
  const activeUserMsgIdRef = useRef<string | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const restoringSessionRef = useRef(false);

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
    async (cwdOverride?: string, opts?: { clearSaved?: boolean }) => {
      const client = acpRef.current;
      if (!client) return;
      const targetCwd = cwdOverride || workspace;
      if (opts?.clearSaved) {
        saveActiveSession(targetCwd, null);
      }
      try {
        const sess = await client.request<SessionStatePayload>("session/new", {
          cwd: targetCwd,
        });
        activeSessionIdRef.current = sess.sessionId;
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
        activeUserMsgIdRef.current = null;
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          { id: `sys_${Date.now()}`, kind: "system", text: `Session init failed: ${(err as Error).message}` },
        ]);
      }
    },
    [workspace]
  );

  // Apply selected VS Code theme live
  useEffect(() => {
    applyThemeToDocument(activeTheme);
    saveThemeId(activeTheme.id);
  }, [activeTheme.id]);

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
          if (Array.isArray(ev.checkpoints)) {
            setCheckpoints(ev.checkpoints as CheckpointInfo[]);
          }
          if (typeof ev.yoloMode === "boolean") {
            setYoloMode(ev.yoloMode);
          }
          if (typeof ev.yoloAutoApprovedCount === "number") {
            setYoloAutoApprovedCount(ev.yoloAutoApprovedCount);
          }
          return;
        }
        if (type === "yolo_state") {
          setYoloMode(Boolean(ev.enabled));
          if (typeof ev.autoApprovedCount === "number") {
            setYoloAutoApprovedCount(ev.autoApprovedCount);
          }
          return;
        }
        if (type === "permission_auto_approved") {
          if (typeof ev.count === "number") {
            setYoloAutoApprovedCount(ev.count);
          }
          return;
        }
        if (type === "checkpoints_update") {
          setCheckpoints((ev.checkpoints as CheckpointInfo[]) || []);
          return;
        }
        if (type === "file_changed_on_disk") {
          const changedPath = String(ev.path || "");
          const nextContent = String(ev.content ?? "");
          if (changedPath) {
            setTabs((prev) =>
              prev.map((t) => {
                if (t.isDiff || t.path !== changedPath) return t;
                if (!t.dirty) {
                  return { ...t, content: nextContent, savedContent: nextContent, diskChanged: false, diskContent: undefined };
                }
                return { ...t, diskChanged: true, diskContent: nextContent };
              })
            );
          }
          return;
        }
        if (type === "changed_files_update") {
          setChangedFiles((ev.files as ChangedFile[]) || []);
          setExplorerTick((t) => t + 1);
          return;
        }
        if (type === "notify_event") {
          const notifId = String(ev.notifId || "");
          if (notifId) {
            acpRef.current?.request("notify/ack", { notifId }).catch(() => {});
          }
          const prefs = notifyPrefsRef.current;
          const kind = String(ev.kind || "");
          const kindAllowed =
            kind === "permission_request"
              ? prefs.onPermission
              : kind === "task_error"
                ? prefs.onError
                : kind === "task_completed" || kind === "automation_finished"
                  ? prefs.onComplete
                  : true;
          const nativeFg = window.AndroidBridge?.isAppForeground?.();
          const inForeground = typeof nativeFg === "boolean" ? nativeFg : isForegroundRef.current;
          if (!prefs.enabled || !kindAllowed || (!prefs.always && inForeground)) {
            return;
          }
          const title = String(ev.title || "Antigravity IDE");
          const body = String(ev.body || "");
          const tag = String(ev.tag || notifId);
          if (kind === "permission_request") {
            window.AndroidBridge?.showPermissionNotification?.(
              String(ev.requestId || ""),
              title,
              body,
              String(ev.allowOptionId || "allow_once"),
              String(ev.denyOptionId || "reject_once")
            );
          } else {
            const channel = kind === "automation_finished" ? "antigravity_automations" : "antigravity_tasks";
            window.AndroidBridge?.showTaskNotification?.(channel, title, body, tag);
          }
          return;
        }
        if (type === "automation_finished") {
          return;
        }
        if (type === "permission_request") {
          const perm = ev as unknown as PermissionRequest;
          setPermissions((prev) => [...prev.filter((p) => p.requestId !== perm.requestId), perm]);
          return;
        }
        if (type === "permission_resolved") {
          const reqId = String(ev.requestId || "");
          window.AndroidBridge?.cancelNotification?.(`perm_${reqId}`);
          setPermissions((prev) => prev.filter((p) => p.requestId !== reqId));
          return;
        }
        if (type === "session_update") {
          if (
            typeof ev.sessionId === "string" &&
            ev.sessionId &&
            activeSessionIdRef.current &&
            ev.sessionId !== activeSessionIdRef.current
          ) {
            return;
          }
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
          if (kind === "user_message_chunk") {
            const content = (update.content || {}) as { text?: string };
            const chunkText = String(content.text || "");
            if (!chunkText) return;
            activeAgentMsgIdRef.current = null;
            activeThoughtMsgIdRef.current = null;
            setMessages((prev) => {
              const id = activeUserMsgIdRef.current;
              if (id && prev.some((m) => m.id === id)) {
                return prev.map((m) => (m.id === id ? { ...m, text: m.text + chunkText } : m));
              }
              const newId = `ru_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
              activeUserMsgIdRef.current = newId;
              return [...prev, { id: newId, kind: "user", text: chunkText }];
            });
            return;
          }
          if (kind === "agent_message_chunk") {
            const content = (update.content || {}) as { text?: string };
            const chunkText = String(content.text || "");
            if (!chunkText) return;
            activeThoughtMsgIdRef.current = null;
            activeUserMsgIdRef.current = null;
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
            activeUserMsgIdRef.current = null;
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
            activeUserMsgIdRef.current = null;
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

  // Track visibility & sync notification/YOLO preferences with bridge
  useEffect(() => {
    const syncVisibility = (fg: boolean) => {
      isForegroundRef.current = fg;
      acpRef.current?.request("client/visibility", { foreground: fg }).catch(() => {});
    };
    window.__agyOnVisibilityChange = syncVisibility;
    const onVisChange = () => syncVisibility(!document.hidden);
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisChange);
    };
  }, []);

  // Load models/orchestrator/conversations/usage once connected
  useEffect(() => {
    if (!connected) return;
    acpRef.current?.request("client/visibility", { foreground: isForegroundRef.current }).catch(() => {});
    acpRef.current?.request("client/notify_prefs", { prefs: notifyPrefsRef.current }).catch(() => {});
    const initialYolo = getRememberYolo() && getSavedYoloEnabled();
    acpRef.current?.request("yolo/set", { enabled: initialYolo, sessionId: activeSessionIdRef.current || "" }).catch(() => {});
    refreshConversations();
    bridgeApi
      .agyOrchestrator()
      .then((cfg) => {
        if (cfg) setOrchestrator(cfg);
      })
      .catch(() => {});
    bridgeApi
      .agyModels()
      .then((res) => {
        const fetched = res.models || [];
        const fallbackOrch: AgyModel[] = [
          { modelId: "gemini-pro-orchestrator-neon", id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
          { modelId: "gemini-pro-orchestrator", id: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)" },
        ];
        setModels((prev) => {
          const map = new Map<string, AgyModel>();
          for (const m of [...fallbackOrch, ...prev, ...fetched]) {
            const key = m.modelId || m.id || m.name;
            if (key && !map.has(key)) map.set(key, m);
          }
          return Array.from(map.values());
        });
      })
      .catch(() => {});
    const refreshUsage = () => {
      bridgeApi
        .agyUsage()
        .then((res) => {
          if (Array.isArray(res.rows)) setQuotaRows(res.rows);
        })
        .catch(() => {});
    };
    refreshUsage();
    const usageTimer = window.setInterval(refreshUsage, 120_000);
    return () => clearInterval(usageTimer);
  }, [connected, refreshConversations]);

  // Refresh conversations when opening Conversations tab or Agent Manager
  useEffect(() => {
    if (connected && (leftView === "conversations" || managerMode)) {
      refreshConversations();
    }
  }, [connected, leftView, managerMode, refreshConversations]);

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

  const openBranchDiff = useCallback(async (baseBranch: string, relPath: string) => {
    const res = await bridgeApi.gitBranchFileDiff(workspace, baseBranch, relPath);
    const id = `diff:branch:${res.absPath}:${baseBranch}`;
    const tab: EditorTab = {
      id,
      path: res.absPath,
      name: `${basename(res.path)} (${baseBranch})`,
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

  const openFileAndJump = useCallback(
    async (filePath: string, line: number, col = 1) => {
      await openFile(filePath);
      setJumpTarget({ path: filePath, line, col, nonce: Date.now() });
    },
    [openFile]
  );

  const openConversation = useCallback(
    async (convId: string, opts?: { silentFallbackToNew?: boolean }) => {
      activeSessionIdRef.current = convId;
      setSessionId(convId);
      activeUserMsgIdRef.current = null;
      activeAgentMsgIdRef.current = null;
      activeThoughtMsgIdRef.current = null;
      setMessages([{ id: `sys_load_${Date.now()}`, kind: "system", text: "Loading conversation..." }]);
      if (!opts?.silentFallbackToNew) setRightOpen(true);

      let hasTranscript = false;
      try {
        const tr = await bridgeApi.agyTranscript(convId, 150);
        hasTranscript = tr.messages.length > 0;
        if (hasTranscript) {
          const prefix: AgentMessageItem[] = tr.truncated
            ? [{ id: `tr_note_${Date.now()}`, kind: "system", text: `Showing latest ${tr.messages.length} items (${tr.totalLines} transcript entries).` }]
            : [];
          setMessages([...prefix, ...tr.messages]);
        } else {
          setMessages([]);
        }
      } catch (err) {
        if (!opts?.silentFallbackToNew) {
          setMessages([{ id: `tr_err_${Date.now()}`, kind: "system", text: `Transcript unavailable: ${(err as Error).message}` }]);
        } else {
          setMessages([]);
        }
      }

      try {
        const sess = await acpRef.current?.request<SessionStatePayload>(
          hasTranscript ? "session/resume" : "session/load",
          {
            sessionId: convId,
            cwd: workspace,
            replay: !hasTranscript,
          }
        );
        if (sess?.models?.length) setModels(sess.models);
        if (sess?.currentModelId) setCurrentModelId(sess.currentModelId);
        if (sess?.modes?.length) setModes(sess.modes);
        if (sess?.currentModeId) setCurrentModeId(sess.currentModeId);
        if (sess?.commands?.length) setCommands(sess.commands);
        if (sess?.usage) setUsage(sess.usage);
        saveActiveSession(workspace, convId);
      } catch (err) {
        if (opts?.silentFallbackToNew) {
          saveActiveSession(workspace, null);
          await startNewSession(workspace);
          return;
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `res_err_${Date.now()}`,
            kind: "system",
            text: `Live resume failed (${(err as Error).message}). Transcript is read-only — tap Fork or start a new chat to continue.`,
          },
        ]);
      }
      if (!opts?.silentFallbackToNew && isMobileWidth()) setLeftOpen(false);
    },
    [workspace, startNewSession]
  );

  // Restore last saved session for workspace (or start fresh) once connected
  useEffect(() => {
    if (!connected || sessionId || restoringSessionRef.current) return;
    restoringSessionRef.current = true;
    const saved = getSavedSession(workspace);
    const task = saved ? openConversation(saved, { silentFallbackToNew: true }) : startNewSession(workspace);
    Promise.resolve(task).finally(() => {
      restoringSessionRef.current = false;
    });
  }, [connected, sessionId, workspace, openConversation, startNewSession]);

  const forkConversation = useCallback(
    async (convId: string) => {
      try {
        const sess = await acpRef.current?.request<SessionStatePayload>("session/fork", {
          sessionId: convId,
          cwd: workspace,
        });
        if (sess?.sessionId) {
          activeSessionIdRef.current = sess.sessionId;
          setSessionId(sess.sessionId);
          saveActiveSession(workspace, sess.sessionId);
          setMessages([{ id: `fk_${Date.now()}`, kind: "system", text: `Forked from ${convId.slice(0, 8)} → ${sess.sessionId.slice(0, 8)}` }]);
          refreshConversations();
          setRightOpen(true);
        }
      } catch (err) {
        setMessages((prev) => [...prev, { id: `fk_err_${Date.now()}`, kind: "system", text: `Fork failed: ${(err as Error).message}` }]);
      }
    },
    [workspace, refreshConversations]
  );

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
        case "Ctrl+K":
          setPaletteMode("conversations");
          setPaletteOpen(true);
          break;
        case "Ctrl+Shift+K":
          if (permissions.length > 0) {
            const p = permissions[0];
            const allow = p.options.find((o) => /allow|approve|once/i.test(o.optionId || o.name || ""));
            acpRef.current?.request("permission/reply", { requestId: p.requestId, optionId: allow?.optionId || "allow_once" }).catch(() => {});
          }
          break;
        case "Ctrl+M":
          setRightOpen(true);
          setVoiceTriggerNonce((n) => n + 1);
          break;
        case "Ctrl+J":
          setTermOpen((v) => !v);
          break;
        case "Ctrl+Shift+F":
          setManagerMode(false);
          setLeftView("search");
          setLeftOpen(true);
          break;
        case "Ctrl+G":
          setGoToLineOpen(true);
          break;
        case "Ctrl+Shift+O":
          setOutlineOpen(true);
          break;
        case "Ctrl+E":
          setManagerMode((v) => !v);
          break;
        case "Ctrl+B":
          if (managerMode) setManagerRailOpen((v) => !v);
          else setLeftOpen((v) => !v);
          break;
        case "Ctrl+`":
          setTermOpen((v) => !v);
          break;
        case "Ctrl+,":
          setSettingsTab("bridge");
          setSettingsOpen(true);
          break;
        case "Theme":
          setSettingsTab("themes");
          setSettingsOpen(true);
          break;
        case "OpenFolder":
          setFolderPickerMode("workspace");
          break;
        case "Ctrl+N":
          startNewSession(workspace, { clearSaved: true });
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
          if (folderPickerMode) setFolderPickerMode(null);
          else if (inlineAiOpen) setInlineAiOpen(false);
          else if (goToLineOpen) setGoToLineOpen(false);
          else if (outlineOpen) setOutlineOpen(false);
          else if (paletteOpen) setPaletteOpen(false);
          else if (settingsOpen) setSettingsOpen(false);
          else if (isMobileWidth() && (leftOpen || rightOpen)) {
            setLeftOpen(false);
            setRightOpen(false);
          }
          break;
      }
    },
    [activeTabId, closeTab, goToLineOpen, inlineAiOpen, leftOpen, outlineOpen, paletteOpen, rightOpen, saveTab, settingsOpen, startNewSession, workspace]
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
    window.__agyOnDeepLinkPrompt = (prompt: string) => {
      if (prompt) {
        setRightOpen(true);
        setExternalQuote({ text: prompt, nonce: Date.now() });
      }
    };
    const initialDeepLink = window.AndroidBridge?.consumeDeepLinkPrompt?.();
    if (initialDeepLink) {
      setRightOpen(true);
      setExternalQuote({ text: initialDeepLink, nonce: Date.now() });
    }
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

  const handleSendPrompt = async (text: string, images: ImageAttachment[] = []) => {
    let activeSid = sessionId;
    if (!activeSid) {
      await startNewSession(workspace);
      activeSid = sessionId;
    }
    const client = acpRef.current;
    if (!client) return;

    const checkpointId = `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const chipPrefix = contextChips.map((c) => c.content).join("\n\n");
    const fullText = chipPrefix ? `${chipPrefix}\n\n${text}` : text;
    setContextChips([]);
    setMessages((prev) => [...prev, { id: `u_${Date.now()}`, kind: "user", text, checkpointId }]);
    setAgentBusy(true);
    activeAgentMsgIdRef.current = null;
    activeThoughtMsgIdRef.current = null;

    const promptItems: Record<string, unknown>[] = [{ type: "text", text: fullText }];
    for (const img of images) {
      promptItems.push({ type: "image", data: img.base64, mimeType: img.mimeType });
    }

    try {
      let sid = activeSid;
      if (!sid) {
        const s = await client.request<SessionStatePayload>("session/new", { cwd: workspace });
        sid = s.sessionId;
        activeSessionIdRef.current = sid;
        setSessionId(sid);
      }
      saveActiveSession(workspace, sid);
      await client.request("session/prompt", {
        sessionId: sid,
        cwd: workspace,
        prompt: promptItems,
        checkpointId,
        label: text.slice(0, 60),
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
      refreshConversations();
      window.setTimeout(refreshConversations, 2500);
      bridgeApi
        .agyUsage()
        .then((res) => {
          if (Array.isArray(res.rows)) setQuotaRows(res.rows);
        })
        .catch(() => {});
    }
  };

  const handleRestoreCheckpoint = async (checkpointId: string, chatOnly: boolean) => {
    if (chatOnly) {
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.checkpointId === checkpointId);
        return idx >= 0 ? prev.slice(0, idx) : prev;
      });
      return;
    }
    if (!window.confirm("Restore checkpoint and revert file edits made from this turn onward?")) return;
    try {
      const res = await bridgeApi.restoreCheckpoint(checkpointId);
      setCheckpoints(res.checkpoints || []);
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.checkpointId === checkpointId);
        const trimmed = idx >= 0 ? prev.slice(0, idx) : prev;
        return [
          ...trimmed,
          { id: `cp_done_${Date.now()}`, kind: "system", text: `Restored checkpoint (${res.restored.length} file(s) reverted).` },
        ];
      });
    } catch (err) {
      window.alert(`Checkpoint restore failed: ${(err as Error).message}`);
    }
  };

  const handlePickWorkspace = () => {
    setFolderPickerMode("workspace");
  };

  const handleLocalSlash = (cmd: string): boolean => {
    if (cmd === "clear") {
      startNewSession(workspace, { clearSaved: true });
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

  const handleToggleYolo = useCallback((nextEnabled?: boolean) => {
    setYoloMode((prev) => {
      const target = typeof nextEnabled === "boolean" ? nextEnabled : !prev;
      saveYoloEnabled(target);
      acpRef.current?.request("yolo/set", { enabled: target, sessionId: activeSessionIdRef.current || "" }).catch(() => {});
      return target;
    });
  }, []);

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
      checkpoints={checkpoints}
      orchestrator={orchestrator}
      yoloMode={yoloMode}
      yoloAutoApprovedCount={yoloAutoApprovedCount}
      onToggleYolo={() => handleToggleYolo()}
      onNewConversation={() => startNewSession(workspace, { clearSaved: true })}
      onChangeModel={(modelId) => {
        setCurrentModelId(modelId);
        if (sessionId) acpRef.current?.request("session/set_model", { sessionId, modelId }).catch(() => {});
        const label = models.find((m) => (m.modelId || m.id || m.name) === modelId)?.name || modelId;
        if (/orchestrator/i.test(modelId) || /orchestrator/i.test(label)) {
          bridgeApi.agySaveOrchestrator({ model: label }).then((cfg) => setOrchestrator(cfg)).catch(() => {});
        }
      }}
      onChangeOrchestrator={(next) => {
        const merged = { ...orchestrator, ...next };
        setOrchestrator(merged);
        const switchToOrch = !/orchestrator/i.test(currentModelId);
        const targetModelId = switchToOrch ? "gemini-pro-orchestrator-neon" : currentModelId;
        const targetModelLabel = models.find((m) => (m.modelId || m.id || m.name) === targetModelId)?.name || "Orchestrator (Neon)";
        if (switchToOrch) {
          setCurrentModelId(targetModelId);
          if (sessionId) acpRef.current?.request("session/set_model", { sessionId, modelId: targetModelId }).catch(() => {});
        }
        bridgeApi
          .agySaveOrchestrator({ ...next, model: targetModelLabel })
          .then((cfg) => setOrchestrator(cfg))
          .catch(() => {});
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
      onReplyAllPermissions={() => {
        acpRef.current?.request("permission/reply_all", {}).catch(() => {});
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
      onRestoreCheckpoint={handleRestoreCheckpoint}
      isMaximized={managerMode ? !managerRailOpen && !managerAuxOpen : agentMaximized}
      onToggleMaximize={() => {
        if (managerMode) {
          if (managerRailOpen || managerAuxOpen) {
            setManagerRailOpen(false);
            setManagerAuxOpen(false);
          } else {
            setManagerRailOpen(true);
            setManagerAuxOpen(true);
          }
        } else {
          setAgentMaximized((v) => !v);
        }
      }}
      externalQuote={externalQuote}
      voiceTriggerNonce={voiceTriggerNonce}
    />
  );

  const ctxPct = usage.size > 0 ? Math.min(100, Math.round((usage.used / usage.size) * 100)) : 0;
  const ctxColor = ctxPct > 85 ? "var(--red)" : ctxPct > 60 ? "var(--amber)" : "var(--accent)";
  const isClaude = /claude/i.test(currentModelId);
  const familyPattern = isClaude ? /claude/i : /gemini/i;
  const primaryQuota =
    quotaRows.find((r) => familyPattern.test(r.modelGroup) && /five hour/i.test(r.window)) ||
    quotaRows.find((r) => familyPattern.test(r.modelGroup)) ||
    quotaRows[0] ||
    null;
  const quotaPct = primaryQuota ? Math.max(0, Math.min(100, parseInt(primaryQuota.remaining, 10) || 0)) : null;
  const quotaColor = quotaPct === null ? "var(--text-muted)" : quotaPct < 20 ? "var(--red)" : quotaPct < 50 ? "var(--amber)" : "var(--green)";
  const quotaTooltip =
    quotaRows.length > 0
      ? quotaRows.map((r) => `${r.modelGroup} — ${r.window}: ${r.remaining}`).join("\n")
      : "Quota loading...";

  const gitCount = (gitStatus?.staged.length || 0) + (gitStatus?.unstaged.length || 0) + (gitStatus?.untracked.length || 0);

  return (
    <div className="app-shell">
      <TitleBar
        workspace={workspace}
        connState={connState}
        managerMode={managerMode}
        leftOpen={managerMode ? managerRailOpen : leftOpen}
        rightOpen={managerMode ? managerAuxOpen : rightOpen}
        termOpen={termOpen}
        onToggleManager={() => {
          setAgentMaximized(false);
          setManagerMode((v) => !v);
        }}
        onToggleLeft={() => {
          if (managerMode) setManagerRailOpen((v) => !v);
          else setLeftOpen((v) => !v);
        }}
        onToggleRight={() => {
          if (managerMode) setManagerAuxOpen((v) => !v);
          else {
            setAgentMaximized(false);
            setRightOpen((v) => !v);
          }
        }}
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
          pinnedIds={pinnedIds}
          onTogglePin={(id) => {
            setPinnedIds((prev) => {
              const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
              localStorage.setItem("agy_ide_pinned_convs", JSON.stringify(next));
              return next;
            });
          }}
          onRefreshConversations={refreshConversations}
          onNewConversation={() => startNewSession(workspace, { clearSaved: true })}
          onOpenConversation={openConversation}
          onForkConversation={forkConversation}
          onOpenChangedDiff={openChangedDiff}
          onAcceptChange={(p) => bridgeApi.changesAccept(p).then((r) => setChangedFiles(r.files))}
          onRevertChange={(p) => bridgeApi.changesRevert(p).then((r) => setChangedFiles(r.files))}
          onPickWorkspace={handlePickWorkspace}
          railOpen={managerRailOpen}
          auxOpen={managerAuxOpen}
          onToggleRail={() => setManagerRailOpen((v) => !v)}
          onToggleAux={() => setManagerAuxOpen((v) => !v)}
        >
          {agentNode}
        </AgentManagerView>
      ) : (
        <div className="workbench">
          {!agentMaximized && (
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
          )}

          {!agentMaximized && (leftOpen || rightOpen) && (
            <div
              className="drawer-backdrop"
              onClick={() => {
                setLeftOpen(false);
                setRightOpen(false);
              }}
            />
          )}

          {!agentMaximized && leftOpen && (
            <aside className="left-sidebar">
              {leftView === "explorer" && (
                <ExplorerPanel
                  workspace={workspace}
                  extraFolders={extraFolders}
                  activeFile={tabs.find((t) => t.id === activeTabId)?.path || null}
                  onOpenFile={openFile}
                  onOpenWorkspace={handlePickWorkspace}
                  onAddFolder={() => {
                    setFolderPickerMode("add");
                  }}
                  onRemoveFolder={(p) => {
                    setExtraFolders((prev) => {
                      const next = prev.filter((x) => x !== p);
                      localStorage.setItem("agy_ide_extra_folders", JSON.stringify(next));
                      return next;
                    });
                  }}
                  refreshTick={explorerTick}
                  connected={connected}
                />
              )}
              {leftView === "search" && (
                <SearchPanel
                  workspace={workspace}
                  connected={connected}
                  onJumpToMatch={openFileAndJump}
                  onFilesReplaced={async (paths) => {
                    for (const p of paths) {
                      const open = tabs.find((t) => !t.isDiff && t.path === p);
                      if (open) {
                        const r = await bridgeApi.readFile(p);
                        setTabs((prev) =>
                          prev.map((t) => (t.id === open.id ? { ...t, content: r.content, savedContent: r.content, dirty: false } : t))
                        );
                      }
                    }
                  }}
                />
              )}
              {leftView === "git" && (
                <GitPanel
                  workspace={workspace}
                  connected={connected}
                  onStatusChange={setGitStatus}
                  onOpenDiff={openGitDiff}
                  onOpenBranchDiff={openBranchDiff}
                  onSwitchWorkspace={(p) => {
                    setWorkspace(p);
                    saveWorkspace(p);
                    setSessionId(null);
                    setExplorerTick((t) => t + 1);
                  }}
                />
              )}
              {leftView === "plugins" && <PluginsMcpPanel workspace={workspace} connected={connected} onOpenFile={openFile} />}
              {leftView === "automations" && (
                <AutomationsPanel workspace={workspace} connected={connected} defaultModel={currentModelId || "gemini-4-hydrogen-medium"} />
              )}
              {leftView === "conversations" && (
                <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                  <div className="panel-header">
                    <span>Conversations</span>
                    <div style={{ display: "flex", gap: 2 }}>
                      <button
                        className="icon-btn"
                        style={{ width: 22, height: 22 }}
                        title="Refresh conversations"
                        onClick={() => refreshConversations()}
                      >
                        <RefreshCw size={12} />
                      </button>
                      <button
                        className="icon-btn"
                        style={{ width: 22, height: 22 }}
                        title="New conversation (Ctrl+N)"
                        onClick={() => {
                          startNewSession(workspace, { clearSaved: true });
                          setRightOpen(true);
                        }}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                  <div style={{ padding: "6px 8px", borderBottom: "1px solid var(--border)" }}>
                    <input
                      className="input"
                      style={{ padding: "4px 7px", fontSize: 11.5 }}
                      placeholder="Filter saved threads..."
                      value={convFilter}
                      onChange={(e) => setConvFilter(e.target.value)}
                    />
                  </div>
                  <div className="panel-scroll" style={{ padding: 6 }}>
                    {conversations.length === 0 ? (
                      <div className="empty-state">No saved conversations.</div>
                    ) : (
                      conversations
                        .filter((c) => {
                          const q = convFilter.toLowerCase();
                          return !q || c.title.toLowerCase().includes(q) || c.id.toLowerCase().includes(q);
                        })
                        .map((c) => (
                          <div
                            key={c.id}
                            className={`tree-row ${sessionId === c.id ? "active" : ""}`}
                            title={`${c.title}\n${c.modified} · ${c.size}`}
                            onClick={() => openConversation(c.id)}
                          >
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ overflow: "hidden", textOverflow: "ellipsis", fontSize: 11.5, color: "var(--text)" }}>
                                {c.title}
                              </div>
                              <div style={{ fontSize: 10, color: "var(--text-muted)" }}>
                                {c.modified} {c.size ? `· ${c.size}` : ""}
                              </div>
                            </div>
                          </div>
                        ))
                    )}
                  </div>
                </div>
              )}
            </aside>
          )}

          {!agentMaximized && (
          <div className="center-col">
            <CodeEditorPane
              tabs={tabs}
              activeTabId={activeTabId}
              workspace={workspace}
              fontSize={fontSize}
              wordWrap={wordWrap}
              theme={activeTheme}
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
              onReloadFromDisk={(id) =>
                setTabs((prev) =>
                  prev.map((t) =>
                    t.id === id && t.diskContent !== undefined
                      ? { ...t, content: t.diskContent, savedContent: t.diskContent, dirty: false, diskChanged: false, diskContent: undefined }
                      : t
                  )
                )
              }
              onViewDiskDiff={(tab) => {
                const diffId = `diff:disk:${tab.path}`;
                setTabs((prev) => [
                  ...prev.filter((t) => t.id !== diffId),
                  {
                    id: diffId,
                    path: tab.path,
                    name: `${tab.name} (disk)`,
                    content: "",
                    savedContent: "",
                    dirty: false,
                    isDiff: true,
                    diffSource: "agent",
                    diffOriginal: tab.content,
                    diffModified: tab.diskContent || "",
                  },
                ]);
                setActiveTabId(diffId);
              }}
              onDismissDiskChange={(id) =>
                setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, diskChanged: false } : t)))
              }
              onDiffComment={(filePath, lineNum, lineText, comment) => {
                setRightOpen(true);
                setExternalQuote({
                  text: `Re: ${basename(filePath)}:${lineNum}\n> ${lineText}\n${comment}`,
                  nonce: Date.now(),
                });
              }}
              jumpTarget={jumpTarget}
            />

            {termOpen && (
              <TerminalPanel
                workspace={workspace}
                connected={connected}
                theme={activeTheme}
                onClose={() => setTermOpen(false)}
                onRegisterSender={(fn) => {
                  termSenderRef.current = fn;
                }}
                onJumpToProblem={openFileAndJump}
                onFixWithAgent={(prompt) => {
                  setRightOpen(true);
                  handleSendPrompt(prompt);
                }}
                onProblemsCountChange={setProblemsCount}
              />
            )}
          </div>
          )}

          {rightOpen && (
            <aside className={`right-agent-panel ${agentMaximized ? "maximized" : ""}`}>
              {agentNode}
            </aside>
          )}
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
          <span>{connState === "connected" ? "Connected" : "Offline"}</span>
          {problemsCount > 0 && (
            <button style={{ color: "var(--amber)", fontSize: 11 }} onClick={() => setTermOpen(true)}>
              ⚠ {problemsCount}
            </button>
          )}
        </div>
        <div className="statusbar-group">
          <button
            className="status-usage"
            title={`Context Window: ${ctxPct}%\n${quotaTooltip}`}
            onClick={() => {
              setSettingsTab("usage");
              setSettingsOpen(true);
            }}
          >
            <span>Context {ctxPct}%</span>
            <span className="usage-bar-track">
              <span className="usage-bar-fill" style={{ width: `${Math.max(ctxPct, 2)}%`, background: ctxColor }} />
            </span>
            <span>Quota {quotaPct !== null ? `${quotaPct}%` : "..."}</span>
            <span className="usage-bar-track">
              <span className="usage-bar-fill" style={{ width: `${quotaPct !== null ? quotaPct : 0}%`, background: quotaColor }} />
            </span>
          </button>
          <span>{models.find((m) => (m.modelId || m.id) === currentModelId)?.name || currentModelId || "No Model"}</span>
          <span>{changedFiles.length > 0 ? `${changedFiles.length} Agent Edits` : "UTF-8"}</span>
        </div>
      </footer>

      <FolderPickerModal
        open={folderPickerMode !== null}
        title={folderPickerMode === "add" ? "Add Folder to Workspace" : "Select Workspace Folder"}
        initialPath={workspace}
        connected={connected}
        onSelect={(selectedPath) => {
          if (folderPickerMode === "add") {
            setExtraFolders((prev) => {
              const next = prev.includes(selectedPath) ? prev : [...prev, selectedPath];
              localStorage.setItem("agy_ide_extra_folders", JSON.stringify(next));
              return next;
            });
          } else {
            setWorkspace(selectedPath);
            saveWorkspace(selectedPath);
            setSessionId(null);
            setExplorerTick((t) => t + 1);
          }
        }}
        onClose={() => setFolderPickerMode(null)}
      />

      <GoToLineModal
        open={goToLineOpen}
        onClose={() => setGoToLineOpen(false)}
        onGo={(line) => {
          const active = tabs.find((t) => t.id === activeTabId && !t.isDiff);
          if (active) setJumpTarget({ path: active.path, line, col: 1, nonce: Date.now() });
        }}
      />

      <SymbolOutlineModal
        open={outlineOpen}
        filePath={tabs.find((t) => t.id === activeTabId)?.path || ""}
        content={tabs.find((t) => t.id === activeTabId)?.content || ""}
        onClose={() => setOutlineOpen(false)}
        onGo={(line) => {
          const active = tabs.find((t) => t.id === activeTabId && !t.isDiff);
          if (active) setJumpTarget({ path: active.path, line, col: 1, nonce: Date.now() });
        }}
      />

      <CommandPalette
        open={paletteOpen}
        mode={paletteMode}
        workspace={workspace}
        connected={connected}
        onChangeMode={setPaletteMode}
        onClose={() => setPaletteOpen(false)}
        onOpenFile={openFile}
        onOpenConversation={openConversation}
        onRunCommand={dispatchShortcut}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        connState={connState}
        themeId={themeId}
        layoutMode={layoutMode}
        fontSize={fontSize}
        wordWrap={wordWrap}
        showTouchBar={showTouchBar}
        yoloMode={yoloMode}
        rememberYolo={rememberYolo}
        notifyPrefs={notifyPrefs}
        onToggleYolo={(enabled) => handleToggleYolo(enabled)}
        onChangeRememberYolo={(v) => {
          setRememberYolo(v);
          saveRememberYolo(v);
          if (!v) saveYoloEnabled(false);
        }}
        onChangeNotifyPrefs={(next) => {
          setNotifyPrefs(next);
          saveNotificationPrefs(next);
          acpRef.current?.request("client/notify_prefs", { prefs: next }).catch(() => {});
        }}
        onChangeTheme={setThemeId}
        onChangeLayoutMode={(mode) => {
          setLayoutMode(mode);
          localStorage.setItem("agy_ide_layout", mode);
          if (mode === "knowledge") setManagerMode(true);
          else setManagerMode(false);
        }}
        onChangeFontSize={setFontSize}
        onChangeWordWrap={setWordWrap}
        onChangeShowTouchBar={setShowTouchBar}
        onReconnect={triggerTermuxStart}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
};
