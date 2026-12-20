import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function stripLeadingPrefix(filePath) {
  return filePath.replace(/^[ab]\//, "").trim();
}

export async function getGitRoot(cwd) {
  try {
    const { stdout } = await execFileAsync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      timeout: 8000,
    });
    return stdout.trim();
  } catch {
    return null;
  }
}

export async function getGitStatus(cwd) {
  const root = await getGitRoot(cwd);
  if (!root) {
    return { isRepo: false, root: null, branch: null, ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [] };
  }

  let branch = "HEAD";
  let ahead = 0;
  let behind = 0;
  try {
    const { stdout } = await execFileAsync("git", ["status", "--porcelain=v1", "-b", "-uall"], {
      cwd: root,
      timeout: 10000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const lines = stdout.split(/\r?\n/).filter(Boolean);
    const staged = [];
    const unstaged = [];
    const untracked = [];

    for (const line of lines) {
      if (line.startsWith("## ")) {
        const header = line.slice(3);
        const unbornMatch = header.match(/^No commits yet on (.+)$/);
        if (unbornMatch) {
          branch = unbornMatch[1].trim();
        } else {
          const matchBranch = header.match(/^([^.\s]+)/);
          if (matchBranch) branch = matchBranch[1];
        }
        const matchAhead = header.match(/ahead (\d+)/);
        const matchBehind = header.match(/behind (\d+)/);
        if (matchAhead) ahead = Number(matchAhead[1]);
        if (matchBehind) behind = Number(matchBehind[1]);
        continue;
      }
      if (line.length < 3) continue;
      const x = line[0];
      const y = line[1];
      let filePath = line.slice(3).trim();
      if (filePath.includes(" -> ")) {
        filePath = filePath.split(" -> ").pop().trim();
      }
      const absPath = path.join(root, filePath);
      if (x === "?" && y === "?") {
        untracked.push({ path: filePath, absPath, status: "untracked" });
      } else {
        if (x !== " " && x !== "?") {
          staged.push({ path: filePath, absPath, status: x });
        }
        if (y !== " " && y !== "?") {
          unstaged.push({ path: filePath, absPath, status: y });
        }
      }
    }

    return { isRepo: true, root, branch, ahead, behind, staged, unstaged, untracked };
  } catch (err) {
    return { isRepo: true, root, branch, ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [], error: err.message };
  }
}

export async function getGitDiff(cwd, filePath, staged = false) {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  const relPath = path.isAbsolute(filePath) ? path.relative(root, filePath) : filePath;
  const absPath = path.join(root, relPath);

  const diffArgs = staged ? ["diff", "--cached", "--", relPath] : ["diff", "--", relPath];
  let patch = "";
  try {
    const { stdout } = await execFileAsync("git", diffArgs, {
      cwd: root,
      timeout: 10000,
      maxBuffer: 4 * 1024 * 1024,
    });
    patch = stdout;
  } catch {}

  let original = "";
  try {
    const { stdout } = await execFileAsync("git", ["show", `HEAD:${relPath}`], {
      cwd: root,
      timeout: 8000,
      maxBuffer: 4 * 1024 * 1024,
    });
    original = stdout;
  } catch {
    original = "";
  }

  let modified = "";
  try {
    modified = await fs.readFile(absPath, "utf8");
  } catch {
    modified = "";
  }

  return { root, path: relPath, absPath, staged, patch, original, modified };
}

export async function getGitBranches(cwd) {
  const root = await getGitRoot(cwd);
  if (!root) return { current: null, branches: [] };
  const { stdout } = await execFileAsync("git", ["branch", "--format=%(HEAD)|%(refname:short)"], {
    cwd: root,
    timeout: 8000,
  });
  let current = null;
  const branches = [];
  for (const line of stdout.split(/\r?\n/).filter(Boolean)) {
    const [head, name] = line.split("|");
    if (head === "*") current = name;
    branches.push(name);
  }
  return { current, branches };
}

export async function gitStage(cwd, paths = []) {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  const args = paths.length > 0 ? ["add", "--", ...paths.map((p) => (path.isAbsolute(p) ? path.relative(root, p) : p))] : ["add", "-A"];
  await execFileAsync("git", args, { cwd: root, timeout: 10000 });
  return getGitStatus(root);
}

export async function gitUnstage(cwd, paths = []) {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  const args = paths.length > 0 ? ["reset", "HEAD", "--", ...paths.map((p) => (path.isAbsolute(p) ? path.relative(root, p) : p))] : ["reset", "HEAD"];
  await execFileAsync("git", args, { cwd: root, timeout: 10000 });
  return getGitStatus(root);
}

export async function gitDiscard(cwd, filePath) {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  const rel = path.isAbsolute(filePath) ? path.relative(root, filePath) : filePath;
  try {
    await execFileAsync("git", ["checkout", "--", rel], { cwd: root, timeout: 10000 });
  } catch {
    await fs.rm(path.join(root, rel), { force: true });
  }
  return getGitStatus(root);
}

export async function gitCommit(cwd, message) {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  if (!message || !message.trim()) throw new Error("Commit message is required");
  const { stdout, stderr } = await execFileAsync("git", ["commit", "-m", message.trim()], {
    cwd: root,
    timeout: 15000,
  });
  return { output: (stdout + "\n" + stderr).trim(), status: await getGitStatus(root) };
}

export async function gitCheckout(cwd, branch, create = false) {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  const args = create ? ["checkout", "-b", branch] : ["checkout", branch];
  const { stdout, stderr } = await execFileAsync("git", args, { cwd: root, timeout: 10000 });
  return { output: (stdout + "\n" + stderr).trim(), status: await getGitStatus(root) };
}

export async function gitPullPush(cwd, action = "status") {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  if (action !== "pull" && action !== "push") throw new Error("Invalid action");
  const { stdout, stderr } = await execFileAsync("git", [action], { cwd: root, timeout: 30000 });
  return { output: (stdout + "\n" + stderr).trim(), status: await getGitStatus(root) };
}

export { stripLeadingPrefix };
