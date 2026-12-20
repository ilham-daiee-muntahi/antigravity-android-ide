import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const AGY_BIN = "/data/data/com.termux/files/usr/bin/agy";
const AGY_DATA_DIR = path.join(os.homedir(), ".gemini", "antigravity-cli");
const SETTINGS_PATH = path.join(AGY_DATA_DIR, "settings.json");
const BRAIN_DIR = path.join(AGY_DATA_DIR, "brain");

let modelsCache = { ts: 0, data: [] };

export function stripAnsi(str) {
  return String(str || "")
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .replace(/\x1b\][^\x07]*\x07/g, "")
    .replace(/\r[^\n]*\r/g, "")
    .replace(/[\u2800-\u28FF]\s*Fetching[^\n]*/g, "")
    .trim();
}

export async function listModels(force = false) {
  if (!force && modelsCache.data.length > 0 && Date.now() - modelsCache.ts < 60_000) {
    return modelsCache.data;
  }
  const { stdout } = await execFileAsync(AGY_BIN, ["models"], {
    timeout: 15000,
    maxBuffer: 1024 * 1024,
  });
  const models = [];
  for (const rawLine of stripAnsi(stdout).split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("Fetching")) continue;
    const parts = line.split(/\t|\s{2,}/);
    if (parts.length >= 2) {
      models.push({ id: parts[0].trim(), name: parts[1].trim() });
    }
  }
  modelsCache = { ts: Date.now(), data: models };
  return models;
}

export async function listConversations(limit = 200) {
  try {
    const { stdout } = await execFileAsync(AGY_BIN, ["conversations", "list", "--limit", "0"], {
      timeout: 15000,
      maxBuffer: 8 * 1024 * 1024,
    });
    const clean = stripAnsi(stdout);
    const parsed = parseConversationsList(clean);
    const filtered = parsed.filter((item) => !(item.size === "0 B" && item.title === "(untitled)"));

    const finalItems = [];
    let inspectedUntitled = 0;
    for (const item of filtered) {
      if (item.title === "(untitled)" && inspectedUntitled < 25) {
        inspectedUntitled++;
        const transcriptPath = path.join(BRAIN_DIR, item.id, ".system_generated", "logs", "transcript.jsonl");
        try {
          const fh = await fs.open(transcriptPath, "r");
          let snippet = "";
          try {
            const buf = Buffer.alloc(8192);
            const { bytesRead } = await fh.read(buf, 0, 8192, 0);
            snippet = buf.subarray(0, bytesRead).toString("utf8");
          } finally {
            await fh.close();
          }
          for (const line of snippet.split("\n")) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            let obj;
            try {
              obj = JSON.parse(trimmed);
            } catch {
              continue;
            }
            if (obj?.type === "USER_INPUT") {
              const raw = String(obj.content || "");
              const m = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
              const body = (m ? m[1] : raw).trim();
              const firstLine = body.split("\n").map((l) => l.trim()).find(Boolean) || "";
              if (firstLine) {
                item.title = firstLine.length > 72 ? firstLine.slice(0, 72) : firstLine;
              }
              break;
            }
          }
        } catch (err) {
          if (err?.code === "ENOENT") continue;
        }
      }
      finalItems.push(item);
    }

    const sliced = limit > 0 ? finalItems.slice(0, limit) : finalItems;
    return { raw: "", items: sliced, total: finalItems.length };
  } catch (err) {
    return { raw: err.message, items: [], total: 0, error: err.message };
  }
}

function parseConversationsList(text) {
  const items = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(
      /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+(\S+\s+\S+)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(\S+)\s*(.*)$/i
    );
    if (match) {
      items.push({
        id: match[1],
        size: match[2],
        modified: match[3],
        status: match[4],
        title: (match[5] || "").trim() || "(untitled)",
        line: trimmed,
      });
      continue;
    }
    const uuidMatch = trimmed.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    if (uuidMatch) {
      items.push({ id: uuidMatch[1], size: "", modified: "", status: "", title: trimmed, line: trimmed });
    }
  }
  items.sort((a, b) => (b.modified || "").localeCompare(a.modified || ""));
  return items;
}

export async function readConversationTranscript(conversationId, maxItems = 150) {
  const safeId = path.basename(String(conversationId || "").trim());
  if (!safeId) throw new Error("conversationId required");
  const transcriptPath = path.join(BRAIN_DIR, safeId, ".system_generated", "logs", "transcript.jsonl");
  let stat;
  try {
    stat = await fs.stat(transcriptPath);
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { id: safeId, messages: [], totalLines: 0, truncated: false, missing: true };
    }
    throw err;
  }
  const maxBytes = 2 * 1024 * 1024;
  let text = "";
  let truncated = false;
  if (stat.size > maxBytes * 2) {
    truncated = true;
    const fh = await fs.open(transcriptPath, "r");
    try {
      const buf = Buffer.alloc(maxBytes);
      const { bytesRead } = await fh.read(buf, 0, maxBytes, stat.size - maxBytes);
      text = buf.subarray(0, bytesRead).toString("utf8");
      const firstNl = text.indexOf("\n");
      if (firstNl !== -1) text = text.slice(firstNl + 1);
    } finally {
      await fh.close();
    }
  } else {
    text = await fs.readFile(transcriptPath, "utf8");
  }

  const lines = text.split("\n").filter(Boolean);
  const messages = [];
  for (let i = 0; i < lines.length; i++) {
    let o;
    try {
      o = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    const step = o.step_index ?? i;
    if (o.type === "USER_INPUT") {
      let raw = String(o.content || "");
      const m = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
      const body = m ? m[1].trim() : raw.trim();
      if (body) messages.push({ id: `tr_u_${step}`, kind: "user", text: body });
    } else if (o.type === "PLANNER_RESPONSE") {
      if (o.thinking && String(o.thinking).trim()) {
        messages.push({ id: `tr_th_${step}`, kind: "thought", text: String(o.thinking).trim(), collapsed: true });
      }
      if (Array.isArray(o.tool_calls)) {
        for (let t = 0; t < o.tool_calls.length; t++) {
          const tc = o.tool_calls[t];
          if (!tc) continue;
          messages.push({
            id: `tr_tc_${step}_${t}`,
            kind: "tool",
            toolCallId: `tr_tc_${step}_${t}`,
            title: String(tc.name || "tool"),
            status: "completed",
            rawInput: tc.args,
            text: "",
            collapsed: true,
          });
        }
      }
      if (o.content && String(o.content).trim()) {
        messages.push({ id: `tr_a_${step}`, kind: "agent", text: String(o.content).trim() });
      }
    }
  }

  const sliced = messages.length > maxItems ? messages.slice(messages.length - maxItems) : messages;
  return {
    id: safeId,
    messages: sliced,
    totalLines: lines.length,
    truncated: truncated || messages.length > maxItems,
  };
}

export async function listMcpServers() {
  try {
    const { stdout, stderr } = await execFileAsync(AGY_BIN, ["mcp", "list"], {
      timeout: 15000,
      maxBuffer: 1024 * 1024,
    });
    const raw = stripAnsi(stdout + (stderr ? "\n" + stderr : ""));
    let configServers = {};
    const mcpConfigPath = path.join(os.homedir(), ".gemini", "config", "mcp_config.json");
    try {
      const cfg = JSON.parse(await fs.readFile(mcpConfigPath, "utf8"));
      configServers = cfg.mcpServers || {};
    } catch {}
    return { raw, servers: configServers };
  } catch (err) {
    return { raw: err.message, servers: {}, error: err.message };
  }
}

export async function mutateMcp(action, args = []) {
  const allowed = new Set(["enable", "disable", "remove", "add"]);
  if (!allowed.has(action)) throw new Error("Unsupported MCP action");
  const { stdout, stderr } = await execFileAsync(AGY_BIN, ["mcp", action, ...args], {
    timeout: 20000,
  });
  return { output: stripAnsi(stdout + "\n" + stderr) };
}

export async function listPlugins() {
  try {
    const { stdout } = await execFileAsync(AGY_BIN, ["plugin", "list", "--json"], {
      timeout: 15000,
      maxBuffer: 2 * 1024 * 1024,
    });
    try {
      return { plugins: JSON.parse(stdout), raw: stdout };
    } catch {
      return { plugins: [], raw: stripAnsi(stdout) };
    }
  } catch (err) {
    return { plugins: [], raw: err.message, error: err.message };
  }
}

export async function mutatePlugin(action, target) {
  const allowed = new Set(["enable", "disable", "install", "uninstall"]);
  if (!allowed.has(action)) throw new Error("Unsupported plugin action");
  if (!target || !target.trim()) throw new Error("Plugin target required");
  const { stdout, stderr } = await execFileAsync(AGY_BIN, ["plugin", action, target.trim()], {
    timeout: 45000,
  });
  return { output: stripAnsi(stdout + "\n" + stderr) };
}

export async function getUsage() {
  try {
    const { stdout, stderr } = await execFileAsync(AGY_BIN, ["usage"], {
      timeout: 18000,
      maxBuffer: 1024 * 1024,
    });
    const raw = stripAnsi(stdout || stderr);
    const rows = [];
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed === "Quota:" || trimmed.startsWith("Fetching")) continue;
      const cols = trimmed.split(/\t|\s{2,}/);
      if (cols.length >= 3) {
        rows.push({
          modelGroup: cols[0],
          window: cols[1],
          remaining: cols[2],
          resetsAt: cols[3] || "",
        });
      }
    }
    return { raw, rows };
  } catch (err) {
    return { raw: stripAnsi(err.stdout || err.message), rows: [], error: err.message };
  }
}

export async function readSettings() {
  try {
    const raw = await fs.readFile(SETTINGS_PATH, "utf8");
    return { path: SETTINGS_PATH, raw, parsed: JSON.parse(raw) };
  } catch (err) {
    return { path: SETTINGS_PATH, raw: "{}", parsed: {}, error: err.message };
  }
}

export async function writeSettings(rawJson) {
  const parsed = JSON.parse(rawJson);
  await fs.mkdir(path.dirname(SETTINGS_PATH), { recursive: true });
  const pretty = JSON.stringify(parsed, null, 2) + "\n";
  await fs.writeFile(SETTINGS_PATH, pretty, "utf8");
  return { path: SETTINGS_PATH, raw: pretty, parsed };
}

export async function getOrchestratorConfig() {
  const { parsed } = await readSettings();
  return {
    model: typeof parsed?.model === "string" ? parsed.model : "",
    planner: typeof parsed?.orchestrator?.planner === "string" ? parsed.orchestrator.planner : "",
    executor: typeof parsed?.orchestrator?.executor === "string" ? parsed.orchestrator.executor : "",
  };
}

export async function setOrchestratorConfig({ planner, executor, model } = {}) {
  const { parsed } = await readSettings();
  const next = parsed && typeof parsed === "object" ? { ...parsed } : {};
  const existingOrch = next.orchestrator && typeof next.orchestrator === "object" ? { ...next.orchestrator } : {};
  if (typeof planner === "string" && planner.trim()) existingOrch.planner = planner.trim();
  if (typeof executor === "string" && executor.trim()) existingOrch.executor = executor.trim();
  next.orchestrator = existingOrch;
  if (typeof model === "string" && model.trim()) next.model = model.trim();
  await writeSettings(JSON.stringify(next));
  return {
    model: typeof next.model === "string" ? next.model : "",
    planner: typeof next.orchestrator?.planner === "string" ? next.orchestrator.planner : "",
    executor: typeof next.orchestrator?.executor === "string" ? next.orchestrator.executor : "",
  };
}

export async function listArtifacts(conversationId) {
  const results = [];
  if (!conversationId) return results;
  const dir = path.join(BRAIN_DIR, path.basename(conversationId));
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!/\.(md|txt|json|html)$/i.test(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      const stat = await fs.stat(fullPath);
      results.push({
        name: entry.name,
        path: fullPath,
        size: stat.size,
        mtime: stat.mtimeMs,
      });
    }
    results.sort((a, b) => b.mtime - a.mtime);
  } catch {}
  return results;
}

export async function readArtifact(conversationId, name) {
  const safeConv = path.basename(String(conversationId || ""));
  const safeName = path.basename(String(name || ""));
  const fullPath = path.join(BRAIN_DIR, safeConv, safeName);
  const content = await fs.readFile(fullPath, "utf8");
  return { name: safeName, path: fullPath, content };
}

export async function runInlineEdit({ cwd, filePath, code, selection, instruction, model }) {
  if (!instruction || !instruction.trim()) {
    throw new Error("Instruction is required");
  }
  const hasSelection = typeof selection === "string" && selection.length > 0;
  const targetBlock = hasSelection ? selection : code || "";
  const prompt = [
    "You are an inline code editor inside Antigravity IDE.",
    "Output ONLY the replacement code with NO markdown fences, NO explanations, and NO surrounding prose.",
    `File: ${filePath || "untitled"}`,
    `Instruction: ${instruction.trim()}`,
    hasSelection ? "Replace ONLY the selected snippet below:" : "Update the full file below:",
    "<<<CODE>>>",
    targetBlock,
    "<<<END>>>",
  ].join("\n");

  const args = ["--print", "--output-format", "text", "--disable-slash-commands"];
  if (model) args.push("--model", model);
  args.push(prompt);

  const { stdout } = await execFileAsync(AGY_BIN, args, {
    cwd: cwd && cwd.trim() ? cwd : process.cwd(),
    timeout: 90_000,
    maxBuffer: 4 * 1024 * 1024,
  });

  let result = stdout.trim();
  const fenced = result.match(/^```[\w-]*\n([\s\S]*?)\n```$/);
  if (fenced) result = fenced[1];
  return { replacement: result, isSelection: hasSelection };
}

const RG_BIN = "/data/data/com.termux/files/usr/bin/rg";

export async function generateCommitMessage(cwd) {
  const workdir = path.resolve(cwd || "/storage/emulated/0/Code/projects");
  let diff = "";
  try {
    const cached = await execFileAsync("git", ["diff", "--cached"], { cwd: workdir, timeout: 8000, maxBuffer: 2 * 1024 * 1024 });
    diff = cached.stdout || "";
  } catch {}
  if (!diff.trim()) {
    try {
      const unstaged = await execFileAsync("git", ["diff"], { cwd: workdir, timeout: 8000, maxBuffer: 2 * 1024 * 1024 });
      diff = unstaged.stdout || "";
    } catch {}
  }
  if (!diff.trim()) throw new Error("No changes to summarize for commit message");

  const prompt = [
    "Write ONE concise conventional commit message line (max 72 chars) for this git diff.",
    "Output ONLY the commit message text with no quotes, markdown, or explanation.",
    diff.slice(0, 12000),
  ].join("\n\n");

  const { stdout } = await execFileAsync(
    AGY_BIN,
    ["--print", "--output-format", "text", "--disable-slash-commands", "--model", "gemini-4-hydrogen-medium", prompt],
    { cwd: workdir, timeout: 30000, maxBuffer: 512 * 1024 }
  );
  const message = stripAnsi(stdout).split("\n")[0].replace(/^["'`]+|["'`]+$/g, "").trim();
  return { message: message || "chore: update project files" };
}

export async function searchConversationsFullText(query, maxMatches = 40) {
  const { items } = await listConversations(0);
  const q = String(query || "").trim();
  if (!q) return { hits: items.slice(0, maxMatches).map((c) => ({ ...c, matchType: "recent", snippet: "" })) };

  const qLower = q.toLowerCase();
  const hitMap = new Map();
  for (const c of items) {
    if (c.title.toLowerCase().includes(qLower) || c.id.toLowerCase().includes(qLower)) {
      hitMap.set(c.id, { ...c, matchType: "title", snippet: "" });
    }
  }

  try {
    const { stdout } = await execFileAsync(
      RG_BIN,
      ["-i", "-l", "--max-count", "1", "-g", "transcript.jsonl", "--", q, BRAIN_DIR],
      { timeout: 10000, maxBuffer: 2 * 1024 * 1024 }
    );
    const byId = new Map(items.map((c) => [c.id, c]));
    for (const filePath of stdout.split("\n").filter(Boolean)) {
      if (hitMap.size >= maxMatches) break;
      const m = filePath.match(/brain\/([0-9a-f-]{36})\//i);
      if (!m) continue;
      const id = m[1];
      if (hitMap.has(id)) continue;
      const base = byId.get(id) || { id, size: "", modified: "", status: "", title: id.slice(0, 8), line: id };
      hitMap.set(id, { ...base, matchType: "transcript", snippet: `Matched "${q}" in transcript` });
    }
  } catch {}

  const hits = Array.from(hitMap.values()).sort((a, b) => (b.modified || "").localeCompare(a.modified || ""));
  return { hits: hits.slice(0, maxMatches) };
}

export async function getSecuritySettings() {
  const { parsed } = await readSettings();
  const perms = parsed?.permissions && typeof parsed.permissions === "object" ? parsed.permissions : {};
  return {
    enableTerminalSandbox: Boolean(parsed?.enableTerminalSandbox),
    allowNonWorkspaceAccess: Boolean(parsed?.allowNonWorkspaceAccess),
    allow: Array.isArray(perms.allow) ? perms.allow.map(String) : [],
    deny: Array.isArray(perms.deny) ? perms.deny.map(String) : [],
    hooks: parsed?.hooks && typeof parsed.hooks === "object" ? parsed.hooks : {},
  };
}

export async function saveSecuritySettings({ enableTerminalSandbox, allowNonWorkspaceAccess, allow, deny, hooks } = {}) {
  const { parsed } = await readSettings();
  const next = parsed && typeof parsed === "object" ? { ...parsed } : {};
  const perms = next.permissions && typeof next.permissions === "object" ? { ...next.permissions } : {};
  if (typeof enableTerminalSandbox === "boolean") next.enableTerminalSandbox = enableTerminalSandbox;
  if (typeof allowNonWorkspaceAccess === "boolean") next.allowNonWorkspaceAccess = allowNonWorkspaceAccess;
  if (Array.isArray(allow)) perms.allow = allow.map(String).filter(Boolean);
  if (Array.isArray(deny)) perms.deny = deny.map(String).filter(Boolean);
  next.permissions = perms;
  if (hooks !== undefined) next.hooks = hooks;
  await writeSettings(JSON.stringify(next));
  return getSecuritySettings();
}

export async function listCustomizations(workspace) {
  const skills = [];
  const rules = [];
  const scanSkillDir = async (dir, scope) => {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        const skillFile = path.join(dir, e.name, "SKILL.md");
        try {
          await fs.access(skillFile);
          skills.push({ name: e.name, path: skillFile, scope });
        } catch {}
      }
    } catch {}
  };
  const scanRulesDir = async (dir, scope) => {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        if (!e.isFile() || !e.name.endsWith(".md")) continue;
        rules.push({ name: e.name, path: path.join(dir, e.name), scope });
      }
    } catch {}
  };

  await scanSkillDir(path.join(os.homedir(), ".gemini", "config", "skills"), "global");
  await scanRulesDir(path.join(os.homedir(), ".gemini", "config", "rules"), "global");

  if (workspace) {
    const ws = path.resolve(workspace);
    await scanSkillDir(path.join(ws, ".agents", "skills"), "workspace");
    await scanRulesDir(path.join(ws, ".agents", "rules"), "workspace");
    for (const rootRule of ["AGENTS.md", "GEMINI.md"]) {
      const p = path.join(ws, rootRule);
      try {
        await fs.access(p);
        rules.push({ name: rootRule, path: p, scope: "workspace" });
      } catch {}
    }
  }

  const sec = await getSecuritySettings();
  return { skills, rules, hooks: sec.hooks };
}

export async function remoteControl(action = "status") {
  const allowed = new Set(["status", "start", "stop"]);
  const verb = allowed.has(action) ? action : "status";
  try {
    const { stdout, stderr } = await execFileAsync(AGY_BIN, ["remote-control", verb], {
      timeout: 12000,
      maxBuffer: 512 * 1024,
    });
    return { action: verb, output: stripAnsi([stdout, stderr].filter(Boolean).join("\n")) || `${verb} OK` };
  } catch (err) {
    return { action: verb, output: stripAnsi([err.stdout, err.stderr, err.message].filter(Boolean).join("\n")), error: true };
  }
}
