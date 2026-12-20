import React, { useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import type {
  AgentMessageItem,
  AgyModel,
  AgyMode,
  ContextChip,
  PermissionRequest,
  SlashCommand,
} from "../types";

interface Props {
  workspace: string;
  connected: boolean;
  sessionId: string | null;
  models: AgyModel[];
  currentModelId: string;
  modes: AgyMode[];
  currentModeId: string;
  commands: SlashCommand[];
  usage: { used: number; size: number };
  messages: AgentMessageItem[];
  busy: boolean;
  permissions: PermissionRequest[];
  contextChips: ContextChip[];
  onNewConversation: () => void;
  onChangeModel: (modelId: string) => void;
  onChangeMode: (modeId: string) => void;
  onSendPrompt: (text: string) => void;
  onCancel: () => void;
  onReplyPermission: (requestId: string, optionId: string) => void;
  onRemoveChip: (id: string) => void;
  onLocalSlash: (cmd: string) => boolean;
  onShellOutput: (cmd: string, output: string) => void;
  onToggleCollapse: (msgId: string) => void;
}

const LOCAL_COMMANDS: SlashCommand[] = [
  { name: "clear", description: "Clear current chat transcript & start new thread" },
  { name: "usage", description: "Open Account Quota & Usage panel" },
  { name: "config", description: "Open IDE & CLI Settings (Ctrl+,)" },
  { name: "mcp", description: "Open Plugins & MCP Manager" },
  { name: "plugins", description: "Open Plugins & MCP Manager" },
];

export const AgentPanel: React.FC<Props> = ({
  workspace,
  connected,
  sessionId,
  models,
  currentModelId,
  modes,
  currentModeId,
  commands,
  usage,
  messages,
  busy,
  permissions,
  contextChips,
  onNewConversation,
  onChangeModel,
  onChangeMode,
  onSendPrompt,
  onCancel,
  onReplyPermission,
  onRemoveChip,
  onLocalSlash,
  onShellOutput,
  onToggleCollapse,
}) => {
  const [input, setInput] = useState("");
  const [acMode, setAcMode] = useState<"slash" | "mention" | null>(null);
  const [acQuery, setAcQuery] = useState("");
  const [acFiles, setAcFiles] = useState<{ name: string; path: string; relPath: string }[]>([]);
  const [acIdx, setAcIdx] = useState(0);
  const [lastEscTs, setLastEscTs] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, permissions, busy]);

  const allSlashCommands = useMemo(() => {
    const map = new Map<string, SlashCommand>();
    for (const c of LOCAL_COMMANDS) map.set(c.name, c);
    for (const c of commands) map.set(c.name, c);
    return Array.from(map.values());
  }, [commands]);

  const filteredSlash = useMemo(() => {
    if (acMode !== "slash") return [];
    const q = acQuery.toLowerCase();
    return allSlashCommands.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.description || "").toLowerCase().includes(q)).slice(0, 30);
  }, [acMode, acQuery, allSlashCommands]);

  useEffect(() => {
    if (acMode !== "mention" || !connected) return;
    let alive = true;
    bridgeApi
      .searchFiles(workspace, acQuery)
      .then((res) => {
        if (alive) setAcFiles(res.files.slice(0, 25));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [acMode, acQuery, workspace, connected]);

  const handleInputChange = (val: string) => {
    setInput(val);
    setAcIdx(0);
    if (val.startsWith("/") && !val.includes(" ") && !val.includes("\n")) {
      setAcMode("slash");
      setAcQuery(val.slice(1));
      return;
    }
    const atMatch = val.match(/@([^\s@]*)$/);
    if (atMatch) {
      setAcMode("mention");
      setAcQuery(atMatch[1]);
      return;
    }
    setAcMode(null);
  };

  const applyAc = (itemValue: string) => {
    if (acMode === "slash") {
      setInput(`/${itemValue} `);
    } else if (acMode === "mention") {
      setInput((prev) => prev.replace(/@([^\s@]*)$/, `@${itemValue} `));
    }
    setAcMode(null);
  };

  const submit = async () => {
    const trimmed = input.trim();
    if (!trimmed) return;
    setAcMode(null);
    setInput("");

    if (trimmed.startsWith("!")) {
      const cmd = trimmed.slice(1).trim();
      if (!cmd) return;
      try {
        const res = await bridgeApi.shellExec(workspace, cmd);
        onShellOutput(cmd, [res.stdout, res.stderr].filter(Boolean).join("\n") || `(exit ${res.exitCode})`);
      } catch (err) {
        onShellOutput(cmd, (err as Error).message);
      }
      return;
    }

    if (trimmed.startsWith("/")) {
      const cmdName = trimmed.slice(1).split(/\s+/)[0];
      if (onLocalSlash(cmdName)) return;
    }

    onSendPrompt(trimmed);
  };

  const usagePct = usage.size > 0 ? Math.min(100, Math.round((usage.used / usage.size) * 100)) : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div className="panel-header">
        <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <Sparkles size={13} color="#a78bfa" /> Agent
          {sessionId && (
            <span style={{ fontSize: 10, color: "var(--text-muted)", fontWeight: 400 }}>
              {usagePct}% ctx
            </span>
          )}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={onNewConversation} title="New Conversation (Ctrl+N)">
            <Plus size={14} />
          </button>
        </div>
      </div>

      <div className="agent-toolbar">
        <div style={{ display: "flex", alignItems: "center", gap: 4, flex: 1, minWidth: 120 }}>
          <Cpu size={12} color="var(--text-muted)" />
          <select
            className="select"
            style={{ padding: "3px 6px", fontSize: 11.5 }}
            value={currentModelId}
            onChange={(e) => onChangeModel(e.target.value)}
          >
            {models.length === 0 && <option value="">Default Model</option>}
            {models.map((m) => {
              const id = m.modelId || m.id || m.name;
              return (
                <option key={id} value={id}>
                  {m.name}
                </option>
              );
            })}
          </select>
        </div>
        <select
          className="select"
          style={{ width: "auto", minWidth: 96, padding: "3px 6px", fontSize: 11.5 }}
          value={currentModeId}
          onChange={(e) => onChangeMode(e.target.value)}
        >
          {modes.length === 0 && <option value="default">Default</option>}
          {modes.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </div>

      <div className="agent-messages" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="empty-state" style={{ padding: "24px 12px" }}>
            <Sparkles size={26} color="#6366f1" />
            <div style={{ fontSize: 13, color: "var(--text-dim)", fontWeight: 500 }}>Antigravity Agent Ready</div>
            <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
              Type <span className="kbd">/</span> for commands, <span className="kbd">@</span> to mention files, or{" "}
              <span className="kbd">!</span> to run shell commands.
            </div>
          </div>
        )}

        {messages.map((m) => {
          if (m.kind === "user") {
            return (
              <div key={m.id} className="msg-user">
                {m.text}
              </div>
            );
          }
          if (m.kind === "thought") {
            return (
              <div key={m.id} className="agent-card">
                <div className="agent-card-head" onClick={() => onToggleCollapse(m.id)}>
                  <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    {m.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    Thinking
                  </span>
                </div>
                {!m.collapsed && <div className="agent-card-body">{m.text}</div>}
              </div>
            );
          }
          if (m.kind === "tool") {
            return (
              <div key={m.id} className="agent-card">
                <div className="agent-card-head" onClick={() => onToggleCollapse(m.id)}>
                  <span style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                    {m.status === "completed" ? <CheckCircle2 size={13} color="var(--green)" /> : <Wrench size={13} color="var(--accent)" />}
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {m.title || "Tool Call"}
                    </span>
                  </span>
                  <span style={{ fontSize: 10, color: "var(--text-muted)" }}>{m.status || "running"}</span>
                </div>
                {!m.collapsed && (
                  <div className="agent-card-body">
                    {m.rawInput !== undefined && <div>{JSON.stringify(m.rawInput, null, 2)}</div>}
                    {m.rawOutput !== undefined && (
                      <div style={{ marginTop: 6, color: "#a7f3d0" }}>
                        {typeof m.rawOutput === "string" ? m.rawOutput : JSON.stringify(m.rawOutput, null, 2)}
                      </div>
                    )}
                    {m.text && <div style={{ marginTop: 4 }}>{m.text}</div>}
                  </div>
                )}
              </div>
            );
          }
          if (m.kind === "shell") {
            return (
              <div key={m.id} className="agent-card">
                <div className="agent-card-head">
                  <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <Terminal size={13} color="var(--green)" /> {m.title}
                  </span>
                </div>
                <div className="agent-card-body">{m.text}</div>
              </div>
            );
          }
          if (m.kind === "system" || m.kind === "plan") {
            return (
              <div key={m.id} style={{ fontSize: 11.5, color: "var(--text-muted)", background: "var(--bg-surface)", padding: "6px 8px", borderRadius: 6, whiteSpace: "pre-wrap" }}>
                {m.text}
              </div>
            );
          }
          const html = marked.parse(m.text || "", { async: false }) as string;
          return <div key={m.id} className="msg-agent" dangerouslySetInnerHTML={{ __html: html }} />;
        })}

        {permissions.map((perm) => (
          <div key={perm.requestId} className="perm-card">
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "#fde68a" }}>
              <ShieldAlert size={14} /> Permission Required
            </div>
            <div style={{ fontSize: 11.5, color: "var(--text)" }}>
              {perm.toolCall?.title || "Agent requested tool execution."}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {(perm.options.length > 0
                ? perm.options
                : [
                    { optionId: "allow_once", name: "Allow Once" },
                    { optionId: "reject_once", name: "Reject" },
                  ]
              ).map((opt) => (
                <button
                  key={opt.optionId}
                  className={`btn ${opt.optionId.includes("reject") || opt.optionId.includes("deny") ? "btn-danger" : "btn-primary"}`}
                  style={{ fontSize: 11.5, padding: "4px 9px" }}
                  onClick={() => onReplyPermission(perm.requestId, opt.optionId)}
                >
                  {opt.name}
                </button>
              ))}
            </div>
          </div>
        ))}

        {busy && (
          <div style={{ fontSize: 11.5, color: "#a78bfa", display: "flex", alignItems: "center", gap: 6 }}>
            <Sparkles size={12} /> Thinking...
          </div>
        )}
      </div>

      <div className="composer-wrap">
        {acMode === "slash" && filteredSlash.length > 0 && (
          <div className="autocomplete-pop">
            {filteredSlash.map((cmd, idx) => (
              <div
                key={cmd.name}
                className={`ac-item ${idx === acIdx ? "selected" : ""}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyAc(cmd.name);
                }}
              >
                <span className="ac-item-title">/{cmd.name}</span>
                {cmd.description && <span className="ac-item-desc">{cmd.description}</span>}
              </div>
            ))}
          </div>
        )}

        {acMode === "mention" && acFiles.length > 0 && (
          <div className="autocomplete-pop">
            {acFiles.map((f, idx) => (
              <div
                key={f.path}
                className={`ac-item ${idx === acIdx ? "selected" : ""}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyAc(f.relPath);
                }}
              >
                <span className="ac-item-title">@{f.name}</span>
                <span className="ac-item-desc">{f.relPath}</span>
              </div>
            ))}
          </div>
        )}

        {contextChips.length > 0 && (
          <div className="chip-row">
            {contextChips.map((chip) => (
              <span key={chip.id} className="chip">
                {chip.label}
                <button onClick={() => onRemoveChip(chip.id)} style={{ display: "flex" }}>
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        <textarea
          className="textarea"
          rows={2}
          style={{ resize: "none" }}
          placeholder={connected ? "Ask Antigravity... (/ commands, @ files, ! shell)" : "Start Termux bridge to chat..."}
          value={input}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (acMode) {
                setAcMode(null);
                return;
              }
              const now = Date.now();
              if (now - lastEscTs < 500) setInput("");
              setLastEscTs(now);
              return;
            }
            if (acMode && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              const max = acMode === "slash" ? filteredSlash.length : acFiles.length;
              if (max > 0) setAcIdx((prev) => (prev + (e.key === "ArrowDown" ? 1 : max - 1)) % max);
              return;
            }
            if (acMode && e.key === "Tab") {
              e.preventDefault();
              if (acMode === "slash" && filteredSlash[acIdx]) applyAc(filteredSlash[acIdx].name);
              if (acMode === "mention" && acFiles[acIdx]) applyAc(acFiles[acIdx].relPath);
              return;
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", gap: 4 }}>
            <button className="btn" style={{ padding: "2px 6px", fontSize: 11 }} onClick={() => handleInputChange("/")}>
              /
            </button>
            <button className="btn" style={{ padding: "2px 6px", fontSize: 11 }} onClick={() => handleInputChange(input + "@")}>
              @
            </button>
            <button className="btn" style={{ padding: "2px 6px", fontSize: 11 }} onClick={() => handleInputChange("!")}>
              !
            </button>
          </div>
          {busy ? (
            <button className="btn btn-danger" style={{ padding: "4px 10px" }} onClick={onCancel}>
              <Square size={12} /> Stop
            </button>
          ) : (
            <button className="btn btn-primary" style={{ padding: "4px 10px" }} disabled={!connected || !input.trim()} onClick={submit}>
              <Send size={12} /> Send
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
