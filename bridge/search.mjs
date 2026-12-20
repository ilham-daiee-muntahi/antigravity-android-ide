import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const RG_BIN = "/data/data/com.termux/files/usr/bin/rg";
const IGNORE_DIRS = new Set([".git", "node_modules", ".gradle", "build", "dist", "__pycache__", ".cache"]);

function buildRegex(query, isRegex, caseSensitive) {
  const escaped = isRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(escaped, caseSensitive ? "g" : "gi");
}

export async function searchWorkspace({
  root,
  query,
  isRegex = false,
  caseSensitive = false,
  includeGlob = "",
  maxResults = 300,
}) {
  if (!query) return { files: [], totalMatches: 0, engine: "rg" };
  const resolvedRoot = path.resolve(root || "/storage/emulated/0/Code/projects");

  const args = ["--json", "--line-number", "--column", "--max-count", "50", "--glob", "!.git", "--glob", "!node_modules", "--glob", "!dist", "--glob", "!build", "--glob", "!.gradle"];
  if (!isRegex) args.push("-F");
  if (!caseSensitive) args.push("-i");
  if (includeGlob && includeGlob.trim()) args.push("-g", includeGlob.trim());
  args.push("--", query, resolvedRoot);

  let stdout = "";
  let engine = "rg";
  try {
    const res = await execFileAsync(RG_BIN, args, {
      timeout: 15000,
      maxBuffer: 8 * 1024 * 1024,
    });
    stdout = res.stdout;
  } catch (err) {
    if (err && typeof err.code === "number" && err.code === 1) {
      return { files: [], totalMatches: 0, engine: "rg" };
    }
    if (err && err.stdout) {
      stdout = err.stdout;
    } else {
      engine = "node";
      return fallbackSearch({ resolvedRoot, query, isRegex, caseSensitive, maxResults, engine });
    }
  }

  const fileMap = new Map();
  let totalMatches = 0;

  for (const rawLine of stdout.split("\n")) {
    if (!rawLine.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(rawLine);
    } catch {
      continue;
    }
    if (obj.type !== "match") continue;
    if (totalMatches >= maxResults) break;

    const absPath = obj.data?.path?.text;
    if (!absPath) continue;
    const relPath = path.relative(resolvedRoot, absPath);
    const lineNum = Number(obj.data.line_number || 1);
    const text = String(obj.data.lines?.text || "").replace(/\r?\n$/, "");
    const firstSub = Array.isArray(obj.data.submatches) ? obj.data.submatches[0] : null;
    const col = firstSub ? Number(firstSub.start || 0) + 1 : 1;

    if (!fileMap.has(absPath)) {
      fileMap.set(absPath, { path: absPath, relPath, matches: [] });
    }
    fileMap.get(absPath).matches.push({ line: lineNum, col, text });
    totalMatches++;
  }

  return { files: Array.from(fileMap.values()), totalMatches, engine };
}

async function fallbackSearch({ resolvedRoot, query, isRegex, caseSensitive, maxResults, engine }) {
  const re = buildRegex(query, isRegex, caseSensitive);
  const fileMap = new Map();
  let totalMatches = 0;
  const stack = [resolvedRoot];
  let visited = 0;

  while (stack.length > 0 && totalMatches < maxResults && visited < 2000) {
    const cur = stack.pop();
    visited++;
    let entries;
    try {
      entries = await fs.readdir(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (totalMatches >= maxResults) break;
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORE_DIRS.has(entry.name)) stack.push(full);
      } else {
        try {
          const stat = await fs.stat(full);
          if (stat.size > 1024 * 1024) continue;
          const content = await fs.readFile(full, "utf8");
          const lines = content.split(/\r?\n/);
          for (let i = 0; i < lines.length && totalMatches < maxResults; i++) {
            re.lastIndex = 0;
            const m = re.exec(lines[i]);
            if (m) {
              if (!fileMap.has(full)) {
                fileMap.set(full, { path: full, relPath: path.relative(resolvedRoot, full), matches: [] });
              }
              fileMap.get(full).matches.push({ line: i + 1, col: m.index + 1, text: lines[i] });
              totalMatches++;
            }
          }
        } catch {}
      }
    }
  }

  return { files: Array.from(fileMap.values()), totalMatches, engine };
}

export async function replaceInWorkspace({
  root,
  query,
  replacement = "",
  isRegex = false,
  caseSensitive = false,
  filePaths = [],
}) {
  if (!query) throw new Error("query required");
  let targets = filePaths;
  if (!Array.isArray(targets) || targets.length === 0) {
    const found = await searchWorkspace({ root, query, isRegex, caseSensitive, maxResults: 500 });
    targets = found.files.map((f) => f.path);
  }
  const re = buildRegex(query, isRegex, caseSensitive);
  let replacedFiles = 0;
  let totalReplacements = 0;
  const updatedPaths = [];

  for (const fp of targets) {
    try {
      const content = await fs.readFile(fp, "utf8");
      let count = 0;
      const next = content.replace(re, (match, ...args) => {
        count++;
        if (isRegex) {
          return match.replace(new RegExp(re.source, re.flags.replace("g", "")), replacement);
        }
        void args;
        return replacement;
      });
      if (count > 0 && next !== content) {
        await fs.writeFile(fp, next, "utf8");
        replacedFiles++;
        totalReplacements += count;
        updatedPaths.push(fp);
      }
    } catch {}
  }

  return { replacedFiles, totalReplacements, updatedPaths };
}
