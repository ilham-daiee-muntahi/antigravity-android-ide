import React from "react";
import {
  ChevronLeft,
  ChevronRight,
  FolderGit2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Search,
  Sparkles,
  TerminalSquare,
  Zap,
} from "lucide-react";
import type { BridgeConnState } from "../types";

interface Props {
  workspace: string;
  connState: BridgeConnState;
  managerMode: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  termOpen: boolean;
  onToggleManager: () => void;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleTerm: () => void;
  onOpenPalette: (mode: "files" | "commands") => void;
  onPickWorkspace: () => void;
  onReconnect: () => void;
}

function basename(p: string) {
  const parts = p.replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || p;
}

export const TitleBar: React.FC<Props> = ({
  workspace,
  connState,
  managerMode,
  leftOpen,
  rightOpen,
  termOpen,
  onToggleManager,
  onToggleLeft,
  onToggleRight,
  onToggleTerm,
  onOpenPalette,
  onPickWorkspace,
  onReconnect,
}) => {
  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <button className="brand-btn" onClick={() => onOpenPalette("commands")} title="Antigravity IDE">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path d="M12 2L3 20l4.2-2.2L12 8.5l4.8 9.3L21 20L12 2z" fill="url(#ag-grad)" />
            <defs>
              <linearGradient id="ag-grad" x1="3" y1="2" x2="21" y2="20" gradientUnits="userSpaceOnUse">
                <stop stopColor="#4f8cff" />
                <stop offset="1" stopColor="#8b5cf6" />
              </linearGradient>
            </defs>
          </svg>
          <span>Antigravity</span>
        </button>

        <button className="ws-pill" onClick={onPickWorkspace} title={workspace}>
          <FolderGit2 size={12} />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{basename(workspace)}</span>
        </button>
      </div>

      <div className="titlebar-center">
        <button className="search-pill" onClick={() => onOpenPalette("files")}>
          <span style={{ display: "flex", alignItems: "center", gap: 6, overflow: "hidden" }}>
            <Search size={12} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              Quick Open / Commands
            </span>
          </span>
          <span className="kbd">Ctrl+P</span>
        </button>
      </div>

      <div className="titlebar-right">
        <button
          className={`mode-toggle-btn ${managerMode ? "active" : ""}`}
          onClick={onToggleManager}
          title="Toggle Agent Manager (Ctrl+E)"
        >
          <Sparkles size={12} />
          <span>{managerMode ? "IDE" : "Manager"}</span>
        </button>

        <button
          className="conn-pill"
          onClick={onReconnect}
          title={`Termux Bridge: ${connState} (click to start/reconnect)`}
        >
          <span className={`status-dot ${connState}`} />
          <span>{connState === "connected" ? "Live" : connState === "connecting" ? "..." : "Start"}</span>
        </button>

        <button className={`icon-btn ${leftOpen ? "active" : ""}`} onClick={onToggleLeft} title={managerMode ? "Toggle Conversations Rail (Ctrl+B)" : "Sidebar (Ctrl+B)"}>
          <PanelLeft size={15} />
        </button>
        {!managerMode && (
          <button className={`icon-btn ${termOpen ? "active" : ""}`} onClick={onToggleTerm} title="Terminal (Ctrl+`)">
            <PanelBottom size={15} />
          </button>
        )}
        <button className={`icon-btn ${rightOpen ? "active" : ""}`} onClick={onToggleRight} title={managerMode ? "Toggle Changes & Artifacts" : "Agent (Ctrl+L)"}>
          <PanelRight size={15} />
        </button>
      </div>
    </header>
  );
};

export { ChevronLeft, ChevronRight, RefreshCw, TerminalSquare, Zap };
