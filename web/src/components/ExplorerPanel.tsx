import React, { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import type { FsEntry } from "../types";

interface Props {
  workspace: string;
  extraFolders: string[];
  activeFile: string | null;
  onOpenFile: (path: string) => void;
  onOpenWorkspace: () => void;
  onAddFolder: () => void;
  onRemoveFolder: (path: string) => void;
  refreshTick: number;
  connected: boolean;
}

export const ExplorerPanel: React.FC<Props> = ({
  workspace,
  extraFolders,
  activeFile,
  onOpenFile,
  onOpenWorkspace,
  onAddFolder,
  onRemoveFolder,
  refreshTick,
  connected,
}) => {
  const [rootItems, setRootItems] = useState<FsEntry[]>([]);
  const [extraItems, setExtraItems] = useState<Record<string, FsEntry[]>>({});
  const [expanded, setExpanded] = useState<Record<string, FsEntry[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDir = async (dir: string, isRoot = false) => {
    try {
      if (isRoot) setLoading(true);
      setError(null);
      const res = await bridgeApi.tree(dir, 1);
      if (isRoot) setRootItems(res.items);
      else setExpanded((prev) => ({ ...prev, [dir]: res.items }));
    } catch (err) {
      if (isRoot) setError((err as Error).message);
    } finally {
      if (isRoot) setLoading(false);
    }
  };

  useEffect(() => {
    if (!connected) return;
    loadDir(workspace, true);
    setExpanded({});
    extraFolders.forEach((f) => {
      bridgeApi
        .tree(f, 1)
        .then((res) => setExtraItems((p) => ({ ...p, [f]: res.items })))
        .catch(() => {});
    });
  }, [workspace, extraFolders.join("|"), refreshTick, connected]);

  const toggleDir = async (entry: FsEntry) => {
    if (expanded[entry.path]) {
      setExpanded((prev) => {
        const next = { ...prev };
        delete next[entry.path];
        return next;
      });
    } else {
      await loadDir(entry.path, false);
    }
  };

  const handleNewFile = async (parentDir = workspace) => {
    const name = window.prompt("New file name (relative to " + parentDir.split("/").pop() + "):");
    if (!name?.trim()) return;
    const full = `${parentDir.replace(/\/+$/, "")}/${name.trim()}`;
    await bridgeApi.writeFile(full, "");
    if (parentDir === workspace) await loadDir(workspace, true);
    else await loadDir(parentDir, false);
    onOpenFile(full);
  };

  const handleNewFolder = async (parentDir = workspace) => {
    const name = window.prompt("New folder name:");
    if (!name?.trim()) return;
    const full = `${parentDir.replace(/\/+$/, "")}/${name.trim()}`;
    await bridgeApi.mkdir(full);
    if (parentDir === workspace) await loadDir(workspace, true);
    else await loadDir(parentDir, false);
  };

  const handleDelete = async (entry: FsEntry, parentDir: string) => {
    if (!window.confirm(`Delete ${entry.name}?`)) return;
    await bridgeApi.deleteEntry(entry.path);
    if (parentDir === workspace) await loadDir(workspace, true);
    else await loadDir(parentDir, false);
  };

  const renderNodes = (items: FsEntry[], parentDir: string, depth: number) =>
    items.map((item) => {
      const isOpen = Boolean(expanded[item.path]);
      return (
        <React.Fragment key={item.path}>
          <div
            className={`tree-row ${activeFile === item.path ? "active" : ""}`}
            style={{ paddingLeft: 8 + depth * 12 }}
            onClick={() => (item.isDir ? toggleDir(item) : onOpenFile(item.path))}
            title={item.path}
          >
            {item.isDir ? (
              <>
                {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {isOpen ? <FolderOpen size={14} color="#60a5fa" /> : <Folder size={14} color="#60a5fa" />}
              </>
            ) : (
              <>
                <span style={{ width: 13 }} />
                <FileCode2 size={14} color="#a1a1aa" />
              </>
            )}
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{item.name}</span>
            <span className="tree-row-actions" onClick={(e) => e.stopPropagation()}>
              {item.isDir && (
                <button className="icon-btn" style={{ width: 20, height: 20 }} onClick={() => handleNewFile(item.path)}>
                  <FilePlus size={12} />
                </button>
              )}
              <button
                className="icon-btn"
                style={{ width: 20, height: 20 }}
                onClick={() => handleDelete(item, parentDir)}
              >
                <Trash2 size={12} />
              </button>
            </span>
          </div>
          {item.isDir && isOpen && expanded[item.path] && renderNodes(expanded[item.path], item.path, depth + 1)}
        </React.Fragment>
      );
    });

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="panel-header">
        <span>Explorer</span>
        <div style={{ display: "flex", gap: 2 }}>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => handleNewFile(workspace)} title="New File">
            <FilePlus size={13} />
          </button>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => handleNewFolder(workspace)} title="New Folder">
            <FolderPlus size={13} />
          </button>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => loadDir(workspace, true)} title="Refresh">
            <RefreshCw size={13} />
          </button>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={onOpenWorkspace} title="Open Workspace Folder">
            <Folder size={13} />
          </button>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={onAddFolder} title="Add Folder to Workspace">
            <FolderOpen size={13} />
          </button>
        </div>
      </div>
      <div className="panel-scroll">
        {!connected ? (
          <div className="empty-state">Bridge offline. Start Termux bridge to browse files.</div>
        ) : error ? (
          <div className="empty-state" style={{ color: "var(--red)" }}>{error}</div>
        ) : loading && rootItems.length === 0 ? (
          <div className="empty-state">Loading files...</div>
        ) : (
          <>
            {rootItems.length === 0 ? <div className="empty-state">Empty folder</div> : renderNodes(rootItems, workspace, 0)}
            {extraFolders.map((folder) => (
              <div key={folder} style={{ borderTop: "1px solid var(--border)", marginTop: 6, paddingTop: 4 }}>
                <div className="panel-header" style={{ height: 24, minHeight: 24, padding: "0 8px" }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{folder.split("/").pop()}</span>
                  <button className="icon-btn" style={{ width: 18, height: 18 }} onClick={() => onRemoveFolder(folder)} title="Remove folder">
                    <Trash2 size={10} />
                  </button>
                </div>
                {renderNodes(extraItems[folder] || [], folder, 0)}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
};
