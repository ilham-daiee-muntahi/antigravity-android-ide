import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { AcpBridge } from "./acp.mjs";
import {
  generateCommitMessage,
  getOrchestratorConfig,
  getSecuritySettings,
  getUsage,
  listArtifacts,
  listConversations,
  listCustomizations,
  listMcpServers,
  listModels,
  listPlugins,
  mutateMcp,
  mutatePlugin,
  readArtifact,
  readConversationTranscript,
  readSettings,
  remoteControl,
  runInlineEdit,
  saveSecuritySettings,
  searchConversationsFullText,
  setOrchestratorConfig,
  writeSettings,
} from "./agy_cli.mjs";
import { createAutomationManager } from "./automations.mjs";
import { runProblemsCheck } from "./problems.mjs";
import { replaceInWorkspace, searchWorkspace } from "./search.mjs";
import {
  getGitBranches,
  getGitDiff,
  getGitStatus,
  gitAmend,
  gitBranchDiff,
  gitBranchFileDiff,
  gitCheckout,
  gitCommit,
  gitDiscard,
  gitPullPush,
  gitStage,
  gitUnstage,
  gitWorktreeAdd,
  gitWorktreeList,
  gitWorktreeRemove,
} from "./git.mjs";
import { upgradeToWebSocket } from "./ws.mjs";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PYTHON_BIN = "/data/data/com.termux/files/usr/bin/python3";
const PTY_HELPER = path.join(__dirname, "pty_helper.py");
const STATE_DIR = path.join(os.homedir(), ".local", "share", "antigravity-ide-bridge");
const PID_FILE = path.join(STATE_DIR, "bridge.pid");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".ico": "image/x-icon",
};

function parseArgs(argv) {
  const args = { port: 4490, token: "", staticDir: "" };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--port" && argv[i + 1]) args.port = Number(argv[++i]);
    else if (argv[i] === "--token" && argv[i + 1]) args.token = String(argv[++i]);
    else if (argv[i] === "--static-dir" && argv[i + 1]) args.staticDir = String(argv[++i]);
  }
  if (!args.token) {
    args.token = process.env.AGY_BRIDGE_TOKEN || "";
  }
  return args;
}

const config = parseArgs(process.argv);
const acpClients = new Set();
const TERMUX_NOTIFY_BIN = "/data/data/com.termux/files/usr/bin/termux-notification";
const TERMUX_NOTIFY_REMOVE_BIN = "/data/data/com.termux/files/usr/bin/termux-notification-remove";

let notifyPrefs = {
  enabled: true,
  always: false,
  onComplete: true,
  onError: true,
  onPermission: true,
};
const pendingNotifyFallbacks = new Map(); // notifId -> { timer, tag }
const termuxNotifIds = new Set();

function broadcastRaw(event) {
  const text = JSON.stringify(event);
  for (const ws of acpClients) {
    if (!ws.closed) ws.send(text);
  }
}

function shSingleQuote(s) {
  return "'" + String(s ?? "").replace(/'/g, "'\\''") + "'";
}

function emitNotification({ kind, title, body, requestId = "", allowOptionId = "", denyOptionId = "", tag = "" }) {
  const notifId = `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const effectiveTag = tag || notifId;
  broadcastRaw({ type: "notify_event", notifId, kind, title, body, requestId, allowOptionId, denyOptionId, tag: effectiveTag });

  const kindAllowed =
    kind === "permission_request"
      ? notifyPrefs.onPermission
      : kind === "task_error"
        ? notifyPrefs.onError
        : kind === "task_completed" || kind === "automation_finished"
          ? notifyPrefs.onComplete
          : true;

  let anyForeground = false;
  for (const ws of acpClients) {
    if (!ws.closed && ws.isForeground) {
      anyForeground = true;
      break;
    }
  }
  const shouldFallback = notifyPrefs.enabled && kindAllowed && (notifyPrefs.always || !anyForeground);
  if (!shouldFallback) return;

  const timer = setTimeout(() => {
    pendingNotifyFallbacks.delete(notifId);
    const args = [
      "--id",
      effectiveTag,
      "--title",
      String(title || "Antigravity IDE").slice(0, 120),
      "--content",
      String(body || "").slice(0, 400),
      "--action",
      "am start -n com.antigravity.ide/.MainActivity",
    ];
    if (kind === "permission_request" && requestId) {
      const authHeader = config.token ? ` -H ${shSingleQuote(`Authorization: Bearer ${config.token}`)}` : "";
      const url = `http://127.0.0.1:${config.port}/api/permissions/reply`;
      const allowBody = JSON.stringify({ requestId, optionId: allowOptionId || "allow_once" });
      const denyBody = JSON.stringify({ requestId, optionId: denyOptionId || "reject_once" });
      args.push(
        "--button1",
        "Allow",
        "--button1-action",
        `curl -s -X POST -H 'Content-Type: application/json'${authHeader} -d ${shSingleQuote(allowBody)} ${shSingleQuote(url)}`
      );
      args.push(
        "--button2",
        "Deny",
        "--button2-action",
        `curl -s -X POST -H 'Content-Type: application/json'${authHeader} -d ${shSingleQuote(denyBody)} ${shSingleQuote(url)}`
      );
    }
    termuxNotifIds.add(effectiveTag);
    execFile(TERMUX_NOTIFY_BIN, args, { timeout: 5000 }, () => {});
  }, 1800);
  pendingNotifyFallbacks.set(notifId, { timer, tag: effectiveTag });
}

function cancelNotificationFallback(tag) {
  for (const [nId, entry] of Array.from(pendingNotifyFallbacks.entries())) {
    if (entry.tag === tag) {
      clearTimeout(entry.timer);
      pendingNotifyFallbacks.delete(nId);
    }
  }
  if (termuxNotifIds.has(tag)) {
    termuxNotifIds.delete(tag);
    execFile(TERMUX_NOTIFY_REMOVE_BIN, [tag], { timeout: 3000 }, () => {});
  }
}

function broadcastAcp(event) {
  broadcastRaw(event);
  if (event.type === "permission_request") {
    const opts = Array.isArray(event.options) ? event.options : [];
    const allowOpt = acp.pickAllowOption(opts);
    const denyOpt = acp.pickDenyOption(opts);
    const ruleNote = event.deniedByRule ? ` (Deny rule: ${event.deniedByRule})` : "";
    emitNotification({
      kind: "permission_request",
      title: `Permission Required${ruleNote}`,
      body: event.toolCall?.title || "Agent requested tool execution.",
      requestId: event.requestId,
      allowOptionId: allowOpt,
      denyOptionId: denyOpt,
      tag: `perm_${event.requestId}`,
    });
  } else if (event.type === "permission_resolved") {
    cancelNotificationFallback(`perm_${event.requestId}`);
  } else if (event.type === "automation_finished") {
    const a = event.automation || {};
    emitNotification({
      kind: "automation_finished",
      title: `Automation: ${a.name || "Done"} (${a.lastStatus || "ok"})`,
      body: String(a.lastOutput || "Finished.").slice(0, 200),
      tag: `auto_${a.id || Date.now()}`,
    });
  }
}

const acp = new AcpBridge(broadcastAcp, async () => (await getSecuritySettings()).deny);
const automations = createAutomationManager(broadcastAcp);
automations.startTicker();

function setCors(req, res) {
  const origin = req.headers.origin || "";
  const allowed =
    !origin ||
    origin === "null" ||
    origin === "https://appassets.androidplatform.net" ||
    origin.startsWith("http://127.0.0.1:") ||
    origin.startsWith("http://localhost:") ||
    origin === "http://127.0.0.1" ||
    origin === "http://localhost";
  res.setHeader("Access-Control-Allow-Origin", allowed ? origin || "*" : "https://appassets.androidplatform.net");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
}

function isAuthorized(req, urlObj) {
  if (!config.token) return true;
  const auth = req.headers.authorization || "";
  if (auth === `Bearer ${config.token}`) return true;
  if (urlObj.searchParams.get("token") === config.token) return true;
  return false;
}

function sendJson(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  return JSON.parse(raw);
}

const IGNORE_DIRS = new Set([".git", "node_modules", ".gradle", "build", "dist", "__pycache__", ".cache"]);

async function getDeviceRoots() {
  const candidates = [
    { name: "Internal Storage", path: "/storage/emulated/0" },
    { name: "Termux Home", path: os.homedir() },
    { name: "Downloads", path: "/storage/emulated/0/Download" },
    { name: "Documents", path: "/storage/emulated/0/Documents" },
  ];
  const roots = [];
  for (const c of candidates) {
    try {
      const stat = await fsp.stat(c.path);
      if (stat.isDirectory()) {
        await fsp.access(c.path, fs.constants.R_OK);
        roots.push(c);
      }
    } catch {}
  }
  return roots;
}

async function listTree(dirPath, depth = 1, dirsOnly = false) {
  const resolved = path.resolve(dirPath || "/storage/emulated/0");
  const entries = await fsp.readdir(resolved, { withFileTypes: true });
  const items = [];
  for (const entry of entries) {
    const full = path.join(resolved, entry.name);
    const isDir = entry.isDirectory();
    if (dirsOnly && !isDir) continue;
    let size = 0;
    try {
      if (!isDir) size = (await fsp.stat(full)).size;
    } catch {}
    const item = {
      name: entry.name,
      path: full,
      isDir,
      size,
    };
    if (isDir && depth > 1 && !IGNORE_DIRS.has(entry.name)) {
      try {
        item.children = await listTree(full, depth - 1, dirsOnly);
      } catch {
        item.children = [];
      }
    }
    items.push(item);
  }
  items.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
  return items;
}

async function searchFiles(rootDir, query = "", maxResults = 200) {
  const results = [];
  const q = query.toLowerCase();
  const stack = [path.resolve(rootDir)];
  let visited = 0;
  while (stack.length > 0 && results.length < maxResults && visited < 4000) {
    const current = stack.pop();
    visited++;
    let entries;
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (results.length >= maxResults) break;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORE_DIRS.has(entry.name)) stack.push(full);
      } else {
        const rel = path.relative(rootDir, full);
        if (!q || rel.toLowerCase().includes(q) || entry.name.toLowerCase().includes(q)) {
          results.push({ name: entry.name, path: full, relPath: rel });
        }
      }
    }
  }
  results.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return results;
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method || "GET";

  if (pathname === "/api/health" && method === "GET") {
    const roots = await getDeviceRoots();
    const defaultWorkspace = roots[0]?.path || os.homedir();
    return sendJson(res, 200, {
      ok: true,
      version: "1.0.0",
      port: config.port,
      authRequired: Boolean(config.token),
      pid: process.pid,
      uptime: Math.floor(process.uptime()),
      defaultWorkspace,
      acp: {
        running: Boolean(acp.proc && !acp.proc.killed),
        initialized: acp.initialized,
        agentInfo: acp.agentInfo,
      },
    });
  }

  if (!isAuthorized(req, urlObj)) {
    return sendJson(res, 401, { error: "Unauthorized" });
  }

  // --- Filesystem API ---
  if (pathname === "/api/fs/roots" && method === "GET") {
    const roots = await getDeviceRoots();
    return sendJson(res, 200, { roots, defaultWorkspace: roots[0]?.path || os.homedir() });
  }

  if (pathname === "/api/fs/tree" && method === "GET") {
    const dir = urlObj.searchParams.get("path") || "/storage/emulated/0";
    const depth = Math.min(4, Math.max(1, Number(urlObj.searchParams.get("depth") || 1)));
    const dirsOnly = urlObj.searchParams.get("dirsOnly") === "1" || urlObj.searchParams.get("dirsOnly") === "true";
    const items = await listTree(dir, depth, dirsOnly);
    return sendJson(res, 200, { root: path.resolve(dir), items });
  }

  if (pathname === "/api/fs/file" && method === "GET") {
    const filePath = urlObj.searchParams.get("path");
    if (!filePath) return sendJson(res, 400, { error: "path required" });
    const content = await fsp.readFile(filePath, "utf8");
    const stat = await fsp.stat(filePath);
    return sendJson(res, 200, { path: path.resolve(filePath), content, size: stat.size, mtime: stat.mtimeMs });
  }

  if (pathname === "/api/fs/file" && method === "PUT") {
    const body = await readBody(req);
    if (!body.path) return sendJson(res, 400, { error: "path required" });
    await fsp.mkdir(path.dirname(body.path), { recursive: true });
    await fsp.writeFile(body.path, String(body.content ?? ""), "utf8");
    return sendJson(res, 200, { ok: true, path: path.resolve(body.path) });
  }

  if (pathname === "/api/fs/mkdir" && method === "POST") {
    const body = await readBody(req);
    if (!body.path) return sendJson(res, 400, { error: "path required" });
    await fsp.mkdir(body.path, { recursive: true });
    return sendJson(res, 200, { ok: true, path: path.resolve(body.path) });
  }

  if (pathname === "/api/fs/rename" && method === "POST") {
    const body = await readBody(req);
    if (!body.oldPath || !body.newPath) return sendJson(res, 400, { error: "oldPath and newPath required" });
    await fsp.rename(body.oldPath, body.newPath);
    return sendJson(res, 200, { ok: true, path: path.resolve(body.newPath) });
  }

  if (pathname === "/api/fs/entry" && method === "DELETE") {
    const target = urlObj.searchParams.get("path");
    if (!target) return sendJson(res, 400, { error: "path required" });
    await fsp.rm(target, { recursive: true, force: true });
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === "/api/fs/search-files" && method === "GET") {
    const root = urlObj.searchParams.get("root") || "/storage/emulated/0/Code/projects";
    const q = urlObj.searchParams.get("q") || "";
    const files = await searchFiles(root, q, 200);
    return sendJson(res, 200, { files });
  }

  // --- Shell exec (for !cmd shortcut) ---
  if (pathname === "/api/shell/exec" && method === "POST") {
    const body = await readBody(req);
    if (!body.command) return sendJson(res, 400, { error: "command required" });
    const cwd = body.cwd || "/storage/emulated/0/Code/projects";
    try {
      const { stdout, stderr } = await execFileAsync("/data/data/com.termux/files/usr/bin/bash", ["-lc", body.command], {
        cwd,
        timeout: 30000,
        maxBuffer: 2 * 1024 * 1024,
      });
      return sendJson(res, 200, { exitCode: 0, stdout, stderr });
    } catch (err) {
      return sendJson(res, 200, {
        exitCode: err.code ?? 1,
        stdout: err.stdout || "",
        stderr: err.stderr || err.message,
      });
    }
  }

  // --- Git API ---
  if (pathname === "/api/git/status" && method === "GET") {
    const cwd = urlObj.searchParams.get("cwd") || "/storage/emulated/0/Code/projects";
    return sendJson(res, 200, await getGitStatus(cwd));
  }

  if (pathname === "/api/git/diff" && method === "GET") {
    const cwd = urlObj.searchParams.get("cwd") || "/storage/emulated/0/Code/projects";
    const filePath = urlObj.searchParams.get("path") || "";
    const staged = urlObj.searchParams.get("staged") === "true";
    return sendJson(res, 200, await getGitDiff(cwd, filePath, staged));
  }

  if (pathname === "/api/git/branches" && method === "GET") {
    const cwd = urlObj.searchParams.get("cwd") || "/storage/emulated/0/Code/projects";
    return sendJson(res, 200, await getGitBranches(cwd));
  }

  if (pathname === "/api/git/stage" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await gitStage(body.cwd, body.paths || []));
  }

  if (pathname === "/api/git/unstage" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await gitUnstage(body.cwd, body.paths || []));
  }

  if (pathname === "/api/git/discard" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await gitDiscard(body.cwd, body.path));
  }

  if (pathname === "/api/git/commit" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await gitCommit(body.cwd, body.message));
  }

  if (pathname === "/api/git/checkout" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await gitCheckout(body.cwd, body.branch, Boolean(body.create)));
  }

  if (pathname === "/api/git/sync" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await gitPullPush(body.cwd, body.action));
  }

  if (pathname === "/api/git/amend" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await gitAmend(body.cwd, body.message || ""));
  }

  if (pathname === "/api/git/generate-commit" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await generateCommitMessage(body.cwd));
  }

  if (pathname === "/api/git/branch-diff" && method === "GET") {
    const cwd = urlObj.searchParams.get("cwd") || "/storage/emulated/0/Code/projects";
    const base = urlObj.searchParams.get("base") || "";
    return sendJson(res, 200, await gitBranchDiff(cwd, base));
  }

  if (pathname === "/api/git/branch-file-diff" && method === "GET") {
    const cwd = urlObj.searchParams.get("cwd") || "/storage/emulated/0/Code/projects";
    const base = urlObj.searchParams.get("base") || "";
    const filePath = urlObj.searchParams.get("path") || "";
    return sendJson(res, 200, await gitBranchFileDiff(cwd, base, filePath));
  }

  if (pathname === "/api/git/worktrees" && method === "GET") {
    const cwd = urlObj.searchParams.get("cwd") || "/storage/emulated/0/Code/projects";
    return sendJson(res, 200, await gitWorktreeList(cwd));
  }

  if (pathname === "/api/git/worktrees/add" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await gitWorktreeAdd(body.cwd, body.branch, body.baseBranch || ""));
  }

  if (pathname === "/api/git/worktrees/remove" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await gitWorktreeRemove(body.cwd, body.path, Boolean(body.force)));
  }

  // --- Agent Changed Files Review API ---
  if (pathname === "/api/changes" && method === "GET") {
    return sendJson(res, 200, { files: acp.listChangedFiles() });
  }

  if (pathname === "/api/changes/accept" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, { files: acp.acceptChange(body.path) });
  }

  if (pathname === "/api/changes/revert" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, { files: await acp.revertChange(body.path) });
  }

  // --- Antigravity CLI API ---
  if (pathname === "/api/agy/models" && method === "GET") {
    const force = urlObj.searchParams.get("refresh") === "1";
    return sendJson(res, 200, { models: await listModels(force) });
  }

  if (pathname === "/api/agy/conversations" && method === "GET") {
    const limitParam = urlObj.searchParams.get("limit");
    const limit = limitParam !== null ? Math.max(0, Number(limitParam)) : 200;
    return sendJson(res, 200, await listConversations(limit));
  }

  if (pathname === "/api/agy/conversations/transcript" && method === "GET") {
    const convId = urlObj.searchParams.get("id") || "";
    const maxItems = Math.min(300, Math.max(20, Number(urlObj.searchParams.get("max") || 120)));
    return sendJson(res, 200, await readConversationTranscript(convId, maxItems));
  }

  if (pathname === "/api/agy/conversations/search" && method === "GET") {
    const q = urlObj.searchParams.get("q") || "";
    return sendJson(res, 200, await searchConversationsFullText(q, 40));
  }

  if (pathname === "/api/agy/security" && method === "GET") {
    return sendJson(res, 200, await getSecuritySettings());
  }

  if (pathname === "/api/agy/security" && method === "PUT") {
    const body = await readBody(req);
    return sendJson(res, 200, await saveSecuritySettings(body));
  }

  if (pathname === "/api/agy/customizations" && method === "GET") {
    const ws = urlObj.searchParams.get("workspace") || "";
    return sendJson(res, 200, await listCustomizations(ws));
  }

  if (pathname === "/api/agy/remote-control" && method === "GET") {
    return sendJson(res, 200, await remoteControl("status"));
  }

  if (pathname === "/api/agy/remote-control" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await remoteControl(body.action || "status"));
  }

  // --- Automations ---
  if (pathname === "/api/automations" && method === "GET") {
    return sendJson(res, 200, { items: await automations.list() });
  }

  if (pathname === "/api/automations" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await automations.create(body));
  }

  if (pathname === "/api/automations" && method === "PUT") {
    const body = await readBody(req);
    return sendJson(res, 200, await automations.update(body.id, body));
  }

  if (pathname === "/api/automations" && method === "DELETE") {
    const id = urlObj.searchParams.get("id") || "";
    return sendJson(res, 200, await automations.remove(id));
  }

  if (pathname === "/api/automations/run" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await automations.runNow(body.id));
  }

  // --- Global Search & Replace ---
  if (pathname === "/api/search" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await searchWorkspace(body));
  }

  if (pathname === "/api/search/replace" && method === "POST") {
    const body = await readBody(req);
    const result = await replaceInWorkspace(body);
    return sendJson(res, 200, result);
  }

  // --- Problems Checker ---
  if (pathname === "/api/problems/check" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await runProblemsCheck(body));
  }

  // --- Checkpoints ---
  if (pathname === "/api/checkpoints" && method === "GET") {
    return sendJson(res, 200, { checkpoints: acp.listCheckpoints() });
  }

  if (pathname === "/api/checkpoints/restore" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await acp.restoreCheckpoint(body.checkpointId));
  }

  if (pathname === "/api/agy/mcp" && method === "GET") {
    return sendJson(res, 200, await listMcpServers());
  }

  if (pathname === "/api/agy/mcp" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await mutateMcp(body.action, body.args || []));
  }

  if (pathname === "/api/agy/plugins" && method === "GET") {
    return sendJson(res, 200, await listPlugins());
  }

  if (pathname === "/api/agy/plugins" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await mutatePlugin(body.action, body.target));
  }

  if (pathname === "/api/agy/usage" && method === "GET") {
    return sendJson(res, 200, await getUsage());
  }

  if (pathname === "/api/agy/settings" && method === "GET") {
    return sendJson(res, 200, await readSettings());
  }

  if (pathname === "/api/agy/settings" && method === "PUT") {
    const body = await readBody(req);
    return sendJson(res, 200, await writeSettings(String(body.raw ?? "{}")));
  }

  if (pathname === "/api/agy/orchestrator" && method === "GET") {
    return sendJson(res, 200, await getOrchestratorConfig());
  }

  if (pathname === "/api/agy/orchestrator" && method === "PUT") {
    const body = await readBody(req);
    return sendJson(res, 200, await setOrchestratorConfig(body));
  }

  if (pathname === "/api/agy/artifacts" && method === "GET") {
    const convId = urlObj.searchParams.get("conversationId") || "";
    const name = urlObj.searchParams.get("name");
    if (name) {
      return sendJson(res, 200, await readArtifact(convId, name));
    }
    return sendJson(res, 200, { artifacts: await listArtifacts(convId) });
  }

  if (pathname === "/api/agy/inline-edit" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await runInlineEdit(body));
  }

  if (pathname === "/api/permissions/reply" && method === "POST") {
    const body = await readBody(req);
    const resolved = acp.resolvePermission(body.requestId, body.optionId);
    return sendJson(res, 200, { ok: true, resolved });
  }

  if (pathname === "/api/yolo" && method === "GET") {
    return sendJson(res, 200, { enabled: acp.yoloMode, autoApprovedCount: acp.yoloAutoApprovedCount });
  }

  if (pathname === "/api/yolo" && method === "POST") {
    const body = await readBody(req);
    return sendJson(res, 200, await acp.setYoloMode(Boolean(body.enabled), body.sessionId || ""));
  }

  if (pathname === "/api/agy/state" && method === "GET") {
    return sendJson(res, 200, acp.getState());
  }

  return sendJson(res, 404, { error: "Not found" });
}

async function serveStatic(res, staticDir, pathname) {
  let rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  let full = path.join(staticDir, rel);
  if (!full.startsWith(path.resolve(staticDir))) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  try {
    const stat = await fsp.stat(full);
    if (stat.isDirectory()) full = path.join(full, "index.html");
    const ext = path.extname(full).toLowerCase();
    const content = await fsp.readFile(full);
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(content);
  } catch {
    try {
      const content = await fsp.readFile(path.join(staticDir, "index.html"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(content);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  }
}

const server = http.createServer(async (req, res) => {
  setCors(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
  try {
    if (urlObj.pathname.startsWith("/api/")) {
      await handleApi(req, res, urlObj);
      return;
    }
    if (config.staticDir) {
      await serveStatic(res, path.resolve(config.staticDir), urlObj.pathname);
      return;
    }
    sendJson(res, 200, { ok: true, service: "antigravity-ide-bridge" });
  } catch (err) {
    console.error("[HTTP]", urlObj.pathname, err.message);
    sendJson(res, 500, { error: err.message || "Internal error" });
  }
});

function handleAcpWebSocket(ws) {
  ws.isForeground = true;
  acpClients.add(ws);
  ws.sendJson({ type: "acp_state", ...acp.getState() });

  ws.on("message", async (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    const reqId = msg.reqId;
    const reply = (ok, payload) => {
      ws.sendJson({ type: "rpc_reply", reqId, ok, ...(ok ? { result: payload } : { error: payload }) });
    };
    try {
      switch (msg.action) {
        case "init":
          await acp.ensureStarted();
          reply(true, acp.getState());
          break;
        case "session/new":
          reply(true, await acp.newSession(msg.cwd));
          break;
        case "session/list":
          reply(true, await acp.listSessions(msg.cwd));
          break;
        case "session/resume":
          reply(true, await acp.resumeSession(msg.sessionId, msg.cwd, { replay: Boolean(msg.replay) }));
          break;
        case "session/load":
          reply(true, await acp.loadSession(msg.sessionId, msg.cwd, { replay: msg.replay !== false }));
          break;
        case "session/fork":
          reply(true, await acp.forkSession(msg.sessionId, msg.cwd));
          break;
        case "session/prompt":
          try {
            const resPrompt = await acp.prompt(msg.sessionId, msg.prompt, msg.checkpointId || "", msg.label || "", msg.cwd || "");
            emitNotification({
              kind: "task_completed",
              title: "Task Completed",
              body: msg.label ? `Finished: ${msg.label}` : "Agent finished responding.",
              tag: `task_${msg.sessionId || "main"}`,
            });
            reply(true, resPrompt);
          } catch (promptErr) {
            emitNotification({
              kind: "task_error",
              title: "Task Failed",
              body: promptErr.message || String(promptErr),
              tag: `err_${msg.sessionId || "main"}`,
            });
            throw promptErr;
          }
          break;
        case "yolo/set":
          reply(true, await acp.setYoloMode(Boolean(msg.enabled), msg.sessionId || ""));
          break;
        case "client/visibility":
          ws.isForeground = Boolean(msg.foreground);
          reply(true, { ok: true });
          break;
        case "client/notify_prefs":
          if (msg.prefs && typeof msg.prefs === "object") {
            notifyPrefs = { ...notifyPrefs, ...msg.prefs };
          }
          reply(true, notifyPrefs);
          break;
        case "notify/ack": {
          const entry = pendingNotifyFallbacks.get(msg.notifId);
          if (entry) {
            clearTimeout(entry.timer);
            pendingNotifyFallbacks.delete(msg.notifId);
          }
          if (reqId) reply(true, { ok: true });
          break;
        }
        case "session/cancel":
          await acp.cancel(msg.sessionId);
          reply(true, { ok: true });
          break;
        case "session/set_mode":
          reply(true, await acp.setMode(msg.sessionId, msg.modeId));
          break;
        case "session/set_model":
          reply(true, await acp.setModel(msg.sessionId, msg.modelId));
          break;
        case "permission/reply":
          reply(true, { resolved: acp.resolvePermission(msg.requestId, msg.optionId) });
          break;
        case "permission/reply_all":
          reply(true, { resolved: acp.resolveAllPermissions(msg.optionId || "") });
          break;
        case "checkpoint/restore":
          reply(true, await acp.restoreCheckpoint(msg.checkpointId));
          break;
        case "changes/accept":
          reply(true, { files: acp.acceptChange(msg.path) });
          break;
        case "changes/revert":
          reply(true, { files: await acp.revertChange(msg.path) });
          break;
        case "ping":
          ws.sendJson({ type: "pong", ts: Date.now() });
          break;
        default:
          reply(false, `Unknown action: ${msg.action}`);
      }
    } catch (err) {
      reply(false, err.message || String(err));
    }
  });

  ws.on("close", () => {
    acpClients.delete(ws);
  });
}

function handlePtyWebSocket(ws, urlObj) {
  const mode = urlObj.searchParams.get("mode") === "agy" ? "agy" : "bash";
  const cwd = urlObj.searchParams.get("cwd") || "/storage/emulated/0/Code/projects";
  const cols = Number(urlObj.searchParams.get("cols") || 100);
  const rows = Number(urlObj.searchParams.get("rows") || 28);

  const proc = spawn(PYTHON_BIN, [PTY_HELPER, mode, cwd, String(cols), String(rows)], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor" },
  });

  let stdoutBuf = "";
  proc.stdout.on("data", (chunk) => {
    stdoutBuf += chunk.toString("utf8");
    const lines = stdoutBuf.split("\n");
    stdoutBuf = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      if (!ws.closed) ws.send(line);
    }
  });

  proc.stderr.on("data", (chunk) => {
    if (!ws.closed) {
      ws.sendJson({ type: "output", data: chunk.toString("utf8") });
    }
  });

  proc.on("exit", (code) => {
    if (!ws.closed) {
      ws.sendJson({ type: "exit", code: code ?? 0 });
      ws.close();
    }
  });

  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (proc.stdin.writable) {
        proc.stdin.write(JSON.stringify(msg) + "\n");
      }
    } catch {}
  });

  ws.on("close", () => {
    try {
      if (proc.stdin.writable) proc.stdin.write(JSON.stringify({ type: "kill" }) + "\n");
    } catch {}
    setTimeout(() => {
      try {
        if (!proc.killed) proc.kill("SIGTERM");
      } catch {}
    }, 300);
  });
}

server.on("upgrade", (req, socket, head) => {
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
  if (!isAuthorized(req, urlObj)) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }
  const ws = upgradeToWebSocket(req, socket, head);
  if (!ws) return;

  if (urlObj.pathname === "/ws/acp") {
    handleAcpWebSocket(ws);
  } else if (urlObj.pathname === "/ws/pty") {
    handlePtyWebSocket(ws, urlObj);
  } else {
    ws.close(1008, "Unknown WebSocket path");
  }
});

function cleanup() {
  automations.stopTicker();
  acp.dispose();
  try {
    fs.unlinkSync(PID_FILE);
  } catch {}
  process.exit(0);
}

process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);

fs.mkdirSync(STATE_DIR, { recursive: true });
fs.writeFileSync(PID_FILE, String(process.pid), "utf8");

server.listen(config.port, "127.0.0.1", () => {
  console.log(`[antigravity-ide-bridge] listening on http://127.0.0.1:${config.port} (pid=${process.pid})`);
});
