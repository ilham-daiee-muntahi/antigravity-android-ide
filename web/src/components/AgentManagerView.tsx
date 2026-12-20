import React, { useEffect, useState } from "react";
import { marked } from "marked";
import { Check, FileDiff, FileText, FolderGit2, MessageSquare, Plus, RefreshCw, X } from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import type { ChangedFile } from "../types";

interface Props {
  workspace: string;
  sessionId: string | null;
  connected: boolean;
  changedFiles: ChangedFile[];
  conversations: { id: string; line: string }[];
  onRefreshConversations: () => void;
  onNewConversation: () => void;
  onOpenChangedDiff: (file: ChangedFile) => void;
  onAcceptChange: (path?: string) => void;
  onRevertChange: (path?: string) => void;
  onPickWorkspace: () => void;
  children: React.ReactNode;
}

export const AgentManagerView: React.FC<Props> = ({
  workspace,
  sessionId,
  connected,
  changedFiles,
  conversations,
  onRefreshConversations,
  onNewConversation,
  onOpenChangedDiff,
  onAcceptChange,
  onRevertChange,
  onPickWorkspace,
  children,
}) => {
  const [auxTab, setAuxTab] = useState<"changes" | "artifacts">("changes");
  const [artifacts, setArtifacts] = useState<{ name: string; path: string; size: number }[]>([]);
  const [artifactContent, setArtifactContent] = useState<{ name: string; content: string } | null>(null);

  const loadArtifacts = async () => {
    if (!connected || !sessionId) return;
    try {
      const res = await bridgeApi.agyArtifacts(sessionId);
      setArtifacts(res.artifacts || []);
    } catch {}
  };

  useEffect(() => {
    loadArtifacts();
  }, [connected, sessionId]);

  const openArtifact = async (name: string) => {
    if (!sessionId) return;
    const res = await bridgeApi.agyReadArtifact(sessionId, name);
    setArtifactContent({ name: res.name, content: res.content });
  };

  return (
    <div className="manager-view">
      {/* Left Rail */}
      <aside className="manager-rail">
        <div className="panel-header">
          <span>Mission Control</span>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={onNewConversation} title="New Thread">
            <Plus size={14} />
          </button>
        </div>
        <div style={{ padding: 8, borderBottom: "1px solid var(--border)" }}>
          <button className="btn" style={{ width: "100%", justifyContent: "flex-start" }} onClick={onPickWorkspace}>
            <FolderGit2 size={13} color="var(--accent)" />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{workspace.split("/").pop()}</span>
          </button>
        </div>
        <div className="panel-header" style={{ height: 28, minHeight: 28 }}>
          <span>Conversations</span>
          <button className="icon-btn" style={{ width: 20, height: 20 }} onClick={onRefreshConversations}>
            <RefreshCw size={12} />
          </button>
        </div>
        <div className="panel-scroll" style={{ padding: 4 }}>
          {conversations.length === 0 ? (
            <div style={{ padding: 10, fontSize: 11.5, color: "var(--text-muted)" }}>No saved conversations loaded.</div>
          ) : (
            conversations.map((c) => (
              <div
                key={c.id}
                className={`tree-row ${sessionId === c.id ? "active" : ""}`}
                title={c.line}
              >
                <MessageSquare size={12} color="var(--text-muted)" />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", fontSize: 11.5 }}>{c.line}</span>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Center Agent Canvas */}
      <main style={{ display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0 }}>{children}</main>

      {/* Right Auxiliary Pane */}
      <aside className="manager-aux">
        <div style={{ display: "flex", borderBottom: "1px solid var(--border)", padding: "5px 6px", gap: 4 }}>
          <button className={`term-tab ${auxTab === "changes" ? "active" : ""}`} onClick={() => setAuxTab("changes")}>
            <FileDiff size={12} /> Changes ({changedFiles.length})
          </button>
          <button className={`term-tab ${auxTab === "artifacts" ? "active" : ""}`} onClick={() => { setAuxTab("artifacts"); loadArtifacts(); }}>
            <FileText size={12} /> Artifacts ({artifacts.length})
          </button>
        </div>

        <div className="panel-scroll" style={{ padding: 8 }}>
          {auxTab === "changes" ? (
            changedFiles.length === 0 ? (
              <div className="empty-state">No uncommitted agent edits yet.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="btn btn-success" style={{ flex: 1, fontSize: 11 }} onClick={() => onAcceptChange()}>
                    <Check size={12} /> Accept All
                  </button>
                  <button className="btn btn-danger" style={{ flex: 1, fontSize: 11 }} onClick={() => onRevertChange()}>
                    <X size={12} /> Revert All
                  </button>
                </div>
                {changedFiles.map((cf) => (
                  <div key={cf.path} className="agent-card" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div
                      style={{ fontSize: 12, fontWeight: 500, cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis" }}
                      onClick={() => onOpenChangedDiff(cf)}
                      title={cf.path}
                    >
                      {cf.path.split("/").pop()}
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis" }}>{cf.path}</div>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button className="btn" style={{ padding: "2px 6px", fontSize: 11 }} onClick={() => onOpenChangedDiff(cf)}>
                        Diff
                      </button>
                      <button className="btn btn-success" style={{ padding: "2px 6px", fontSize: 11 }} onClick={() => onAcceptChange(cf.path)}>
                        Accept
                      </button>
                      <button className="btn btn-danger" style={{ padding: "2px 6px", fontSize: 11 }} onClick={() => onRevertChange(cf.path)}>
                        Revert
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : artifactContent ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button className="btn" onClick={() => setArtifactContent(null)}>
                ← Back to artifacts
              </button>
              <div
                className="msg-agent"
                dangerouslySetInnerHTML={{ __html: marked.parse(artifactContent.content, { async: false }) as string }}
              />
            </div>
          ) : artifacts.length === 0 ? (
            <div className="empty-state">No artifacts for this session.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {artifacts.map((a) => (
                <div key={a.name} className="tree-row" onClick={() => openArtifact(a.name)}>
                  <FileText size={13} color="var(--accent)" />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{a.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
