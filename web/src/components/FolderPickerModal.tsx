import React, { useEffect, useState } from "react";
import { ArrowUp, Folder, FolderPlus, HardDrive, Search, X } from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import type { FsEntry } from "../types";

interface Props {
  open: boolean;
  title?: string;
  initialPath: string;
  connected: boolean;
  onSelect: (path: string) => void;
  onClose: () => void;
}

function parentDir(p: string) {
  const clean = p.replace(/\/+$/, "");
  const idx = clean.lastIndexOf("/");
  if (idx <= 0) return "/";
  return clean.slice(0, idx);
}

export const FolderPickerModal: React.FC<Props> = ({
  open,
  title = "Select Workspace Folder",
  initialPath,
  connected,
  onSelect,
  onClose,
}) => {
  const [roots, setRoots] = useState<{ name: string; path: string }[]>([]);
  const [currentPath, setCurrentPath] = useState(initialPath || "/storage/emulated/0");
  const [pathInput, setPathInput] = useState(initialPath || "/storage/emulated/0");
  const [folders, setFolders] = useState<FsEntry[]>([]);
  const [filter, setFilter] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadDir = async (dir: string) => {
    if (!connected) return;
    setLoading(true);
    setError("");
    try {
      const res = await bridgeApi.tree(dir, 1, true);
      setCurrentPath(res.root);
      setPathInput(res.root);
      setFolders(res.items.filter((i) => i.isDir));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setFilter("");
    setError("");
    const start = initialPath || "/storage/emulated/0";
    setCurrentPath(start);
    setPathInput(start);
    if (connected) {
      bridgeApi
        .fsRoots()
        .then((res) => {
          setRoots(res.roots || []);
          loadDir(start || res.defaultWorkspace || "/storage/emulated/0");
        })
        .catch(() => {
          loadDir(start);
        });
    }
  }, [open, connected, initialPath]);

  if (!open) return null;

  const visibleFolders = folders.filter((f) => {
    if (!showHidden && f.name.startsWith(".")) return false;
    const q = filter.trim().toLowerCase();
    return !q || f.name.toLowerCase().includes(q);
  });

  const handleCreateFolder = async () => {
    const name = window.prompt("New folder name:");
    if (!name?.trim()) return;
    const full = `${currentPath.replace(/\/+$/, "")}/${name.trim()}`;
    try {
      await bridgeApi.mkdir(full);
      await loadDir(currentPath);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" style={{ maxHeight: "82vh" }} onClick={(e) => e.stopPropagation()}>
        <div className="panel-header" style={{ padding: "0 12px" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Folder size={13} color="var(--accent)" /> {title}
          </span>
          <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        {/* Device Roots */}
        {roots.length > 0 && (
          <div style={{ display: "flex", gap: 5, padding: "7px 10px", borderBottom: "1px solid var(--border)", overflowX: "auto" }}>
            {roots.map((r) => (
              <button
                key={r.path}
                className={`term-tab ${currentPath === r.path ? "active" : ""}`}
                onClick={() => loadDir(r.path)}
              >
                <HardDrive size={11} /> {r.name}
              </button>
            ))}
          </div>
        )}

        {/* Current Path Navigation */}
        <div style={{ display: "flex", gap: 5, padding: "8px 10px", borderBottom: "1px solid var(--border)" }}>
          <button
            className="btn"
            style={{ padding: "4px 8px" }}
            title="Parent directory"
            disabled={!connected || currentPath === "/"}
            onClick={() => loadDir(parentDir(currentPath))}
          >
            <ArrowUp size={13} />
          </button>
          <input
            className="input"
            style={{ fontFamily: "var(--font-mono)", fontSize: 11.5 }}
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") loadDir(pathInput.trim());
            }}
          />
          <button className="btn" style={{ padding: "4px 8px" }} title="New Folder" disabled={!connected} onClick={handleCreateFolder}>
            <FolderPlus size={13} />
          </button>
        </div>

        {/* Filter & Hidden Toggle */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderBottom: "1px solid var(--border)" }}>
          <Search size={12} color="var(--text-muted)" />
          <input
            style={{ flex: 1, background: "transparent", border: "none", color: "var(--text)", fontSize: 12 }}
            placeholder="Filter folders..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
            <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
            Hidden
          </label>
        </div>

        {/* Folder List */}
        <div className="panel-scroll" style={{ minHeight: 180, maxHeight: "44vh", padding: 4 }}>
          {!connected ? (
            <div className="empty-state">Bridge offline. Start Termux bridge to browse device folders.</div>
          ) : error ? (
            <div className="empty-state" style={{ color: "var(--red)" }}>{error}</div>
          ) : loading ? (
            <div className="empty-state">Loading folders...</div>
          ) : visibleFolders.length === 0 ? (
            <div className="empty-state">No subfolders here.</div>
          ) : (
            visibleFolders.map((f) => (
              <div
                key={f.path}
                className="tree-row"
                style={{ padding: "7px 10px", fontSize: 12.5 }}
                onClick={() => loadDir(f.path)}
              >
                <Folder size={15} color="var(--accent)" />
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{f.name}</span>
              </div>
            ))
          )}
        </div>

        {/* Footer Actions */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 10px", borderTop: "1px solid var(--border)", background: "var(--bg-activity)" }}>
          <span style={{ fontSize: 11, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {currentPath}
          </span>
          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button
              className="btn btn-primary"
              onClick={() => {
                onSelect(currentPath);
                onClose();
              }}
            >
              Select This Folder
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
