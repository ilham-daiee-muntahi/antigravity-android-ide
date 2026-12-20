import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { stripAnsi } from "./agy_cli.mjs";

const execFileAsync = promisify(execFile);
const AGY_BIN = "/data/data/com.termux/files/usr/bin/agy";
const STORE_PATH = path.join(os.homedir(), ".local", "share", "antigravity-ide-bridge", "automations.json");

export function createAutomationManager(broadcast) {
  let items = [];
  let loaded = false;
  let running = new Set();
  let timer = null;

  async function load() {
    if (loaded) return;
    loaded = true;
    try {
      const raw = await fs.readFile(STORE_PATH, "utf8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) items = parsed;
    } catch {
      items = [];
    }
  }

  async function save() {
    await fs.mkdir(path.dirname(STORE_PATH), { recursive: true });
    await fs.writeFile(STORE_PATH, JSON.stringify(items, null, 2) + "\n", "utf8");
  }

  async function list() {
    await load();
    return items.map((it) => ({ ...it, isRunning: running.has(it.id) }));
  }

  async function create(data = {}) {
    await load();
    const id = `auto_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const intervalMinutes = Math.max(5, Number(data.intervalMinutes || 60));
    const entry = {
      id,
      name: String(data.name || "Automation").trim() || "Automation",
      prompt: String(data.prompt || "").trim(),
      cwd: String(data.cwd || "/storage/emulated/0/Code/projects").trim(),
      model: String(data.model || "gemini-4-hydrogen-medium").trim(),
      intervalMinutes,
      enabled: data.enabled !== false,
      lastRunAt: 0,
      lastStatus: "never",
      lastOutput: "",
      createdAt: Date.now(),
    };
    if (!entry.prompt) throw new Error("Prompt is required");
    items.unshift(entry);
    await save();
    return entry;
  }

  async function update(id, patch = {}) {
    await load();
    const idx = items.findIndex((i) => i.id === id);
    if (idx === -1) throw new Error("Automation not found");
    const cur = items[idx];
    const next = {
      ...cur,
      ...(typeof patch.name === "string" ? { name: patch.name.trim() || cur.name } : {}),
      ...(typeof patch.prompt === "string" ? { prompt: patch.prompt.trim() || cur.prompt } : {}),
      ...(typeof patch.cwd === "string" ? { cwd: patch.cwd.trim() || cur.cwd } : {}),
      ...(typeof patch.model === "string" ? { model: patch.model.trim() || cur.model } : {}),
      ...(patch.intervalMinutes !== undefined ? { intervalMinutes: Math.max(5, Number(patch.intervalMinutes || cur.intervalMinutes)) } : {}),
      ...(typeof patch.enabled === "boolean" ? { enabled: patch.enabled } : {}),
    };
    items[idx] = next;
    await save();
    return next;
  }

  async function remove(id) {
    await load();
    items = items.filter((i) => i.id !== id);
    await save();
    return { ok: true };
  }

  async function runNow(id) {
    await load();
    const entry = items.find((i) => i.id === id);
    if (!entry) throw new Error("Automation not found");
    if (running.has(id)) return { ...entry, isRunning: true };

    running.add(id);
    entry.lastRunAt = Date.now();
    entry.lastStatus = "running";
    await save();

    try {
      const args = ["--print", "--output-format", "text"];
      if (entry.model) args.push("--model", entry.model);
      args.push(entry.prompt);
      const { stdout, stderr } = await execFileAsync(AGY_BIN, args, {
        cwd: entry.cwd || "/storage/emulated/0/Code/projects",
        timeout: 120_000,
        maxBuffer: 2 * 1024 * 1024,
      });
      entry.lastStatus = "ok";
      entry.lastOutput = stripAnsi([stdout, stderr].filter(Boolean).join("\n")).slice(0, 8000);
    } catch (err) {
      entry.lastStatus = "error";
      entry.lastOutput = stripAnsi([err.stdout, err.stderr, err.message].filter(Boolean).join("\n")).slice(0, 4000);
    } finally {
      running.delete(id);
      await save();
      broadcast({ type: "automation_finished", automation: { ...entry, isRunning: false } });
    }
    return { ...entry, isRunning: false };
  }

  function startTicker() {
    if (timer) return;
    timer = setInterval(async () => {
      try {
        await load();
        const now = Date.now();
        for (const it of items) {
          if (!it.enabled || running.has(it.id)) continue;
          const dueMs = Math.max(5, Number(it.intervalMinutes || 60)) * 60_000;
          if (!it.lastRunAt || now - it.lastRunAt >= dueMs) {
            runNow(it.id).catch(() => {});
          }
        }
      } catch {}
    }, 30_000);
    if (timer.unref) timer.unref();
  }

  function stopTicker() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return { list, create, update, remove, runNow, startTicker, stopTicker };
}
