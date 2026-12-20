import React from "react";
import { Blocks, Clock, Files, GitBranch, MessageSquare, Search, Settings } from "lucide-react";
import type { ActivityView } from "../types";

interface Props {
  active: ActivityView;
  leftOpen: boolean;
  gitCount: number;
  onSelect: (view: ActivityView) => void;
  onOpenSettings: () => void;
}

export const ActivityBar: React.FC<Props> = ({ active, leftOpen, gitCount, onSelect, onOpenSettings }) => {
  const items: { id: ActivityView; title: string; icon: React.ReactNode; badge?: number }[] = [
    { id: "explorer", title: "Explorer", icon: <Files size={18} /> },
    { id: "search", title: "Search & Replace (Ctrl+Shift+F)", icon: <Search size={18} /> },
    { id: "git", title: "Source Control", icon: <GitBranch size={18} />, badge: gitCount || undefined },
    { id: "plugins", title: "Plugins, Skills & MCP", icon: <Blocks size={18} /> },
    { id: "conversations", title: "Conversations (Ctrl+K)", icon: <MessageSquare size={18} /> },
    { id: "automations", title: "Automations", icon: <Clock size={18} /> },
  ];

  return (
    <nav className="activity-bar">
      {items.map((item) => (
        <button
          key={item.id}
          className={`activity-btn ${leftOpen && active === item.id ? "active" : ""}`}
          title={item.title}
          onClick={() => onSelect(item.id)}
        >
          {item.icon}
          {item.badge ? <span className="badge">{item.badge > 99 ? "99+" : item.badge}</span> : null}
        </button>
      ))}
      <div style={{ flex: 1 }} />
      <button className="activity-btn" title="Settings (Ctrl+,)" onClick={onOpenSettings}>
        <Settings size={18} />
      </button>
    </nav>
  );
};
