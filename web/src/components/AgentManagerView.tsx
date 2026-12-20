import React, { useEffect, useState } from "react";
import { marked } from "marked";
import { Check, FileDiff, FileText, FolderGit2, GitFork, MessageSquare, PanelLeftClose, PanelRightClose, Pin, Plus, RefreshCw, X } from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import type { ChangedFile, ConversationSummary } from "../types";

interface Props {
  workspace: string;
  sessionId: string | null;
  connected: boolean;
  changedFiles: ChangedFile[];
  conversations: ConversationSummary[];
  pinnedIds: string[];
  onTogglePin: (id: string) => void;
  onRefreshConversations: () => void;
  onNewConversation: () => void;
  onOpenConversation: (id: string) => void;
  onForkConversation: (id: string) => void;
  onOpenChangedDiff: (file: ChangedFile) => void;
  onAcceptChange: (path?: string) => void;
  onRevertChange: (path?: string) => void;
  onPickWorkspace: () => void;
  railOpen: boolean;
  auxOpen: boolean;
  onToggleRail: () => void;
  onToggleAux: () => void;
  children: React.ReactNode;
}

export const AgentManagerView: React.FC<Props> = ({
  workspace,
  sessionId,
  connected,
  changedFiles,
  conversations,
  pinnedIds,
  onTogglePin,
  onRefreshConversations,
  onNewConversation,
  onOpenConversation,
  onForkConversation,
  onOpenChangedDiff,
  onAcceptChange,
  onRevertChange,
  onPickWorkspace,
  railOpen,
  auxOpen,
  onToggleRail,
  onToggleAux,
  children,
}) => {
  const [auxTab, setAuxTab] = useState<"changes" | "artifacts">("changes");
  const [convFilter, setConvFilter] = useState("");
  const [artifacts, setArtifacts] = useState<{ name: string; path: string; size: number }[]>([]);
  const [artifactContent, setArtifactContent] = useState<{ name: string; content: string } | null>(null);

  const filteredConvs = conversations
    .filter((c) => {
      const q = convFilter.toLowerCase();
      return !q || c.title.toLowerCase().includes(q) || c.id.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const ap = pinnedIds.includes(a.id) ? 1 : 0;
      const bp = pinnedIds.includes(b.id) ? 1 : 0;
      return bp - ap;
    });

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

  const gridColumns = [railOpen ? "240px" : "", "minmax(0, 1fr)", auxOpen ? "310px" : ""].filter(Boolean).join(" ");

  return (
    <div className="manager-view" style={{ gridTemplateColumns: gridColumns }}>
      {(railOpen || auxOpen) && (
        <div
          className="drawer-backdrop"
          onClick={() => {
            if (railOpen) onToggleRail();
            if (auxOpen) onToggleAux();
          }}
        />
      )}

      {/* Left Rail */}
      {railOpen && (
      <aside className="manager-rail mobile-open">
        <div className="panel-header">
          <span>Mission Control</span>
          <div style={{ display: "flex", gap: 2 }}>
            <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={onNewConversation} title="New Thread">
              <Plus size={14} />
            </button>
            <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={onToggleRail} title="Collapse Sidebar">
              <PanelLeftClose size={13} />
            </button>
          </div>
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
        <div style={{ padding: "6px 8px", borderBottom: "1px solid var(--border)" }}>
          <input
            className="input"
            style={{ padding: "4px 7px", fontSize: 11.5 }}
            placeholder="Search conversations..."
            value={convFilter}
            onChange={(e) => setConvFilter(e.target.value)}
          />
        </div>
        <div className="panel-scroll" style={{ padding: 4 }}>
          {filteredConvs.length === 0 ? (
            <div style={{ padding: 10, fontSize: 11.5, color: "var(--text-muted)" }}>No matching conversations.</div>
          ) : (
            filteredConvs.map((c) => (
              <div
                key={c.id}
                className={`tree-row ${sessionId === c.id ? "active" : ""}`}
                title={`${c.title}\n${c.modified} · ${c.size}`}
                onClick={() => onOpenConversation(c.id)}
              >
                <MessageSquare size={12} color="var(--text-muted)" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ overflow: "hidden", textOverflow: "ellipsis", fontSize: 11.5, color: "var(--text)" }}>
                    {c.title}
                  </div>
                  <div style={{ fontSize: 10, color: "var(--text-muted)" }}>
                    {c.modified} {c.size ? `· ${c.size}` : ""}
                  </div>
                </div>
                <button
                  className="icon-btn"
                  style={{ width: 20, height: 20, color: pinnedIds.includes(c.id) ? "var(--amber)" : undefined }}
                  title={pinnedIds.includes(c.id) ? "Unpin" : "Pin conversation"}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTogglePin(c.id);
                  }}
                >
                  <Pin size={11} />
                </button>
                <button
                  className="icon-btn"
                  style={{ width: 20, height: 20 }}
                  title="Fork conversation"
                  onClick={(e) => {
                    e.stopPropagation();
                    onForkConversation(c.id);
                  }}
                >
                  <GitFork size={11} />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>
      )}

      {/* Center Agent Canvas */}
      <main style={{ display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0 }}>{children}</main>

      {/* Right Auxiliary Pane */}
      {auxOpen && (
      <aside className="manager-aux mobile-open">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--border)", padding: "5px 6px", gap: 4 }}>
          <div style={{ display: "flex", gap: 4, minWidth: 0 }}>
            <button className={`term-tab ${auxTab === "changes" ? "active" : ""}`} onClick={() => setAuxTab("changes")}>
              <FileDiff size={12} /> Changes ({changedFiles.length})
            </button>
            <button className={`term-tab ${auxTab === "artifacts" ? "active" : ""}`} onClick={() => { setAuxTab("artifacts"); loadArtifacts(); }}>
              <FileText size={12} /> Artifacts ({artifacts.length})
            </button>
          </div>
          <button className="icon-btn" style={{ width: 22, height: 22, flexShrink: 0 }} onClick={onToggleAux} title="Collapse Side Panel">
            <PanelRightClose size={13} />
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
      )}
    </div>
  );
};
