import React, { useEffect, useState } from "react";
import { Command, FileCode2, MessageSquare, Search } from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import { SHORTCUT_LIST } from "../lib/shortcuts";
import type { ConversationSearchHit } from "../types";

export type PaletteMode = "files" | "conversations" | "commands";

interface Props {
  open: boolean;
  mode: PaletteMode;
  workspace: string;
  connected: boolean;
  onChangeMode: (mode: PaletteMode) => void;
  onClose: () => void;
  onOpenFile: (path: string) => void;
  onOpenConversation: (id: string) => void;
  onRunCommand: (combo: string) => void;
}

export const CommandPalette: React.FC<Props> = ({
  open,
  mode,
  workspace,
  connected,
  onChangeMode,
  onClose,
  onOpenFile,
  onOpenConversation,
  onRunCommand,
}) => {
  const [query, setQuery] = useState("");
  const [files, setFiles] = useState<{ name: string; path: string; relPath: string }[]>([]);
  const [convs, setConvs] = useState<ConversationSearchHit[]>([]);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setIdx(0);
  }, [open, mode]);

  useEffect(() => {
    if (!open || mode !== "files" || !connected) return;
    let alive = true;
    const t = setTimeout(() => {
      bridgeApi
        .searchFiles(workspace, query)
        .then((res) => {
          if (alive) setFiles(res.files.slice(0, 60));
        })
        .catch(() => {});
    }, 100);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [open, mode, query, workspace, connected]);

  useEffect(() => {
    if (!open || mode !== "conversations" || !connected) return;
    let alive = true;
    const t = setTimeout(() => {
      bridgeApi
        .agySearchConversations(query)
        .then((res) => {
          if (alive) setConvs(res.hits || []);
        })
        .catch(() => {});
    }, 150);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [open, mode, query, connected]);

  if (!open) return null;

  const filteredCommands = SHORTCUT_LIST.filter(
    (s) =>
      !query ||
      s.description.toLowerCase().includes(query.toLowerCase()) ||
      s.combo.toLowerCase().includes(query.toLowerCase())
  );

  const count = mode === "files" ? files.length : mode === "conversations" ? convs.length : filteredCommands.length;

  const selectIndex = (i: number) => {
    if (mode === "files" && files[i]) {
      onOpenFile(files[i].path);
      onClose();
    } else if (mode === "conversations" && convs[i]) {
      onClose();
      onOpenConversation(convs[i].id);
    } else if (mode === "commands" && filteredCommands[i]) {
      onClose();
      onRunCommand(filteredCommands[i].combo);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", gap: 4, padding: "6px 10px", borderBottom: "1px solid var(--border)" }}>
          {(["conversations", "files", "commands"] as const).map((m) => (
            <button key={m} className={`term-tab ${mode === m ? "active" : ""}`} onClick={() => onChangeMode(m)}>
              {m === "conversations" ? "Conversations" : m === "files" ? "Files" : "Commands"}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
          {mode === "files" ? (
            <Search size={15} color="var(--text-muted)" />
          ) : mode === "conversations" ? (
            <MessageSquare size={15} color="var(--violet)" />
          ) : (
            <Command size={15} color="var(--accent)" />
          )}
          <input
            className="input"
            autoFocus
            style={{ border: "none", background: "transparent", padding: 0 }}
            placeholder={
              mode === "files"
                ? "Search files in workspace..."
                : mode === "conversations"
                  ? "Search past conversations (title & full transcript)..."
                  : "Type a command or shortcut..."
            }
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown" && count > 0) {
                e.preventDefault();
                setIdx((p) => (p + 1) % count);
              }
              if (e.key === "ArrowUp" && count > 0) {
                e.preventDefault();
                setIdx((p) => (p + count - 1) % count);
              }
              if (e.key === "Enter" && count > 0) {
                e.preventDefault();
                selectIndex(idx);
              }
            }}
          />
        </div>
        <div style={{ overflowY: "auto", maxHeight: "55vh" }}>
          {mode === "files" ? (
            files.length === 0 ? (
              <div className="empty-state">{connected ? "No matching files." : "Bridge offline."}</div>
            ) : (
              files.map((f, i) => (
                <div
                  key={f.path}
                  className={`ac-item ${i === idx ? "selected" : ""}`}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                  onClick={() => selectIndex(i)}
                >
                  <FileCode2 size={14} color="var(--text-muted)" />
                  <div style={{ minWidth: 0 }}>
                    <div className="ac-item-title">{f.name}</div>
                    <div className="ac-item-desc">{f.relPath}</div>
                  </div>
                </div>
              ))
            )
          ) : mode === "conversations" ? (
            convs.length === 0 ? (
              <div className="empty-state">{connected ? "No matching conversations." : "Bridge offline."}</div>
            ) : (
              convs.map((c, i) => (
                <div
                  key={c.id}
                  className={`ac-item ${i === idx ? "selected" : ""}`}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                  onClick={() => selectIndex(i)}
                >
                  <MessageSquare size={13} color="var(--violet)" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="ac-item-title">{c.title}</div>
                    <div className="ac-item-desc">
                      {c.modified} {c.size ? `· ${c.size}` : ""} {c.snippet ? `· ${c.snippet}` : ""}
                    </div>
                  </div>
                </div>
              ))
            )
          ) : (
            filteredCommands.map((c, i) => (
              <div
                key={c.combo}
                className={`ac-item ${i === idx ? "selected" : ""}`}
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
                onClick={() => selectIndex(i)}
              >
                <span className="ac-item-title">{c.description}</span>
                <span className="kbd">{c.label}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
