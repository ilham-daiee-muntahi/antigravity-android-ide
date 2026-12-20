import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const AGY_BIN = "/data/data/com.termux/files/usr/bin/agy";

export class AcpBridge {
  constructor(broadcast, getDenyRules = async () => []) {
    this.broadcast = broadcast;
    this.getDenyRules = getDenyRules;
    this.yoloMode = false;
    this.yoloPrevMode = null;
    this.yoloAutoApprovedCount = 0;
    this.proc = null;
    this.stdoutBuf = "";
    this.nextId = 1;
    this.pending = new Map();
    this.initialized = false;
    this.initPromise = null;
    this.agentInfo = null;
    this.agentCapabilities = null;

    // Cached state per session
    this.sessions = new Map(); // sessionId -> { cwd, models, currentModelId, modes, currentModeId, commands, usage }
    this.changedFiles = new Map(); // filePath -> { sessionId, path, original, modified, existed, ts }
    this.pendingPermissions = new Map(); // requestId -> { resolve, reject, payload }
    this.terminals = new Map(); // terminalId -> { proc, output, exitCode, exited, waiters }
    this.checkpoints = []; // [{ id, sessionId, label, ts, files: Map<path, { original, existed }> }]
    this.activeCheckpointId = null;
  }

  async ensureStarted() {
    if (this.proc && !this.proc.killed && this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise((resolve, reject) => {
      const proc = spawn(AGY_BIN, ["acp", "--stdio"], {
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env },
      });
      this.proc = proc;
      this.stdoutBuf = "";
      this.initialized = false;

      proc.stdout.on("data", (chunk) => this._onStdout(chunk));
      proc.stderr.on("data", (chunk) => {
        const text = chunk.toString("utf8").trim();
        if (text) {
          this.broadcast({ type: "acp_stderr", text: text.slice(0, 1000) });
        }
      });

      proc.on("exit", (code, signal) => {
        this.proc = null;
        this.initialized = false;
        this.initPromise = null;
        for (const [, waiter] of this.pending) {
          waiter.reject(new Error(`ACP server exited (code=${code}, signal=${signal})`));
        }
        this.pending.clear();
        this.broadcast({ type: "acp_exit", code, signal });
      });

      proc.on("error", (err) => {
        this.proc = null;
        this.initialized = false;
        this.initPromise = null;
        reject(err);
      });

      this._sendRequest("initialize", {
        protocolVersion: 1,
        clientCapabilities: {
          fs: { readTextFile: true, writeTextFile: true },
          terminal: true,
        },
      })
        .then((result) => {
          this.initialized = true;
          this.agentInfo = result?.agentInfo || null;
          this.agentCapabilities = result?.agentCapabilities || null;
          this.broadcast({ type: "acp_ready", agentInfo: this.agentInfo, agentCapabilities: this.agentCapabilities });
          resolve(result);
        })
        .catch((err) => {
          this.initPromise = null;
          reject(err);
        });
    });

    return this.initPromise;
  }

  _sendRaw(obj) {
    if (!this.proc || this.proc.killed || !this.proc.stdin.writable) {
      throw new Error("ACP process not running");
    }
    this.proc.stdin.write(JSON.stringify(obj) + "\n");
  }

  _sendRequest(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this._sendRaw({ jsonrpc: "2.0", id, method, params });
      } catch (err) {
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  _sendResponse(id, result) {
    try {
      this._sendRaw({ jsonrpc: "2.0", id, result });
    } catch {}
  }

  _sendError(id, code, message) {
    try {
      this._sendRaw({ jsonrpc: "2.0", id, error: { code, message } });
    } catch {}
  }

  _onStdout(chunk) {
    this.stdoutBuf += chunk.toString("utf8");
    const lines = this.stdoutBuf.split("\n");
    this.stdoutBuf = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        continue;
      }
      this._handleMessage(msg);
    }
  }

  _handleMessage(msg) {
    // Response to our outbound request
    if (msg.id !== undefined && !msg.method) {
      const waiter = this.pending.get(msg.id);
      if (waiter) {
        this.pending.delete(msg.id);
        if (msg.error) {
          waiter.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        } else {
          waiter.resolve(msg.result);
        }
      }
      return;
    }

    // Inbound notification from agent
    if (msg.method === "session/update") {
      const params = msg.params || {};
      const sessionId = params.sessionId;
      const update = params.update || {};
      const kind = update.sessionUpdate || update.type || "";
      const sess = this.sessions.get(sessionId);
      if (sess) {
        if (kind === "available_commands_update" && Array.isArray(update.availableCommands)) {
          sess.commands = update.availableCommands;
        } else if (kind === "usage_update") {
          sess.usage = { used: update.used ?? 0, size: update.size ?? 0 };
        } else if (kind === "current_mode_update" && update.currentModeId) {
          sess.currentModeId = update.currentModeId;
        }
      }
      this.broadcast({ type: "session_update", sessionId, update });
      return;
    }

    // Inbound request from agent (client callbacks)
    if (msg.id !== undefined && msg.method) {
      this._handleAgentRequest(msg).catch((err) => {
        this._sendError(msg.id, -32000, err.message || "Client handler error");
      });
    }
  }

  async _handleAgentRequest(msg) {
    const { id, method, params = {} } = msg;

    if (method === "fs/read_text_file") {
      const filePath = params.path;
      const content = await fs.readFile(filePath, "utf8");
      if (typeof params.line === "number" || typeof params.limit === "number") {
        const lines = content.split("\n");
        const start = Math.max(0, (params.line || 1) - 1);
        const end = params.limit ? start + params.limit : lines.length;
        this._sendResponse(id, { content: lines.slice(start, end).join("\n") });
      } else {
        this._sendResponse(id, { content });
      }
      return;
    }

    if (method === "fs/write_text_file") {
      const filePath = params.path;
      const content = String(params.content ?? "");
      let existed = true;
      let original = "";
      try {
        original = await fs.readFile(filePath, "utf8");
      } catch {
        existed = false;
      }
      if (this.activeCheckpointId) {
        const cp = this.checkpoints.find((c) => c.id === this.activeCheckpointId);
        if (cp && !cp.files.has(filePath)) {
          cp.files.set(filePath, { original, existed });
        }
      }
      const prev = this.changedFiles.get(filePath);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, content, "utf8");
      const entry = {
        sessionId: params.sessionId || "",
        path: filePath,
        original: prev ? prev.original : original,
        modified: content,
        existed: prev ? prev.existed : existed,
        ts: Date.now(),
      };
      this.changedFiles.set(filePath, entry);
      this.broadcast({ type: "changed_files_update", files: this.listChangedFiles() });
      this.broadcast({ type: "file_changed_on_disk", path: filePath, content });
      this.broadcast({ type: "checkpoints_update", checkpoints: this.listCheckpoints() });
      this._sendResponse(id, {});
      return;
    }

    if (method === "session/request_permission") {
      const reqId = String(id);
      const options = Array.isArray(params.options) ? params.options : [];
      const toolCall = params.toolCall || null;
      let deniedByRule = "";

      if (this.yoloMode) {
        const denyRules = await this.getDenyRules().catch(() => []);
        const match = this.matchDenyRule(toolCall, denyRules);
        if (!match.matched) {
          const optionId = this.pickAllowOption(options);
          this._sendResponse(id, { outcome: { outcome: "selected", optionId } });
          this.yoloAutoApprovedCount++;
          this.broadcast({
            type: "permission_auto_approved",
            requestId: reqId,
            sessionId: params.sessionId || "",
            toolTitle: toolCall?.title || "Tool Call",
            optionId,
            count: this.yoloAutoApprovedCount,
          });
          return;
        }
        deniedByRule = match.rule;
      }

      const payload = {
        requestId: reqId,
        sessionId: params.sessionId || "",
        toolCall,
        options,
        ...(deniedByRule ? { deniedByRule } : {}),
      };
      this.pendingPermissions.set(reqId, { jsonRpcId: id, payload });
      this.broadcast({ type: "permission_request", ...payload });
      return;
    }

    if (method === "terminal/create") {
      const termId = `term_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const command = params.command;
      const args = Array.isArray(params.args) ? params.args : [];
      const cwd = params.cwd || process.cwd();
      const envObj = { ...process.env };
      if (Array.isArray(params.env)) {
        for (const item of params.env) {
          if (item && item.name) envObj[item.name] = String(item.value ?? "");
        }
      }
      const shellCmd = args.length > 0 ? command : "/data/data/com.termux/files/usr/bin/bash";
      const shellArgs = args.length > 0 ? args : ["-lc", command];
      const proc = spawn(shellCmd, shellArgs, { cwd, env: envObj, stdio: ["ignore", "pipe", "pipe"] });
      const rec = { proc, output: "", exitCode: null, signal: null, exited: false, waiters: [] };
      const append = (buf) => {
        rec.output += buf.toString("utf8");
        if (rec.output.length > 2_000_000) {
          rec.output = rec.output.slice(-1_500_000);
        }
      };
      proc.stdout.on("data", append);
      proc.stderr.on("data", append);
      proc.on("exit", (code, sig) => {
        rec.exited = true;
        rec.exitCode = code ?? 0;
        rec.signal = sig || null;
        for (const fn of rec.waiters) fn(rec);
        rec.waiters = [];
      });
      proc.on("error", (err) => {
        append(Buffer.from(err.message + "\n"));
        rec.exited = true;
        rec.exitCode = 1;
        for (const fn of rec.waiters) fn(rec);
        rec.waiters = [];
      });
      this.terminals.set(termId, rec);
      this._sendResponse(id, { terminalId: termId });
      return;
    }

    if (method === "terminal/output") {
      const rec = this.terminals.get(params.terminalId);
      if (!rec) {
        this._sendError(id, -32004, "Terminal not found");
        return;
      }
      this._sendResponse(id, {
        output: rec.output,
        truncated: false,
        exitStatus: rec.exited ? { exitCode: rec.exitCode, signal: rec.signal } : undefined,
      });
      return;
    }

    if (method === "terminal/wait_for_exit") {
      const rec = this.terminals.get(params.terminalId);
      if (!rec) {
        this._sendError(id, -32004, "Terminal not found");
        return;
      }
      if (rec.exited) {
        this._sendResponse(id, { exitCode: rec.exitCode, signal: rec.signal });
      } else {
        rec.waiters.push((done) => {
          this._sendResponse(id, { exitCode: done.exitCode, signal: done.signal });
        });
      }
      return;
    }

    if (method === "terminal/kill") {
      const rec = this.terminals.get(params.terminalId);
      if (rec && !rec.exited) {
        try {
          rec.proc.kill("SIGTERM");
        } catch {}
      }
      this._sendResponse(id, {});
      return;
    }

    if (method === "terminal/release") {
      const rec = this.terminals.get(params.terminalId);
      if (rec && !rec.exited) {
        try {
          rec.proc.kill("SIGTERM");
        } catch {}
      }
      this.terminals.delete(params.terminalId);
      this._sendResponse(id, {});
      return;
    }

    this._sendError(id, -32601, `Method not implemented: ${method}`);
  }

  matchDenyRule(toolCall, denyRules) {
    if (!Array.isArray(denyRules) || denyRules.length === 0) {
      return { matched: false, rule: "" };
    }
    const rawInputText =
      typeof toolCall?.rawInput === "string"
        ? toolCall.rawInput
        : JSON.stringify(toolCall?.rawInput || "");
    const haystack = `${toolCall?.title || ""}\n${toolCall?.kind || ""}\n${rawInputText}`.toLowerCase();
    for (const rawRule of denyRules) {
      const rule = String(rawRule || "").trim();
      if (!rule) continue;
      const wrapped = rule.match(/^(?:command|tool|file|path)\(([\s\S]+)\)$/i);
      const pattern = (wrapped ? wrapped[1] : rule).trim().toLowerCase();
      if (pattern && haystack.includes(pattern)) {
        return { matched: true, rule };
      }
    }
    return { matched: false, rule: "" };
  }

  pickAllowOption(options = []) {
    const allow = options.find((o) => /allow|approve|once|always/i.test(o.optionId || o.name || ""));
    return allow ? allow.optionId : options[0]?.optionId || "allow_once";
  }

  pickDenyOption(options = []) {
    const deny = options.find((o) => /reject|deny|cancel/i.test(o.optionId || o.name || ""));
    return deny ? deny.optionId : "reject_once";
  }

  async setYoloMode(enabled, sessionId = "") {
    this.yoloMode = Boolean(enabled);
    if (this.yoloMode) {
      const denyRules = await this.getDenyRules().catch(() => []);
      for (const [reqId, item] of Array.from(this.pendingPermissions.entries())) {
        const match = this.matchDenyRule(item.payload?.toolCall, denyRules);
        if (!match.matched) {
          const chosen = this.pickAllowOption(item.payload?.options || []);
          if (this.resolvePermission(reqId, chosen)) {
            this.yoloAutoApprovedCount++;
          }
        }
      }
      if (sessionId) {
        const sess = this.sessions.get(sessionId);
        if (sess && sess.currentModeId && sess.currentModeId !== "accept-edits") {
          this.yoloPrevMode = sess.currentModeId;
        }
        await this.setMode(sessionId, "accept-edits").catch(() => {});
      }
    } else if (sessionId && this.yoloPrevMode) {
      const prev = this.yoloPrevMode;
      this.yoloPrevMode = null;
      await this.setMode(sessionId, prev).catch(() => {});
    }
    this.broadcast({
      type: "yolo_state",
      enabled: this.yoloMode,
      autoApprovedCount: this.yoloAutoApprovedCount,
    });
    return { enabled: this.yoloMode, autoApprovedCount: this.yoloAutoApprovedCount };
  }

  resolvePermission(requestId, optionId) {
    const item = this.pendingPermissions.get(String(requestId));
    if (!item) return false;
    this.pendingPermissions.delete(String(requestId));
    if (!optionId || optionId === "cancelled") {
      this._sendResponse(item.jsonRpcId, { outcome: { outcome: "cancelled" } });
    } else {
      this._sendResponse(item.jsonRpcId, { outcome: { outcome: "selected", optionId } });
    }
    this.broadcast({ type: "permission_resolved", requestId: String(requestId), optionId });
    return true;
  }

  resolveAllPermissions(preferredOptionId = "") {
    const entries = Array.from(this.pendingPermissions.entries());
    let resolved = 0;
    for (const [reqId, item] of entries) {
      const opts = item.payload?.options || [];
      let chosen = preferredOptionId;
      if (!chosen) {
        const allow = opts.find((o) => /allow|approve|once|always/i.test(o.optionId || o.name || ""));
        chosen = allow ? allow.optionId : opts[0]?.optionId || "allow_once";
      }
      if (this.resolvePermission(reqId, chosen)) resolved++;
    }
    return resolved;
  }

  beginCheckpoint(sessionId, checkpointId, label = "") {
    if (!checkpointId) return;
    this.activeCheckpointId = checkpointId;
    if (!this.checkpoints.some((c) => c.id === checkpointId)) {
      this.checkpoints.push({
        id: checkpointId,
        sessionId: sessionId || "",
        label: String(label || "").slice(0, 80),
        ts: Date.now(),
        files: new Map(),
      });
    }
  }

  listCheckpoints() {
    return this.checkpoints.map((c) => ({
      id: c.id,
      sessionId: c.sessionId,
      label: c.label,
      ts: c.ts,
      fileCount: c.files.size,
      files: Array.from(c.files.keys()),
    }));
  }

  async restoreCheckpoint(checkpointId) {
    const idx = this.checkpoints.findIndex((c) => c.id === checkpointId);
    if (idx === -1) return { restored: [], checkpoints: this.listCheckpoints() };

    const restoredSet = new Set();
    for (let i = this.checkpoints.length - 1; i >= idx; i--) {
      const cp = this.checkpoints[i];
      for (const [filePath, snap] of cp.files.entries()) {
        if (snap.existed) {
          await fs.mkdir(path.dirname(filePath), { recursive: true });
          await fs.writeFile(filePath, snap.original, "utf8");
          this.broadcast({ type: "file_changed_on_disk", path: filePath, content: snap.original });
        } else {
          await fs.rm(filePath, { force: true });
        }
        this.changedFiles.delete(filePath);
        restoredSet.add(filePath);
      }
    }
    this.checkpoints = this.checkpoints.slice(0, idx);
    this.activeCheckpointId = null;
    this.broadcast({ type: "changed_files_update", files: this.listChangedFiles() });
    this.broadcast({ type: "checkpoints_update", checkpoints: this.listCheckpoints() });
    return { restored: Array.from(restoredSet), checkpoints: this.listCheckpoints() };
  }

  async newSession(cwd) {
    await this.ensureStarted();
    const result = await this._sendRequest("session/new", {
      cwd: cwd || "/storage/emulated/0/Code/projects",
      mcpServers: [],
    });
    const sessionId = result.sessionId;
    const state = {
      sessionId,
      cwd: cwd || "/storage/emulated/0/Code/projects",
      models: result.models?.availableModels || [],
      currentModelId: result.models?.currentModelId || "",
      modes: result.modes?.availableModes || [],
      currentModeId: result.modes?.currentModeId || "default",
      commands: [],
      usage: { used: 0, size: 1048576 },
    };
    this.sessions.set(sessionId, state);
    return state;
  }

  async listSessions(cwd) {
    await this.ensureStarted();
    try {
      return await this._sendRequest("session/list", cwd ? { cwd } : {});
    } catch {
      return { sessions: Array.from(this.sessions.values()) };
    }
  }

  async resumeSession(sessionId, cwd, { replay = false } = {}) {
    await this.ensureStarted();
    const resolvedCwd = cwd || "/storage/emulated/0";
    const params = {
      sessionId,
      cwd: resolvedCwd,
      mcpServers: [],
    };
    let result;
    let resumedVia = replay ? "load" : "resume";
    if (!replay) {
      try {
        result = await this._sendRequest("session/resume", params);
      } catch {
        resumedVia = "load";
        result = await this._sendRequest("session/load", params);
      }
    } else {
      try {
        result = await this._sendRequest("session/load", params);
      } catch {
        resumedVia = "resume";
        result = await this._sendRequest("session/resume", params);
      }
    }
    const existing = this.sessions.get(sessionId);
    const state = {
      sessionId,
      cwd: resolvedCwd,
      models: result?.models?.availableModels || existing?.models || [],
      currentModelId: result?.models?.currentModelId || existing?.currentModelId || "",
      modes: result?.modes?.availableModes || existing?.modes || [],
      currentModeId: result?.modes?.currentModeId || existing?.currentModeId || "default",
      commands: existing?.commands || [],
      usage: existing?.usage || { used: 0, size: 1048576 },
    };
    this.sessions.set(sessionId, state);
    return { ...state, resumedVia };
  }

  async loadSession(sessionId, cwd, opts = { replay: true }) {
    return this.resumeSession(sessionId, cwd, opts);
  }

  async forkSession(sessionId, cwd) {
    await this.ensureStarted();
    const result = await this._sendRequest("session/fork", {
      sessionId,
      cwd: cwd || "/storage/emulated/0/Code/projects",
      mcpServers: [],
    });
    const newId = result.sessionId || sessionId;
    const state = {
      sessionId: newId,
      cwd: cwd || "/storage/emulated/0/Code/projects",
      models: result?.models?.availableModels || this.sessions.get(sessionId)?.models || [],
      currentModelId: result?.models?.currentModelId || this.sessions.get(sessionId)?.currentModelId || "",
      modes: result?.modes?.availableModes || this.sessions.get(sessionId)?.modes || [],
      currentModeId: result?.modes?.currentModeId || "default",
      commands: this.sessions.get(sessionId)?.commands || [],
      usage: { used: 0, size: 1048576 },
    };
    this.sessions.set(newId, state);
    return state;
  }

  async prompt(sessionId, promptItems, checkpointId = "", label = "", cwd = "") {
    await this.ensureStarted();
    if (!this.sessions.has(sessionId)) {
      await this.resumeSession(sessionId, cwd || "/storage/emulated/0", { replay: false });
    }
    if (checkpointId) {
      this.beginCheckpoint(sessionId, checkpointId, label);
    }
    try {
      return await this._sendRequest("session/prompt", {
        sessionId,
        prompt: promptItems,
      });
    } finally {
      if (this.activeCheckpointId === checkpointId) {
        this.activeCheckpointId = null;
      }
      this.broadcast({ type: "checkpoints_update", checkpoints: this.listCheckpoints() });
    }
  }

  async cancel(sessionId) {
    if (!this.proc || !this.initialized) return;
    this._sendRaw({
      jsonrpc: "2.0",
      method: "session/cancel",
      params: { sessionId },
    });
  }

  async setMode(sessionId, modeId) {
    await this.ensureStarted();
    if (!this.sessions.has(sessionId)) {
      await this.resumeSession(sessionId, "/storage/emulated/0", { replay: false }).catch(() => {});
    }
    const result = await this._sendRequest("session/set_mode", { sessionId, modeId });
    const sess = this.sessions.get(sessionId);
    if (sess) sess.currentModeId = modeId;
    return result;
  }

  async setModel(sessionId, modelId) {
    await this.ensureStarted();
    if (!this.sessions.has(sessionId)) {
      await this.resumeSession(sessionId, "/storage/emulated/0", { replay: false }).catch(() => {});
    }
    const result = await this._sendRequest("session/set_model", { sessionId, modelId });
    const sess = this.sessions.get(sessionId);
    if (sess) sess.currentModelId = modelId;
    return result;
  }

  listChangedFiles() {
    return Array.from(this.changedFiles.values());
  }

  acceptChange(filePath) {
    if (!filePath) {
      this.changedFiles.clear();
    } else {
      this.changedFiles.delete(filePath);
    }
    this.broadcast({ type: "changed_files_update", files: this.listChangedFiles() });
    return this.listChangedFiles();
  }

  async revertChange(filePath) {
    const targets = filePath ? [this.changedFiles.get(filePath)].filter(Boolean) : Array.from(this.changedFiles.values());
    for (const entry of targets) {
      if (entry.existed) {
        await fs.writeFile(entry.path, entry.original, "utf8");
      } else {
        await fs.rm(entry.path, { force: true });
      }
      this.changedFiles.delete(entry.path);
    }
    this.broadcast({ type: "changed_files_update", files: this.listChangedFiles() });
    return this.listChangedFiles();
  }

  getState() {
    return {
      running: Boolean(this.proc && !this.proc.killed),
      initialized: this.initialized,
      agentInfo: this.agentInfo,
      sessions: Array.from(this.sessions.values()),
      pendingPermissions: Array.from(this.pendingPermissions.values()).map((p) => p.payload),
      changedFiles: this.listChangedFiles(),
      checkpoints: this.listCheckpoints(),
      yoloMode: this.yoloMode,
      yoloAutoApprovedCount: this.yoloAutoApprovedCount,
    };
  }

  dispose() {
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.kill("SIGTERM");
      } catch {}
    }
    for (const [, rec] of this.terminals) {
      try {
        rec.proc.kill("SIGTERM");
      } catch {}
    }
    this.terminals.clear();
  }
}
