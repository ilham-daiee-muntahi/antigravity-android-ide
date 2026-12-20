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
    const parts = line.split("\t");
    if (parts.length >= 2) {
      models.push({ id: parts[0].trim(), name: parts[1].trim() });
    }
  }
  modelsCache = { ts: Date.now(), data: models };
  return models;
}

export async function listConversations() {
  try {
    const { stdout } = await execFileAsync(AGY_BIN, ["conversations", "list"], {
      timeout: 15000,
      maxBuffer: 2 * 1024 * 1024,
    });
    const clean = stripAnsi(stdout);
    return { raw: clean, items: parseConversationsList(clean) };
  } catch (err) {
    return { raw: err.message, items: [], error: err.message };
  }
}

function parseConversationsList(text) {
  const items = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const uuidMatch = trimmed.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    if (uuidMatch) {
      items.push({ id: uuidMatch[1], line: trimmed });
    }
  }
  return items;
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
      const cols = trimmed.split(/\s{2,}/);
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
