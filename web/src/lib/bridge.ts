import type {
  AgentMessageItem,
  AgyModel,
  AgyMode,
  AutomationItem,
  BridgeConnState,
  ChangedFile,
  CheckpointInfo,
  ConversationSearchHit,
  ConversationSummary,
  CustomizationsData,
  DiagnosticItem,
  FsEntry,
  GitStatus,
  NotificationPrefs,
  OrchestratorConfig,
  PermissionRequest,
  SearchFileGroup,
  SecuritySettings,
  SlashCommand,
  WorktreeItem,
} from "../types";

export interface AndroidBridgeInterface {
  isAndroidApp(): boolean;
  getBridgePort(): number;
  getBridgeToken(): string;
  setBridgeConfig(port: number, token: string): void;
  startTermuxBridge(port: number, token: string): string;
  wakeTermuxAndStart(port: number, token: string): string;
  installTermuxBridge(port: number, token: string): string;
  openTermux(): void;
  hasTermuxPermission(): boolean;
  requestTermuxPermission(): void;
  startVoiceInput(): boolean;
  setSystemBarTheme?(hexColor: string, isLight: boolean): void;
  showNotification?(title: string, body: string): void;
  showTaskNotification?(channel: string, title: string, body: string, tag: string): void;
  showPermissionNotification?(requestId: string, title: string, body: string, allowOptionId: string, denyOptionId: string): void;
  cancelNotification?(tag: string): void;
  isAppForeground?(): boolean;
  hasNotificationPermission?(): boolean;
  requestNotificationPermission?(): void;
  consumeDeepLinkPrompt?(): string;
}

declare global {
  interface Window {
    AndroidBridge?: AndroidBridgeInterface;
    __agyDispatchShortcut?: (combo: string) => void;
    __agyOnTermuxResult?: (payload: string) => void;
    __agyOnVoiceResult?: (text: string) => void;
    __agyOnDeepLinkPrompt?: (prompt: string) => void;
    __agyOnVisibilityChange?: (foreground: boolean) => void;
    __agyOnNotificationPermission?: (granted: boolean) => void;
    __agyHandleBack?: () => boolean;
  }
}

const STORAGE_PORT = "agy_ide_bridge_port";
const STORAGE_TOKEN = "agy_ide_bridge_token";
const STORAGE_WS = "agy_ide_workspace";
const STORAGE_LAST_SESSION = "agy_ide_last_session";
const STORAGE_WS_SESSIONS = "agy_ide_ws_sessions";
const STORAGE_NOTIFY_PREFS = "agy_ide_notify_prefs";
const STORAGE_REMEMBER_YOLO = "agy_ide_remember_yolo";
const STORAGE_YOLO_ENABLED = "agy_ide_yolo_enabled";

const DEFAULT_NOTIFY_PREFS: NotificationPrefs = {
  enabled: true,
  always: false,
  onComplete: true,
  onError: true,
  onPermission: true,
};

export function getNotificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_NOTIFY_PREFS);
    if (!raw) return { ...DEFAULT_NOTIFY_PREFS };
    return { ...DEFAULT_NOTIFY_PREFS, ...(JSON.parse(raw) as Partial<NotificationPrefs>) };
  } catch {
    return { ...DEFAULT_NOTIFY_PREFS };
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs) {
  localStorage.setItem(STORAGE_NOTIFY_PREFS, JSON.stringify(prefs));
}

export function getRememberYolo(): boolean {
  return localStorage.getItem(STORAGE_REMEMBER_YOLO) === "1";
}

export function saveRememberYolo(remember: boolean) {
  localStorage.setItem(STORAGE_REMEMBER_YOLO, remember ? "1" : "0");
}

export function getSavedYoloEnabled(): boolean {
  return localStorage.getItem(STORAGE_YOLO_ENABLED) === "1";
}

export function saveYoloEnabled(enabled: boolean) {
  localStorage.setItem(STORAGE_YOLO_ENABLED, enabled ? "1" : "0");
}

export function getBridgeConfig(): { port: number; token: string } {
  const android = window.AndroidBridge;
  if (android?.isAndroidApp()) {
    return {
      port: android.getBridgePort() || 4490,
      token: android.getBridgeToken() || "",
    };
  }
  const urlPort = new URLSearchParams(window.location.search).get("port");
  const urlToken = new URLSearchParams(window.location.search).get("token");
  const savedPort = Number(urlPort || localStorage.getItem(STORAGE_PORT) || 4490);
  const savedToken = urlToken ?? localStorage.getItem(STORAGE_TOKEN) ?? "";
  return { port: Number.isFinite(savedPort) && savedPort > 0 ? savedPort : 4490, token: savedToken };
}

export function saveBridgeConfig(port: number, token: string) {
  localStorage.setItem(STORAGE_PORT, String(port));
  localStorage.setItem(STORAGE_TOKEN, token);
  window.AndroidBridge?.setBridgeConfig(port, token);
}

export function getSavedWorkspace(): string {
  return localStorage.getItem(STORAGE_WS) || "/storage/emulated/0";
}

export function saveWorkspace(path: string) {
  localStorage.setItem(STORAGE_WS, path);
}

export function getSavedSession(workspace: string): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_WS_SESSIONS);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (map && typeof map === "object") {
      if (map[workspace]) return map[workspace];
      if (Object.keys(map).length === 0) {
        return localStorage.getItem(STORAGE_LAST_SESSION) || null;
      }
      return null;
    }
  } catch {}
  return localStorage.getItem(STORAGE_LAST_SESSION) || null;
}

export function saveActiveSession(workspace: string, sessionId: string | null) {
  try {
    const raw = localStorage.getItem(STORAGE_WS_SESSIONS);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (sessionId) {
      map[workspace] = sessionId;
      localStorage.setItem(STORAGE_LAST_SESSION, sessionId);
    } else {
      delete map[workspace];
      localStorage.removeItem(STORAGE_LAST_SESSION);
    }
    localStorage.setItem(STORAGE_WS_SESSIONS, JSON.stringify(map));
  } catch {
    if (sessionId) localStorage.setItem(STORAGE_LAST_SESSION, sessionId);
    else localStorage.removeItem(STORAGE_LAST_SESSION);
  }
}

function baseUrl() {
  const { port } = getBridgeConfig();
  return `http://127.0.0.1:${port}`;
}

export function wsBaseUrl() {
  const { port, token } = getBridgeConfig();
  const q = token ? `?token=${encodeURIComponent(token)}` : "";
  return { url: `ws://127.0.0.1:${port}`, token, query: q };
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { token } = getBridgeConfig();
  const headers = new Headers(init.headers || {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(`${baseUrl()}${path}`, { ...init, headers });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const errMsg = (data as { error?: string })?.error || `HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const bridgeApi = {
  health: () =>
    fetch(`${baseUrl()}/api/health`).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<{ ok: boolean; version: string; port: number; defaultWorkspace: string; pid: number }>;
    }),

  fsRoots: () =>
    apiFetch<{ roots: { name: string; path: string }[]; defaultWorkspace: string }>("/api/fs/roots"),

  tree: (dir: string, depth = 1, dirsOnly = false) =>
    apiFetch<{ root: string; items: FsEntry[] }>(
      `/api/fs/tree?path=${encodeURIComponent(dir)}&depth=${depth}${dirsOnly ? "&dirsOnly=1" : ""}`
    ),

  readFile: (filePath: string) =>
    apiFetch<{ path: string; content: string; size: number; mtime: number }>(
      `/api/fs/file?path=${encodeURIComponent(filePath)}`
    ),

  writeFile: (filePath: string, content: string) =>
    apiFetch<{ ok: boolean; path: string }>("/api/fs/file", {
      method: "PUT",
      body: JSON.stringify({ path: filePath, content }),
    }),

  mkdir: (dirPath: string) =>
    apiFetch<{ ok: boolean; path: string }>("/api/fs/mkdir", {
      method: "POST",
      body: JSON.stringify({ path: dirPath }),
    }),

  rename: (oldPath: string, newPath: string) =>
    apiFetch<{ ok: boolean; path: string }>("/api/fs/rename", {
      method: "POST",
      body: JSON.stringify({ oldPath, newPath }),
    }),

  deleteEntry: (target: string) =>
    apiFetch<{ ok: boolean }>(`/api/fs/entry?path=${encodeURIComponent(target)}`, {
      method: "DELETE",
    }),

  searchFiles: (root: string, q = "") =>
    apiFetch<{ files: { name: string; path: string; relPath: string }[] }>(
      `/api/fs/search-files?root=${encodeURIComponent(root)}&q=${encodeURIComponent(q)}`
    ),

  shellExec: (cwd: string, command: string) =>
    apiFetch<{ exitCode: number; stdout: string; stderr: string }>("/api/shell/exec", {
      method: "POST",
      body: JSON.stringify({ cwd, command }),
    }),

  gitStatus: (cwd: string) => apiFetch<GitStatus>(`/api/git/status?cwd=${encodeURIComponent(cwd)}`),
  gitBranches: (cwd: string) =>
    apiFetch<{ current: string | null; branches: string[] }>(`/api/git/branches?cwd=${encodeURIComponent(cwd)}`),
  gitDiff: (cwd: string, filePath: string, staged = false) =>
    apiFetch<{ path: string; absPath: string; patch: string; original: string; modified: string }>(
      `/api/git/diff?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(filePath)}&staged=${staged}`
    ),
  gitStage: (cwd: string, paths: string[]) =>
    apiFetch<GitStatus>("/api/git/stage", { method: "POST", body: JSON.stringify({ cwd, paths }) }),
  gitUnstage: (cwd: string, paths: string[]) =>
    apiFetch<GitStatus>("/api/git/unstage", { method: "POST", body: JSON.stringify({ cwd, paths }) }),
  gitDiscard: (cwd: string, filePath: string) =>
    apiFetch<GitStatus>("/api/git/discard", { method: "POST", body: JSON.stringify({ cwd, path: filePath }) }),
  gitCommit: (cwd: string, message: string) =>
    apiFetch<{ output: string; status: GitStatus }>("/api/git/commit", {
      method: "POST",
      body: JSON.stringify({ cwd, message }),
    }),
  gitCheckout: (cwd: string, branch: string, create = false) =>
    apiFetch<{ output: string; status: GitStatus }>("/api/git/checkout", {
      method: "POST",
      body: JSON.stringify({ cwd, branch, create }),
    }),
  gitSync: (cwd: string, action: "pull" | "push") =>
    apiFetch<{ output: string; status: GitStatus }>("/api/git/sync", {
      method: "POST",
      body: JSON.stringify({ cwd, action }),
    }),
  gitAmend: (cwd: string, message = "") =>
    apiFetch<{ output: string; status: GitStatus }>("/api/git/amend", {
      method: "POST",
      body: JSON.stringify({ cwd, message }),
    }),
  gitGenerateCommit: (cwd: string) =>
    apiFetch<{ message: string }>("/api/git/generate-commit", {
      method: "POST",
      body: JSON.stringify({ cwd }),
    }),
  gitBranchDiff: (cwd: string, base = "") =>
    apiFetch<{ baseBranch: string; files: { status: string; path: string; absPath: string }[] }>(
      `/api/git/branch-diff?cwd=${encodeURIComponent(cwd)}&base=${encodeURIComponent(base)}`
    ),
  gitBranchFileDiff: (cwd: string, base: string, filePath: string) =>
    apiFetch<{ baseBranch: string; path: string; absPath: string; original: string; modified: string }>(
      `/api/git/branch-file-diff?cwd=${encodeURIComponent(cwd)}&base=${encodeURIComponent(base)}&path=${encodeURIComponent(filePath)}`
    ),
  gitWorktrees: (cwd: string) =>
    apiFetch<{ isRepo: boolean; root: string | null; worktrees: WorktreeItem[] }>(
      `/api/git/worktrees?cwd=${encodeURIComponent(cwd)}`
    ),
  gitWorktreeAdd: (cwd: string, branch: string, baseBranch = "") =>
    apiFetch<{ path: string; branch: string; output: string }>("/api/git/worktrees/add", {
      method: "POST",
      body: JSON.stringify({ cwd, branch, baseBranch }),
    }),
  gitWorktreeRemove: (cwd: string, worktreePath: string, force = false) =>
    apiFetch<{ output: string }>("/api/git/worktrees/remove", {
      method: "POST",
      body: JSON.stringify({ cwd, path: worktreePath, force }),
    }),

  agyModels: (refresh = false) =>
    apiFetch<{ models: AgyModel[] }>(`/api/agy/models${refresh ? "?refresh=1" : ""}`),
  agyConversations: (limit = 200) =>
    apiFetch<{ raw: string; items: ConversationSummary[]; total?: number }>(`/api/agy/conversations?limit=${limit}`),
  agyTranscript: (conversationId: string, max = 150) =>
    apiFetch<{ id: string; messages: AgentMessageItem[]; totalLines: number; truncated: boolean; missing?: boolean }>(
      `/api/agy/conversations/transcript?id=${encodeURIComponent(conversationId)}&max=${max}`
    ),
  searchWorkspace: (payload: {
    root: string;
    query: string;
    isRegex?: boolean;
    caseSensitive?: boolean;
    includeGlob?: string;
  }) =>
    apiFetch<{ files: SearchFileGroup[]; totalMatches: number; engine: string }>("/api/search", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  replaceWorkspace: (payload: {
    root: string;
    query: string;
    replacement: string;
    isRegex?: boolean;
    caseSensitive?: boolean;
    filePaths?: string[];
  }) =>
    apiFetch<{ replacedFiles: number; totalReplacements: number; updatedPaths: string[] }>("/api/search/replace", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  problemsCheck: (cwd: string, command?: string) =>
    apiFetch<{ command: string; exitCode: number; raw: string; diagnostics: DiagnosticItem[] }>("/api/problems/check", {
      method: "POST",
      body: JSON.stringify({ cwd, command }),
    }),
  checkpoints: () => apiFetch<{ checkpoints: CheckpointInfo[] }>("/api/checkpoints"),
  restoreCheckpoint: (checkpointId: string) =>
    apiFetch<{ restored: string[]; checkpoints: CheckpointInfo[] }>("/api/checkpoints/restore", {
      method: "POST",
      body: JSON.stringify({ checkpointId }),
    }),
  agyMcp: () => apiFetch<{ raw: string; servers: Record<string, unknown> }>("/api/agy/mcp"),
  agyMcpMutate: (action: string, args: string[]) =>
    apiFetch<{ output: string }>("/api/agy/mcp", { method: "POST", body: JSON.stringify({ action, args }) }),
  agyPlugins: () =>
    apiFetch<{ plugins: { name: string; enabled?: boolean; description?: string; version?: string }[]; raw: string }>(
      "/api/agy/plugins"
    ),
  agyPluginMutate: (action: string, target: string) =>
    apiFetch<{ output: string }>("/api/agy/plugins", { method: "POST", body: JSON.stringify({ action, target }) }),
  agyUsage: () =>
    apiFetch<{
      raw: string;
      rows: { modelGroup: string; window: string; remaining: string; resetsAt: string }[];
    }>("/api/agy/usage"),
  agySettings: () => apiFetch<{ path: string; raw: string; parsed: unknown }>("/api/agy/settings"),
  agySaveSettings: (raw: string) =>
    apiFetch<{ path: string; raw: string; parsed: unknown }>("/api/agy/settings", {
      method: "PUT",
      body: JSON.stringify({ raw }),
    }),
  agyOrchestrator: () => apiFetch<OrchestratorConfig>("/api/agy/orchestrator"),
  agySaveOrchestrator: (cfg: Partial<OrchestratorConfig>) =>
    apiFetch<OrchestratorConfig>("/api/agy/orchestrator", {
      method: "PUT",
      body: JSON.stringify(cfg),
    }),
  agySearchConversations: (q: string) =>
    apiFetch<{ hits: ConversationSearchHit[] }>(`/api/agy/conversations/search?q=${encodeURIComponent(q)}`),
  agySecurity: () => apiFetch<SecuritySettings>("/api/agy/security"),
  agySaveSecurity: (patch: Partial<SecuritySettings>) =>
    apiFetch<SecuritySettings>("/api/agy/security", {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  agyCustomizations: (workspace: string) =>
    apiFetch<CustomizationsData>(`/api/agy/customizations?workspace=${encodeURIComponent(workspace)}`),
  agyRemoteControl: (action?: "status" | "start" | "stop") =>
    action
      ? apiFetch<{ action: string; output: string; error?: boolean }>("/api/agy/remote-control", {
          method: "POST",
          body: JSON.stringify({ action }),
        })
      : apiFetch<{ action: string; output: string; error?: boolean }>("/api/agy/remote-control"),
  automationsList: () => apiFetch<{ items: AutomationItem[] }>("/api/automations"),
  automationsCreate: (payload: { name: string; prompt: string; cwd: string; model: string; intervalMinutes: number }) =>
    apiFetch<AutomationItem>("/api/automations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  automationsUpdate: (id: string, patch: Partial<AutomationItem>) =>
    apiFetch<AutomationItem>("/api/automations", {
      method: "PUT",
      body: JSON.stringify({ id, ...patch }),
    }),
  automationsDelete: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/automations?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  automationsRun: (id: string) =>
    apiFetch<AutomationItem>("/api/automations/run", {
      method: "POST",
      body: JSON.stringify({ id }),
    }),
  agyArtifacts: (conversationId: string) =>
    apiFetch<{ artifacts: { name: string; path: string; size: number; mtime: number }[] }>(
      `/api/agy/artifacts?conversationId=${encodeURIComponent(conversationId)}`
    ),
  agyReadArtifact: (conversationId: string, name: string) =>
    apiFetch<{ name: string; path: string; content: string }>(
      `/api/agy/artifacts?conversationId=${encodeURIComponent(conversationId)}&name=${encodeURIComponent(name)}`
    ),
  agyInlineEdit: (payload: {
    cwd: string;
    filePath: string;
    code: string;
    selection: string;
    instruction: string;
    model?: string;
  }) =>
    apiFetch<{ replacement: string; isSelection: boolean }>("/api/agy/inline-edit", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  changesAccept: (filePath?: string) =>
    apiFetch<{ files: ChangedFile[] }>("/api/changes/accept", {
      method: "POST",
      body: JSON.stringify({ path: filePath }),
    }),
  changesRevert: (filePath?: string) =>
    apiFetch<{ files: ChangedFile[] }>("/api/changes/revert", {
      method: "POST",
      body: JSON.stringify({ path: filePath }),
    }),
};

export interface AcpEventCallbacks {
  onStateChange: (state: BridgeConnState) => void;
  onEvent: (event: Record<string, unknown>) => void;
}

export class AcpSocketClient {
  private ws: WebSocket | null = null;
  private reqCounter = 1;
  private pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private reconnectTimer: number | null = null;
  private closedManually = false;
  private cb: AcpEventCallbacks;

  constructor(cb: AcpEventCallbacks) {
    this.cb = cb;
  }

  connect() {
    this.closedManually = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const { url, token } = wsBaseUrl();
    const qs = token ? `?token=${encodeURIComponent(token)}` : "";
    this.cb.onStateChange("connecting");
    try {
      const ws = new WebSocket(`${url}/ws/acp${qs}`);
      this.ws = ws;
      ws.onopen = () => {
        this.cb.onStateChange("connected");
      };
      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (msg.type === "rpc_reply" && typeof msg.reqId === "string") {
          const waiter = this.pending.get(msg.reqId);
          if (waiter) {
            this.pending.delete(msg.reqId);
            if (msg.ok) waiter.resolve(msg.result);
            else waiter.reject(new Error(String(msg.error || "RPC error")));
          }
          return;
        }
        this.cb.onEvent(msg);
      };
      ws.onclose = () => {
        this.ws = null;
        this.cb.onStateChange("disconnected");
        for (const [, w] of this.pending) w.reject(new Error("Disconnected"));
        this.pending.clear();
        if (!this.closedManually) {
          this.scheduleReconnect();
        }
      };
      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.cb.onStateChange("disconnected");
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedManually) this.connect();
    }, 2500);
  }

  disconnect() {
    this.closedManually = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }

  request<T = unknown>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("Bridge WebSocket not connected"));
    }
    const reqId = `r_${this.reqCounter++}`;
    return new Promise((resolve, reject) => {
      this.pending.set(reqId, { resolve: resolve as (v: unknown) => void, reject });
      this.ws!.send(JSON.stringify({ reqId, action, ...params }));
    });
  }
}

export type SessionStatePayload = {
  sessionId: string;
  cwd: string;
  models: AgyModel[];
  currentModelId: string;
  modes: AgyMode[];
  currentModeId: string;
  commands: SlashCommand[];
  usage: { used: number; size: number };
};

export type { PermissionRequest };
