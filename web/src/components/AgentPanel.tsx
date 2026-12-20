import React, { useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  GitBranch,
  Image as ImageIcon,
  List,
  Maximize2,
  Mic,
  Minimize2,
  Plus,
  Quote,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import { ThemedSelect } from "./ThemedSelect";
import type {
  AgentMessageItem,
  AgyModel,
  AgyMode,
  CheckpointInfo,
  ContextChip,
  ImageAttachment,
  OrchestratorConfig,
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
  checkpoints: CheckpointInfo[];
  orchestrator: OrchestratorConfig;
  yoloMode: boolean;
  yoloAutoApprovedCount: number;
  onToggleYolo: () => void;
  onNewConversation: () => void;
  onChangeModel: (modelId: string) => void;
  onChangeOrchestrator: (next: Partial<OrchestratorConfig>) => void;
  onChangeMode: (modeId: string) => void;
  onSendPrompt: (text: string, images: ImageAttachment[]) => void;
  onCancel: () => void;
  onReplyPermission: (requestId: string, optionId: string) => void;
  onReplyAllPermissions: () => void;
  onRemoveChip: (id: string) => void;
  onLocalSlash: (cmd: string) => boolean;
  onShellOutput: (cmd: string, output: string) => void;
  onToggleCollapse: (msgId: string) => void;
  onRestoreCheckpoint: (checkpointId: string, chatOnly: boolean) => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
  externalQuote?: { text: string; nonce: number } | null;
  voiceTriggerNonce?: number;
}

const LOCAL_COMMANDS: SlashCommand[] = [
  { name: "clear", description: "Clear current chat transcript & start new thread" },
  { name: "usage", description: "Open Account Quota & Usage panel" },
  { name: "config", description: "Open IDE & CLI Settings (Ctrl+,)" },
  { name: "mcp", description: "Open Plugins & MCP Manager" },
  { name: "plugins", description: "Open Plugins & MCP Manager" },
];

type GroupedNode =
  | { kind: "single"; item: AgentMessageItem }
  | { kind: "steps"; id: string; items: AgentMessageItem[] };

function groupMessages(messages: AgentMessageItem[]): GroupedNode[] {
  const out: GroupedNode[] = [];
  let stepBuf: AgentMessageItem[] = [];
  const flush = () => {
    if (stepBuf.length > 0) {
      out.push({ kind: "steps", id: `steps_${stepBuf[0].id}`, items: stepBuf });
      stepBuf = [];
    }
  };
  for (const m of messages) {
    if (m.kind === "thought" || m.kind === "tool" || m.kind === "plan") {
      stepBuf.push(m);
    } else {
      flush();
      out.push({ kind: "single", item: m });
    }
  }
  flush();
  return out;
}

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
  checkpoints,
  orchestrator,
  yoloMode,
  yoloAutoApprovedCount,
  onToggleYolo,
  onNewConversation,
  onChangeModel,
  onChangeOrchestrator,
  onChangeMode,
  onSendPrompt,
  onCancel,
  onReplyPermission,
  onReplyAllPermissions,
  onRemoveChip,
  onLocalSlash,
  onShellOutput,
  onToggleCollapse,
  onRestoreCheckpoint,
  isMaximized = false,
  onToggleMaximize,
  externalQuote,
  voiceTriggerNonce,
}) => {
  const [input, setInput] = useState("");
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [acMode, setAcMode] = useState<"slash" | "mention" | null>(null);
  const [acQuery, setAcQuery] = useState("");
  const [acFiles, setAcFiles] = useState<{ name: string; path: string; relPath: string }[]>([]);
  const [acIdx, setAcIdx] = useState(0);
  const [lastEscTs, setLastEscTs] = useState(0);
  const [openTrays, setOpenTrays] = useState<Record<string, boolean>>({});
  const [nearBottom, setNearBottom] = useState(true);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [showNav, setShowNav] = useState(false);
  const [openCpMenuId, setOpenCpMenuId] = useState<string | null>(null);
  const [selQuote, setSelQuote] = useState<string>("");
  const [showOrchStrip, setShowOrchStrip] = useState(false);

  const isOrchModel = (idOrName: string) => /orchestrator/i.test(idOrName);
  const currentModelObj = models.find((m) => (m.modelId || m.id || m.name) === currentModelId);
  const orchActive = isOrchModel(currentModelId) || isOrchModel(currentModelObj?.name || "");

  const sortedModelOptions = useMemo(() => {
    const list = models.map((m) => {
      const value = m.modelId || m.id || m.name;
      const isOrch = isOrchModel(value) || isOrchModel(m.name);
      return {
        value,
        label: m.name,
        description: isOrch ? "Planner + Executor dual-model mode" : undefined,
        isOrch,
      };
    });
    list.sort((a, b) => (a.isOrch === b.isOrch ? 0 : a.isOrch ? -1 : 1));
    return list;
  }, [models]);

  const roleModelOptions = useMemo(
    () =>
      models
        .filter((m) => !isOrchModel(m.modelId || m.id || m.name) && !isOrchModel(m.name))
        .map((m) => ({ value: m.name, label: m.name })),
    [models]
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    window.__agyOnVoiceResult = (spoken: string) => {
      if (spoken) setInput((prev) => (prev ? `${prev} ${spoken}` : spoken));
    };
  }, []);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setNearBottom(dist < 72);
    setShowScrollTop(el.scrollTop > 220);
  };

  useEffect(() => {
    if (externalQuote?.text) {
      setInput((prev) => `${prev ? prev + "\n\n" : ""}${externalQuote.text}\n`);
    }
  }, [externalQuote?.nonce]);

  useEffect(() => {
    if (voiceTriggerNonce && voiceTriggerNonce > 0) {
      handleVoice();
    }
  }, [voiceTriggerNonce]);

  const turnItems = useMemo(
    () => messages.filter((m) => m.kind === "user"),
    [messages]
  );

  const captureSelectionQuote = () => {
    const sel = window.getSelection()?.toString().trim() || "";
    setSelQuote(sel.length > 0 && sel.length < 2000 ? sel : "");
  };

  useEffect(() => {
    if (nearBottom && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, busy, nearBottom]);

  const jumpToBottom = () => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      setNearBottom(true);
    }
  };

  const checkpointIdsWithFiles = useMemo(() => {
    const set = new Set<string>();
    for (const c of checkpoints) {
      if (c.fileCount > 0) set.add(c.id);
    }
    return set;
  }, [checkpoints]);

  const grouped = useMemo(() => groupMessages(messages), [messages]);

  const allSlashCommands = useMemo(() => {
    const map = new Map<string, SlashCommand>();
    for (const c of LOCAL_COMMANDS) map.set(c.name, c);
    for (const c of commands) map.set(c.name, c);
    return Array.from(map.values());
  }, [commands]);

  const filteredSlash = useMemo(() => {
    if (acMode !== "slash") return [];
    const q = acQuery.toLowerCase();
    return allSlashCommands
      .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.description || "").toLowerCase().includes(q))
      .slice(0, 30);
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
    if (acMode === "slash") setInput(`/${itemValue} `);
    else if (acMode === "mention") setInput((prev) => prev.replace(/@([^\s@]*)$/, `@${itemValue} `));
    setAcMode(null);
  };

  const handlePickImages = (files: FileList | null) => {
    if (!files) return;
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith("image/")) return;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const comma = dataUrl.indexOf(",");
        const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
        setImages((prev) => [
          ...prev,
          { id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: file.name, mimeType: file.type, dataUrl, base64 },
        ]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handleVoice = () => {
    if (window.AndroidBridge?.isAndroidApp()) {
      window.AndroidBridge.startVoiceInput();
      return;
    }
    const w = window as unknown as { SpeechRecognition?: new () => { lang: string; onresult: (e: { results: { transcript: string }[][] }) => void; start: () => void }; webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: { transcript: string }[][] }) => void; start: () => void } };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      window.alert("Voice dictation is unavailable in this browser.");
      return;
    }
    const rec = new SR();
    rec.lang = "en-US";
    rec.onresult = (e) => {
      const spoken = e.results?.[0]?.[0]?.transcript || "";
      if (spoken) setInput((prev) => (prev ? `${prev} ${spoken}` : spoken));
    };
    rec.start();
  };

  const submit = async () => {
    const trimmed = input.trim();
    if (!trimmed && images.length === 0) return;
    const attachedImages = images;
    setAcMode(null);
    setInput("");
    setImages([]);
    setNearBottom(true);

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

    onSendPrompt(trimmed || "See attached image(s).", attachedImages);
  };

  const activePerm = permissions[0] || null;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div className="panel-header">
        <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <Sparkles size={13} color="#a78bfa" /> Agent
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
          {turnItems.length > 1 && (
            <button
              className={`icon-btn ${showNav ? "active" : ""}`}
              style={{ width: 24, height: 24 }}
              onClick={() => setShowNav((v) => !v)}
              title="Conversation Navigator"
            >
              <List size={13} />
            </button>
          )}
          {onToggleMaximize && (
            <button
              className={`icon-btn ${isMaximized ? "active" : ""}`}
              style={{ width: 24, height: 24 }}
              onClick={onToggleMaximize}
              title={isMaximized ? "Restore Agent Panel" : "Maximize Agent Chat"}
            >
              {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
          )}
          <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={onNewConversation} title="New Conversation (Ctrl+N)">
            <Plus size={14} />
          </button>
        </div>
      </div>

      {showNav && turnItems.length > 0 && (
        <div style={{ maxHeight: 150, overflowY: "auto", borderBottom: "1px solid var(--border)", background: "var(--bg-activity)", padding: 4 }}>
          {turnItems.map((t, i) => (
            <div
              key={t.id}
              className="tree-row"
              style={{ fontSize: 11.5 }}
              onClick={() => {
                document.getElementById(`msg-${t.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                setShowNav(false);
              }}
            >
              <span className="kbd">#{i + 1}</span>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{t.text.slice(0, 64)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="agent-toolbar">
        <div style={{ flex: 1, minWidth: 112 }}>
          <ThemedSelect
            value={currentModelId}
            searchable
            icon={<Cpu size={12} color="var(--text-muted)" />}
            placeholder="Default Model"
            options={
              sortedModelOptions.length === 0
                ? [{ value: "", label: "Default Model" }]
                : sortedModelOptions.map(({ value, label, description }) => ({ value, label, description }))
            }
            onChange={onChangeModel}
          />
        </div>
        <button
          type="button"
          className={`orch-pill ${orchActive ? "active" : ""}`}
          title="Orchestrator (Planner + Executor)"
          onClick={() => {
            if (!orchActive) {
              const orchModel = sortedModelOptions.find((o) => o.isOrch);
              onChangeModel(orchModel?.value || "gemini-pro-orchestrator-neon");
              setShowOrchStrip(true);
            } else {
              setShowOrchStrip((v) => !v);
            }
          }}
        >
          <GitBranch size={11} />
          <span>Orchestrator</span>
        </button>
        <button
          type="button"
          className={`yolo-pill ${yoloMode ? "active" : ""}`}
          title="Guarded YOLO Mode: auto-approves all tools except deny rules in Settings"
          onClick={onToggleYolo}
        >
          <Zap size={11} />
          <span>YOLO{yoloMode && yoloAutoApprovedCount > 0 ? ` (${yoloAutoApprovedCount})` : ""}</span>
        </button>
        <div style={{ minWidth: 88, maxWidth: 132 }}>
          <ThemedSelect
            value={currentModeId}
            align="right"
            placeholder="Default"
            options={
              modes.length === 0
                ? [{ value: "default", label: "Default" }]
                : modes.map((m) => ({
                    value: m.id,
                    label: m.name,
                    description: m.description,
                  }))
            }
            onChange={onChangeMode}
          />
        </div>
      </div>

      {(orchActive || showOrchStrip) && (
        <div className="orch-strip">
          <div className="orch-field">
            <span className="orch-field-label">Planner</span>
            <ThemedSelect
              value={orchestrator.planner}
              searchable
              placeholder="Select planner"
              options={roleModelOptions.length > 0 ? roleModelOptions : [{ value: orchestrator.planner || "Gemini Neon (High)", label: orchestrator.planner || "Gemini Neon (High)" }]}
              onChange={(planner) => onChangeOrchestrator({ planner })}
            />
          </div>
          <div className="orch-field">
            <span className="orch-field-label">Executor</span>
            <ThemedSelect
              value={orchestrator.executor}
              searchable
              align="right"
              placeholder="Select executor"
              options={roleModelOptions.length > 0 ? roleModelOptions : [{ value: orchestrator.executor || "Gemini Helium (Medium)", label: orchestrator.executor || "Gemini Helium (Medium)" }]}
              onChange={(executor) => onChangeOrchestrator({ executor })}
            />
          </div>
        </div>
      )}

      <div className="agent-scroll-wrap">
        <div className="agent-messages" ref={scrollRef} onScroll={handleScroll} onMouseUp={captureSelectionQuote} onTouchEnd={captureSelectionQuote}>
          {messages.length === 0 && (
            <div className="empty-state" style={{ padding: "24px 12px" }}>
              <Sparkles size={26} color="#6366f1" />
              <div style={{ fontSize: 13, color: "var(--text-dim)", fontWeight: 500 }}>Antigravity Agent Ready</div>
              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                Type <span className="kbd">/</span> commands, <span className="kbd">@</span> files, or{" "}
                <span className="kbd">!</span> shell. Attach images or tap mic.
              </div>
            </div>
          )}

          {grouped.map((node, nodeIdx) => {
            if (node.kind === "steps") {
              const isLast = nodeIdx === grouped.length - 1;
              const isOpen = openTrays[node.id] ?? false;
              const lastStep = node.items[node.items.length - 1];
              const runningNow = busy && isLast;
              const doneCount = node.items.filter((i) => i.kind === "tool" && i.status === "completed").length;
              const label = runningNow
                ? `${lastStep.title || (lastStep.kind === "thought" ? "Thinking" : "Working")} · ${node.items.length} steps`
                : `Steps (${node.items.length}${doneCount ? ` · ${doneCount} tools` : ""})`;

              return (
                <div key={node.id} className="steps-tray">
                  <div
                    className="steps-tray-head"
                    onClick={() => setOpenTrays((p) => ({ ...p, [node.id]: !isOpen }))}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                      {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      {runningNow ? (
                        <Sparkles size={12} color="#a78bfa" />
                      ) : (
                        <CheckCircle2 size={12} color="var(--green)" />
                      )}
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
                    </span>
                    <span style={{ fontSize: 10, color: "var(--text-muted)" }}>{isOpen ? "Hide" : "Show"}</span>
                  </div>
                  {isOpen && (
                    <div className="steps-tray-list">
                      {node.items.map((step) => {
                        if (step.kind === "plan") {
                          return (
                            <div
                              key={step.id}
                              style={{ fontSize: 11, color: "var(--text-dim)", background: "var(--bg-surface)", padding: "5px 7px", borderRadius: 5, whiteSpace: "pre-wrap" }}
                            >
                              {step.text}
                            </div>
                          );
                        }
                        if (step.kind === "thought") {
                          return (
                            <div key={step.id} className="agent-card">
                              <div className="agent-card-head" onClick={() => onToggleCollapse(step.id)}>
                                <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                                  {step.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                                  Thinking
                                </span>
                              </div>
                              {!step.collapsed && <div className="agent-card-body">{step.text}</div>}
                            </div>
                          );
                        }
                        return (
                          <div key={step.id} className="agent-card">
                            <div className="agent-card-head" onClick={() => onToggleCollapse(step.id)}>
                              <span style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                                {step.status === "completed" ? (
                                  <CheckCircle2 size={12} color="var(--green)" />
                                ) : (
                                  <Wrench size={12} color="var(--accent)" />
                                )}
                                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {step.title || "Tool Call"}
                                </span>
                              </span>
                              <span style={{ fontSize: 10, color: "var(--text-muted)" }}>{step.status || "running"}</span>
                            </div>
                            {!step.collapsed && (
                              <div className="agent-card-body">
                                {step.rawInput !== undefined && <div>{JSON.stringify(step.rawInput, null, 2)}</div>}
                                {step.rawOutput !== undefined && (
                                  <div style={{ marginTop: 6, color: "#a7f3d0" }}>
                                    {typeof step.rawOutput === "string"
                                      ? step.rawOutput
                                      : JSON.stringify(step.rawOutput, null, 2)}
                                  </div>
                                )}
                                {step.text && <div style={{ marginTop: 4 }}>{step.text}</div>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }

            const m = node.item;
            if (m.kind === "user") {
              const hasCp = Boolean(m.checkpointId && checkpointIdsWithFiles.has(m.checkpointId));
              const isMenuOpen = openCpMenuId === m.id;
              return (
                <div key={m.id} id={`msg-${m.id}`} style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
                  <div className="msg-user">{m.text}</div>
                  {m.checkpointId && (
                    <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}>
                      <button
                        className="checkpoint-btn"
                        onClick={() => setOpenCpMenuId(isMenuOpen ? null : m.id)}
                        title="Revert to this turn"
                      >
                        <RotateCcw size={10} /> Revert
                      </button>
                      {isMenuOpen && (
                        <>
                          <button
                            className="checkpoint-btn"
                            style={{ color: "var(--text-dim)" }}
                            onClick={() => {
                              setOpenCpMenuId(null);
                              onRestoreCheckpoint(m.checkpointId!, true);
                            }}
                          >
                            Chat Only
                          </button>
                          {hasCp && (
                            <button
                              className="checkpoint-btn"
                              style={{ color: "var(--amber)" }}
                              onClick={() => {
                                setOpenCpMenuId(null);
                                onRestoreCheckpoint(m.checkpointId!, false);
                              }}
                            >
                              Files + Chat
                            </button>
                          )}
                        </>
                      )}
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
            if (m.kind === "system") {
              return (
                <div
                  key={m.id}
                  style={{ fontSize: 11.5, color: "var(--text-muted)", background: "var(--bg-surface)", padding: "6px 8px", borderRadius: 6, whiteSpace: "pre-wrap" }}
                >
                  {m.text}
                </div>
              );
            }
            const html = marked.parse(m.text || "", { async: false }) as string;
            return <div key={m.id} className="msg-agent" dangerouslySetInnerHTML={{ __html: html }} />;
          })}

          {busy && (
            <div style={{ fontSize: 11.5, color: "#a78bfa", display: "flex", alignItems: "center", gap: 6 }}>
              <Sparkles size={12} /> Thinking...
            </div>
          )}
        </div>

        {selQuote && (
          <button
            className="scroll-bottom-fab"
            style={{ left: 12, right: "auto", bottom: 10, background: "var(--accent)", color: "#fff", borderColor: "var(--accent)" }}
            onClick={() => {
              const quoted = selQuote.split("\n").map((l) => `> ${l}`).join("\n");
              setInput((prev) => `${prev ? prev + "\n\n" : ""}${quoted}\n\n`);
              setSelQuote("");
              window.getSelection()?.removeAllRanges();
            }}
          >
            <Quote size={11} /> Quote
          </button>
        )}

        {showScrollTop && (
          <button
            className="scroll-bottom-fab"
            style={{ top: 10, bottom: "auto", right: 12 }}
            onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
          >
            <ArrowUp size={12} /> Top
          </button>
        )}

        {!nearBottom && (
          <button className="scroll-bottom-fab" onClick={jumpToBottom}>
            <ArrowDown size={12} /> Latest
          </button>
        )}
      </div>

      {/* Pinned Permission Dock (fixed outside scroll list) */}
      {activePerm && (
        <div className="perm-dock">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 600, color: "#fde68a" }}>
              <ShieldAlert size={14} /> Permission Required
              {permissions.length > 1 && (
                <span className="kbd" style={{ color: "#fde68a", borderColor: "rgba(251,191,36,0.45)" }}>
                  1 of {permissions.length}
                </span>
              )}
            </span>
            {permissions.length > 1 && (
              <button className="btn btn-success" style={{ padding: "2px 7px", fontSize: 10.5 }} onClick={onReplyAllPermissions}>
                Allow All ({permissions.length})
              </button>
            )}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text)" }}>
            {activePerm.toolCall?.title || "Agent requested tool execution."}
          </div>
          {activePerm.deniedByRule && (
            <div style={{ fontSize: 11, color: "var(--red)", fontWeight: 500 }}>
              Deny rule matched: {activePerm.deniedByRule}
            </div>
          )}
          {activePerm.toolCall?.rawInput !== undefined && (
            <div className="perm-dock-args">
              {typeof activePerm.toolCall.rawInput === "string"
                ? activePerm.toolCall.rawInput
                : JSON.stringify(activePerm.toolCall.rawInput, null, 2)}
            </div>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {(activePerm.options.length > 0
              ? activePerm.options
              : [
                  { optionId: "allow_once", name: "Allow Once" },
                  { optionId: "reject_once", name: "Reject" },
                ]
            ).map((opt) => (
              <button
                key={opt.optionId}
                className={`btn ${opt.optionId.includes("reject") || opt.optionId.includes("deny") ? "btn-danger" : "btn-primary"}`}
                style={{ fontSize: 11, padding: "4px 9px" }}
                onClick={() => onReplyPermission(activePerm.requestId, opt.optionId)}
              >
                {opt.name}
              </button>
            ))}
          </div>
        </div>
      )}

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

        {(contextChips.length > 0 || images.length > 0) && (
          <div className="chip-row">
            {contextChips.map((chip) => (
              <span key={chip.id} className="chip">
                {chip.label}
                <button onClick={() => onRemoveChip(chip.id)} style={{ display: "flex" }}>
                  <X size={11} />
                </button>
              </span>
            ))}
            {images.map((img) => (
              <span key={img.id} className="img-chip">
                <img src={img.dataUrl} alt={img.name} />
                <span style={{ maxWidth: 80, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {img.name}
                </span>
                <button onClick={() => setImages((p) => p.filter((x) => x.id !== img.id))} style={{ display: "flex" }}>
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            handlePickImages(e.target.files);
            e.target.value = "";
          }}
        />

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
            <button className="btn" style={{ padding: "2px 6px" }} title="Attach image" onClick={() => fileInputRef.current?.click()}>
              <ImageIcon size={12} />
            </button>
            <button className="btn" style={{ padding: "2px 6px" }} title="Voice dictation" onClick={handleVoice}>
              <Mic size={12} />
            </button>
          </div>
          {busy ? (
            <button className="btn btn-danger" style={{ padding: "4px 10px" }} onClick={onCancel}>
              <Square size={12} /> Stop
            </button>
          ) : (
            <button
              className="btn btn-primary"
              style={{ padding: "4px 10px" }}
              disabled={!connected || (!input.trim() && images.length === 0)}
              onClick={submit}
            >
              <Send size={12} /> Send
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
