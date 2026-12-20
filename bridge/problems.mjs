import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function detectCommand(cwd) {
  if (await fileExists(path.join(cwd, "tsconfig.json"))) {
    if (await fileExists(path.join(cwd, "node_modules", "typescript", "bin", "tsc"))) {
      return "/data/data/com.termux/files/usr/bin/node ./node_modules/typescript/bin/tsc --noEmit";
    }
    return "npx tsc --noEmit";
  }
  if (await fileExists(path.join(cwd, "Cargo.toml"))) return "cargo check --message-format=short";
  if (await fileExists(path.join(cwd, "go.mod"))) return "go vet ./...";
  if (await fileExists(path.join(cwd, "package.json"))) {
    try {
      const pkg = JSON.parse(await fs.readFile(path.join(cwd, "package.json"), "utf8"));
      if (pkg.scripts?.typecheck) return "npm run typecheck";
      if (pkg.scripts?.lint) return "npm run lint";
    } catch {}
  }
  return "python3 -m compileall -q .";
}

function parseDiagnostics(output, cwd) {
  const diagnostics = [];
  const seen = new Set();
  const lines = output.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // TypeScript: path/file.ts(12,5): error TS2345: message
    let m = line.match(/^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s*([A-Z0-9]+)?:\s*(.+)$/i);
    if (m) {
      const file = m[1].trim();
      const absPath = path.isAbsolute(file) ? file : path.resolve(cwd, file);
      const item = {
        file,
        absPath,
        line: Number(m[2]),
        col: Number(m[3]),
        severity: m[4].toLowerCase(),
        code: m[5] || "",
        message: m[6].trim(),
      };
      const key = `${item.absPath}:${item.line}:${item.col}:${item.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        diagnostics.push(item);
      }
      continue;
    }

    // GCC / Rust / Go / ESLint / Kotlin: path/file:line:col: severity: message
    m = line.match(/^([^:\s]+):(\d+)(?::(\d+))?:\s*(error|warning|info|note)?\s*:?\s*(.+)$/i);
    if (m && !m[1].startsWith("http")) {
      const file = m[1].trim();
      const absPath = path.isAbsolute(file) ? file : path.resolve(cwd, file);
      const sev = (m[4] || "error").toLowerCase();
      const item = {
        file,
        absPath,
        line: Number(m[2]),
        col: m[3] ? Number(m[3]) : 1,
        severity: sev === "warning" ? "warning" : sev === "note" || sev === "info" ? "info" : "error",
        code: "",
        message: m[5].trim(),
      };
      const key = `${item.absPath}:${item.line}:${item.col}:${item.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        diagnostics.push(item);
      }
      continue;
    }

    // Python: File "path", line N
    m = line.match(/^File "([^"]+)", line (\d+)/);
    if (m) {
      const file = m[1];
      const absPath = path.isAbsolute(file) ? file : path.resolve(cwd, file);
      const item = {
        file: path.relative(cwd, absPath) || file,
        absPath,
        line: Number(m[2]),
        col: 1,
        severity: "error",
        code: "",
        message: line,
      };
      const key = `${item.absPath}:${item.line}:${item.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        diagnostics.push(item);
      }
    }
  }

  return diagnostics.slice(0, 200);
}

export async function runProblemsCheck({ cwd, command }) {
  const workdir = path.resolve(cwd || "/storage/emulated/0/Code/projects");
  const cmd = command && command.trim() ? command.trim() : await detectCommand(workdir);
  let stdout = "";
  let stderr = "";
  let exitCode = 0;

  try {
    const res = await execFileAsync("/data/data/com.termux/files/usr/bin/bash", ["-lc", cmd], {
      cwd: workdir,
      timeout: 35000,
      maxBuffer: 4 * 1024 * 1024,
    });
    stdout = res.stdout || "";
    stderr = res.stderr || "";
  } catch (err) {
    exitCode = typeof err.code === "number" ? err.code : 1;
    stdout = err.stdout || "";
    stderr = err.stderr || err.message || "";
  }

  const raw = [stdout, stderr].filter(Boolean).join("\n").trim();
  const diagnostics = parseDiagnostics(raw, workdir);
  return { command: cmd, exitCode, raw, diagnostics };
}
