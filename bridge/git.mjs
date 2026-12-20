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

export async function gitAmend(cwd, message = "") {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  const args = message && message.trim()
    ? ["commit", "--amend", "-m", message.trim()]
    : ["commit", "--amend", "--no-edit"];
  const { stdout, stderr } = await execFileAsync("git", args, { cwd: root, timeout: 15000 });
  return { output: (stdout + "\n" + stderr).trim(), status: await getGitStatus(root) };
}

async function detectBaseBranch(root, preferred = "") {
  if (preferred && preferred.trim()) return preferred.trim();
  const { branches } = await getGitBranches(root);
  if (branches.includes("main")) return "main";
  if (branches.includes("master")) return "master";
  return branches[0] || "HEAD~1";
}

export async function gitBranchDiff(cwd, baseBranch = "") {
  const root = await getGitRoot(cwd);
  if (!root) return { baseBranch: "", files: [] };
  const base = await detectBaseBranch(root, baseBranch);
  try {
    const { stdout } = await execFileAsync("git", ["diff", "--name-status", `${base}...HEAD`], {
      cwd: root,
      timeout: 10000,
    });
    const files = stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const parts = line.split("\t");
        const status = parts[0] || "M";
        const filePath = parts[parts.length - 1] || "";
        return { status, path: filePath, absPath: path.join(root, filePath) };
      });
    return { baseBranch: base, root, files };
  } catch (err) {
    return { baseBranch: base, root, files: [], error: err.message };
  }
}

export async function gitBranchFileDiff(cwd, baseBranch, filePath) {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  const base = await detectBaseBranch(root, baseBranch);
  const relPath = path.isAbsolute(filePath) ? path.relative(root, filePath) : filePath;
  const absPath = path.join(root, relPath);
  let original = "";
  try {
    const { stdout } = await execFileAsync("git", ["show", `${base}:${relPath}`], {
      cwd: root,
      timeout: 8000,
      maxBuffer: 4 * 1024 * 1024,
    });
    original = stdout;
  } catch {}
  let modified = "";
  try {
    modified = await fs.readFile(absPath, "utf8");
  } catch {}
  return { baseBranch: base, root, path: relPath, absPath, original, modified };
}

export async function gitWorktreeList(cwd) {
  const root = await getGitRoot(cwd);
  if (!root) return { isRepo: false, root: null, worktrees: [] };
  const { stdout } = await execFileAsync("git", ["worktree", "list", "--porcelain"], {
    cwd: root,
    timeout: 8000,
  });
  const worktrees = [];
  let cur = null;
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      if (cur) worktrees.push(cur);
      cur = null;
      continue;
    }
    if (line.startsWith("worktree ")) {
      cur = { path: line.slice(9).trim(), head: "", branch: "", isMain: worktrees.length === 0 };
    } else if (cur && line.startsWith("HEAD ")) {
      cur.head = line.slice(5, 13).trim();
    } else if (cur && line.startsWith("branch ")) {
      cur.branch = line.slice(7).replace(/^refs\/heads\//, "").trim();
    }
  }
  if (cur) worktrees.push(cur);
  return { isRepo: true, root, worktrees };
}

export async function gitWorktreeAdd(cwd, branch, baseBranch = "") {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  if (!branch || !branch.trim()) throw new Error("Branch name required");
  const cleanBranch = branch.trim();
  const safeName = cleanBranch.replace(/[^a-zA-Z0-9._-]/g, "-");
  const repoName = path.basename(root);
  const targetDir = path.join(path.dirname(root), `${repoName}-worktrees`, safeName);
  await fs.mkdir(path.dirname(targetDir), { recursive: true });

  const { branches } = await getGitBranches(root);
  const args = branches.includes(cleanBranch)
    ? ["worktree", "add", targetDir, cleanBranch]
    : baseBranch
      ? ["worktree", "add", "-b", cleanBranch, targetDir, baseBranch]
      : ["worktree", "add", "-b", cleanBranch, targetDir];

  const { stdout, stderr } = await execFileAsync("git", args, { cwd: root, timeout: 20000 });
  return { path: targetDir, branch: cleanBranch, output: (stdout + "\n" + stderr).trim() };
}

export async function gitWorktreeRemove(cwd, worktreePath, force = false) {
  const root = await getGitRoot(cwd);
  if (!root) throw new Error("Not a git repository");
  if (!worktreePath) throw new Error("worktreePath required");
  const args = force ? ["worktree", "remove", "--force", worktreePath] : ["worktree", "remove", worktreePath];
  const { stdout, stderr } = await execFileAsync("git", args, { cwd: root, timeout: 15000 });
  return { output: (stdout + "\n" + stderr).trim() };
}

export { stripLeadingPrefix };
