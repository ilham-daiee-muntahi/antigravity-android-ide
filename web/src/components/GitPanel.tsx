import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, FolderGit2, GitBranch, Minus, Plus, RefreshCw, Sparkles, Trash2, Undo2 } from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import { ThemedSelect } from "./ThemedSelect";
import type { GitStatus, WorktreeItem } from "../types";

interface Props {
  workspace: string;
  connected: boolean;
  onStatusChange: (status: GitStatus) => void;
  onOpenDiff: (path: string, staged: boolean) => void;
  onOpenBranchDiff: (baseBranch: string, relPath: string) => void;
  onSwitchWorkspace: (path: string) => void;
}

export const GitPanel: React.FC<Props> = ({
  workspace,
  connected,
  onStatusChange,
  onOpenDiff,
  onOpenBranchDiff,
  onSwitchWorkspace,
}) => {
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [branchDiffFiles, setBranchDiffFiles] = useState<{ status: string; path: string; absPath: string }[]>([]);
  const [baseBranch, setBaseBranch] = useState("");
  const [worktrees, setWorktrees] = useState<WorktreeItem[]>([]);
  const [amend, setAmend] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState("");

  const refresh = async () => {
    if (!connected) return;
    try {
      const s = await bridgeApi.gitStatus(workspace);
      setStatus(s);
      onStatusChange(s);
      if (s.isRepo) {
        const [b, wt, bd] = await Promise.all([
          bridgeApi.gitBranches(workspace),
          bridgeApi.gitWorktrees(workspace),
          bridgeApi.gitBranchDiff(workspace),
        ]);
        setBranches(b.branches);
        setWorktrees(wt.worktrees || []);
        setBaseBranch(bd.baseBranch || "");
        setBranchDiffFiles(bd.files || []);
      }
    } catch (err) {
      setLog((err as Error).message);
    }
  };

  useEffect(() => {
    refresh();
  }, [workspace, connected]);

  const runAction = async (fn: () => Promise<unknown>, successNote = "") => {
    try {
      setBusy(true);
      setLog("");
      const res = await fn();
      if (res && typeof res === "object" && "output" in res) {
        setLog(String((res as { output: string }).output || successNote));
      } else if (successNote) {
        setLog(successNote);
      }
      await refresh();
    } catch (err) {
      setLog((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="panel-header">
        <span>Source Control</span>
        <div style={{ display: "flex", gap: 2 }}>
          <button
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            onClick={() => runAction(() => bridgeApi.gitSync(workspace, "pull"), "Pulled")}
            title="Git Pull"
            disabled={!status?.isRepo || busy}
          >
            <ArrowDown size={13} />
          </button>
          <button
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            onClick={() => runAction(() => bridgeApi.gitSync(workspace, "push"), "Pushed")}
            title="Git Push"
            disabled={!status?.isRepo || busy}
          >
            <ArrowUp size={13} />
          </button>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={refresh} title="Refresh">
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      <div className="panel-scroll" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 8 }}>
        {!connected ? (
          <div className="empty-state">Bridge offline.</div>
        ) : !status?.isRepo ? (
          <div className="empty-state">Not a git repository.</div>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <GitBranch size={13} color="var(--accent)" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <ThemedSelect
                  value={status.branch || ""}
                  searchable
                  disabled={busy}
                  placeholder="main"
                  options={
                    branches.length === 0
                      ? [{ value: status.branch || "main", label: status.branch || "main" }]
                      : branches.map((b) => ({ value: b, label: b }))
                  }
                  onChange={(branch) => runAction(() => bridgeApi.gitCheckout(workspace, branch))}
                />
              </div>
            </div>

            <textarea
              className="textarea"
              rows={2}
              placeholder={amend ? "Amend commit message (blank keeps existing)..." : "Commit message..."}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11.5 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 5, color: "var(--text-dim)" }}>
                <input type="checkbox" checked={amend} onChange={(e) => setAmend(e.target.checked)} />
                Amend last commit
              </label>
              <button
                className="btn"
                style={{ padding: "2px 6px", fontSize: 10.5 }}
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await bridgeApi.gitGenerateCommit(workspace);
                    setMessage(res.message || "");
                    return { output: "Generated commit message." };
                  })
                }
              >
                <Sparkles size={11} color="#a78bfa" /> AI Msg
              </button>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={busy || (!amend && !message.trim())}
                onClick={() =>
                  runAction(async () => {
                    const res = amend
                      ? await bridgeApi.gitAmend(workspace, message)
                      : await bridgeApi.gitCommit(workspace, message);
                    setMessage("");
                    setAmend(false);
                    return res;
                  }, amend ? "Amended" : "Committed")
                }
              >
                <Check size={13} /> {amend ? "Amend" : "Commit"}
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => runAction(() => bridgeApi.gitStage(workspace, []), "Staged all")}
              >
                Stage All
              </button>
            </div>

            {log && (
              <div style={{ fontSize: 11, color: "var(--text-dim)", background: "var(--bg-chrome)", padding: 6, borderRadius: 6, whiteSpace: "pre-wrap" }}>
                {log}
              </div>
            )}

            {status.staged.length > 0 && (
              <div>
                <div style={{ fontSize: 10.5, color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 4 }}>
                  Staged ({status.staged.length})
                </div>
                {status.staged.map((f) => (
                  <div key={`s-${f.path}`} className="tree-row" onClick={() => onOpenDiff(f.path, true)}>
                    <span style={{ color: "var(--green)", fontFamily: "var(--font-mono)", fontSize: 11 }}>{f.status}</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", flex: 1 }}>{f.path}</span>
                    <button
                      className="icon-btn"
                      style={{ width: 20, height: 20 }}
                      title="Unstage"
                      onClick={(e) => {
                        e.stopPropagation();
                        runAction(() => bridgeApi.gitUnstage(workspace, [f.path]));
                      }}
                    >
                      <Minus size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {status.unstaged.length > 0 && (
              <div>
                <div style={{ fontSize: 10.5, color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 4 }}>
                  Changes ({status.unstaged.length})
                </div>
                {status.unstaged.map((f) => (
                  <div key={`u-${f.path}`} className="tree-row" onClick={() => onOpenDiff(f.path, false)}>
                    <span style={{ color: "var(--amber)", fontFamily: "var(--font-mono)", fontSize: 11 }}>{f.status}</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", flex: 1 }}>{f.path}</span>
                    <button
                      className="icon-btn"
                      style={{ width: 20, height: 20 }}
                      title="Discard"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`Discard changes to ${f.path}?`)) {
                          runAction(() => bridgeApi.gitDiscard(workspace, f.path));
                        }
                      }}
                    >
                      <Undo2 size={12} />
                    </button>
                    <button
                      className="icon-btn"
                      style={{ width: 20, height: 20 }}
                      title="Stage"
                      onClick={(e) => {
                        e.stopPropagation();
                        runAction(() => bridgeApi.gitStage(workspace, [f.path]));
                      }}
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {status.untracked.length > 0 && (
              <div>
                <div style={{ fontSize: 10.5, color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 4 }}>
                  Untracked ({status.untracked.length})
                </div>
                {status.untracked.map((f) => (
                  <div key={`n-${f.path}`} className="tree-row" onClick={() => onOpenDiff(f.path, false)}>
                    <span style={{ color: "var(--green)", fontFamily: "var(--font-mono)", fontSize: 11 }}>U</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", flex: 1 }}>{f.path}</span>
                    <button
                      className="icon-btn"
                      style={{ width: 20, height: 20 }}
                      title="Stage"
                      onClick={(e) => {
                        e.stopPropagation();
                        runAction(() => bridgeApi.gitStage(workspace, [f.path]));
                      }}
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {branchDiffFiles.length > 0 && (
              <div>
                <div style={{ fontSize: 10.5, color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 4 }}>
                  Branch vs {baseBranch} ({branchDiffFiles.length})
                </div>
                {branchDiffFiles.map((f) => (
                  <div key={`bd-${f.path}`} className="tree-row" onClick={() => onOpenBranchDiff(baseBranch, f.path)}>
                    <span style={{ color: "var(--violet)", fontFamily: "var(--font-mono)", fontSize: 11 }}>{f.status}</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", flex: 1 }}>{f.path}</span>
                  </div>
                ))}
              </div>
            )}

            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                <span style={{ fontSize: 10.5, color: "var(--text-muted)", textTransform: "uppercase" }}>
                  Worktrees ({worktrees.length})
                </span>
                <button
                  className="icon-btn"
                  style={{ width: 20, height: 20 }}
                  title="New Worktree"
                  onClick={() => {
                    const br = window.prompt("Branch name for new worktree:");
                    if (!br?.trim()) return;
                    runAction(async () => {
                      const res = await bridgeApi.gitWorktreeAdd(workspace, br.trim());
                      return { output: `Created worktree: ${res.path}` };
                    });
                  }}
                >
                  <Plus size={12} />
                </button>
              </div>
              {worktrees.map((wt) => (
                <div
                  key={wt.path}
                  className={`tree-row ${wt.path === workspace ? "active" : ""}`}
                  onClick={() => onSwitchWorkspace(wt.path)}
                  title={wt.path}
                >
                  <FolderGit2 size={12} color="var(--accent)" />
                  <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", fontSize: 11.5 }}>
                    {wt.branch || wt.head}
                  </span>
                  {!wt.isMain && (
                    <button
                      className="icon-btn"
                      style={{ width: 20, height: 20 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`Remove worktree ${wt.branch || wt.path}?`)) {
                          runAction(() => bridgeApi.gitWorktreeRemove(workspace, wt.path, false));
                        }
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
