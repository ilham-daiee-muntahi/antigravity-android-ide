import React, { useEffect, useState } from "react";
import { Command, FileCode2, Search } from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import { SHORTCUT_LIST } from "../lib/shortcuts";

interface Props {
  open: boolean;
  mode: "files" | "commands";
  workspace: string;
  connected: boolean;
  onClose: () => void;
  onOpenFile: (path: string) => void;
  onRunCommand: (combo: string) => void;
}

export const CommandPalette: React.FC<Props> = ({
  open,
  mode,
  workspace,
  connected,
  onClose,
  onOpenFile,
  onRunCommand,
}) => {
  const [query, setQuery] = useState("");
  const [files, setFiles] = useState<{ name: string; path: string; relPath: string }[]>([]);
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

  if (!open) return null;

  const filteredCommands = SHORTCUT_LIST.filter(
    (s) =>
      !query ||
      s.description.toLowerCase().includes(query.toLowerCase()) ||
      s.combo.toLowerCase().includes(query.toLowerCase())
  );

  const count = mode === "files" ? files.length : filteredCommands.length;

  const selectIndex = (i: number) => {
    if (mode === "files" && files[i]) {
      onOpenFile(files[i].path);
      onClose();
    } else if (mode === "commands" && filteredCommands[i]) {
      onClose();
      onRunCommand(filteredCommands[i].combo);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
          {mode === "files" ? <Search size={15} color="var(--text-muted)" /> : <Command size={15} color="var(--accent)" />}
          <input
            className="input"
            autoFocus
            style={{ border: "none", background: "transparent", padding: 0 }}
            placeholder={mode === "files" ? "Search files in workspace..." : "Type a command or shortcut..."}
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
