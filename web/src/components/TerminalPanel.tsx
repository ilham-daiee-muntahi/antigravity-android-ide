import React, { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Activity, AlertTriangle, Plus, Play, Sparkles, TerminalSquare, X } from "lucide-react";
import { bridgeApi, wsBaseUrl } from "../lib/bridge";
import type { IdeTheme } from "../lib/themes";
import type { DiagnosticItem } from "../types";

interface TermSession {
  id: string;
  label: string;
  mode: "bash" | "agy";
}

interface Props {
  workspace: string;
  connected: boolean;
  theme: IdeTheme;
  onClose: () => void;
  onRegisterSender: (fn: (data: string) => void) => void;
  onJumpToProblem: (filePath: string, line: number, col: number) => void;
  onFixWithAgent: (prompt: string) => void;
  onProblemsCountChange: (count: number) => void;
}

const SinglePtyTerminal: React.FC<{
  mode: "bash" | "agy";
  workspace: string;
  connected: boolean;
  active: boolean;
  theme: IdeTheme;
  onRegisterSender?: (fn: (data: string) => void) => void;
}> = ({ mode, workspace, connected, active, theme, onRegisterSender }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<Terminal | null>(null);

  useEffect(() => {
    if (!hostRef.current) return;
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: "JetBrains Mono, Fira Code, ui-monospace, monospace",
      fontSize: 12,
      theme: {
        background: theme.termBg,
        foreground: theme.termFg,
        cursor: theme.termCursor,
        selectionBackground: theme.termSelection,
      },
    });
    termRef.current = term;
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostRef.current);
    try {
      fit.fit();
    } catch {}

    let ws: WebSocket | null = null;
    if (connected) {
      const { url, token } = wsBaseUrl();
      const qs = new URLSearchParams({
        mode,
        cwd: workspace,
        cols: String(term.cols || 80),
        rows: String(term.rows || 24),
      });
      if (token) qs.set("token", token);
      ws = new WebSocket(`${url}/ws/pty?${qs.toString()}`);
      wsRef.current = ws;

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.type === "output" && typeof msg.data === "string") {
            term.write(msg.data);
          } else if (msg.type === "exit") {
            term.writeln(`\r\n\x1b[33m[process exited with code ${msg.code}]\x1b[0m`);
          }
        } catch {}
      };
      ws.onerror = () => term.writeln("\r\n\x1b[31m[PTY connection error]\x1b[0m");
      ws.onclose = () => {};

      term.onData((data) => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "input", data }));
        }
      });
    } else {
      term.writeln("\x1b[33mBridge disconnected. Start Termux bridge to open shell.\x1b[0m");
    }

    const onResize = () => {
      try {
        fit.fit();
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
        }
      } catch {}
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(hostRef.current);

    return () => {
      ro.disconnect();
      ws?.close();
      wsRef.current = null;
      termRef.current = null;
      term.dispose();
    };
  }, [mode, workspace, connected]);

  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = {
        background: theme.termBg,
        foreground: theme.termFg,
        cursor: theme.termCursor,
        selectionBackground: theme.termSelection,
      };
    }
  }, [theme.id]);

  useEffect(() => {
    if (active && onRegisterSender) {
      onRegisterSender((data: string) => {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "input", data }));
        }
      });
    }
  }, [active, onRegisterSender]);

  return (
    <div
      ref={hostRef}
      style={{
        display: active ? "block" : "none",
        width: "100%",
        height: "100%",
      }}
    />
  );
};

export const TerminalPanel: React.FC<Props> = ({
  workspace,
  connected,
  theme,
  onClose,
  onRegisterSender,
  onJumpToProblem,
  onFixWithAgent,
  onProblemsCountChange,
}) => {
  const [sessions, setSessions] = useState<TermSession[]>([
    { id: "bash-1", label: "bash", mode: "bash" },
    { id: "agy-1", label: "agy TUI", mode: "agy" },
  ]);
  const [activeId, setActiveId] = useState<string>("bash-1");
  const [usageText, setUsageText] = useState<string>("");
  const [problemCmd, setProblemCmd] = useState<string>("");
  const [problems, setProblems] = useState<DiagnosticItem[]>([]);
  const [problemsRaw, setProblemsRaw] = useState<string>("");
  const [problemsBusy, setProblemsBusy] = useState(false);

  const runProblems = async () => {
    if (!connected) return;
    setProblemsBusy(true);
    setProblemsRaw("");
    try {
      const res = await bridgeApi.problemsCheck(workspace, problemCmd.trim() || undefined);
      setProblems(res.diagnostics || []);
      setProblemsRaw(res.raw || (res.exitCode === 0 ? `✓ ${res.command} passed (0 issues)` : `Exit ${res.exitCode}`));
      onProblemsCountChange((res.diagnostics || []).length);
    } catch (err) {
      setProblemsRaw((err as Error).message);
    } finally {
      setProblemsBusy(false);
    }
  };

  const addSession = (mode: "bash" | "agy") => {
    const id = `${mode}-${Date.now()}`;
    setSessions((prev) => [...prev, { id, label: mode === "agy" ? "agy TUI" : "bash", mode }]);
    setActiveId(id);
  };

  const closeSession = (id: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeId === id && next.length > 0) setActiveId(next[0].id);
      return next;
    });
  };

  const openUsage = async () => {
    setActiveId("__usage__");
    setUsageText("Fetching quota...");
    try {
      const res = await bridgeApi.agyUsage();
      setUsageText(res.raw || "No quota info.");
    } catch (err) {
      setUsageText((err as Error).message);
    }
  };

  return (
    <section className="terminal-panel">
      <div className="term-tabs">
        <div className="term-tab-list">
          {sessions.map((s) => (
            <button
              key={s.id}
              className={`term-tab ${activeId === s.id ? "active" : ""}`}
              onClick={() => setActiveId(s.id)}
            >
              {s.mode === "agy" ? <Sparkles size={11} color="#a78bfa" /> : <TerminalSquare size={11} />}
              <span>{s.label}</span>
              {sessions.length > 1 && (
                <X
                  size={11}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeSession(s.id);
                  }}
                />
              )}
            </button>
          ))}
          <button className={`term-tab ${activeId === "__problems__" ? "active" : ""}`} onClick={() => setActiveId("__problems__")}>
            <AlertTriangle size={11} color={problems.length > 0 ? "var(--amber)" : "var(--text-muted)"} /> Problems
            {problems.length > 0 ? ` (${problems.length})` : ""}
          </button>
          <button className={`term-tab ${activeId === "__usage__" ? "active" : ""}`} onClick={openUsage}>
            <Activity size={11} color="var(--green)" /> Quota
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
          <button className="btn" style={{ padding: "2px 6px", fontSize: 10.5 }} onClick={() => addSession("bash")}>
            <Plus size={11} /> bash
          </button>
          <button className="btn" style={{ padding: "2px 6px", fontSize: 10.5 }} onClick={() => addSession("agy")}>
            <Plus size={11} /> agy
          </button>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={onClose} title="Hide Terminal (Ctrl+`)">
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="term-body">
        {sessions.map((s) => (
          <SinglePtyTerminal
            key={s.id}
            mode={s.mode}
            workspace={workspace}
            connected={connected}
            active={activeId === s.id}
            theme={theme}
            onRegisterSender={activeId === s.id ? onRegisterSender : undefined}
          />
        ))}
        {activeId === "__problems__" && (
          <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}>
            <div style={{ display: "flex", gap: 6, padding: "4px 6px", borderBottom: "1px solid var(--border)" }}>
              <input
                className="input"
                style={{ padding: "3px 7px", fontSize: 11.5 }}
                placeholder="Auto-detect checker (or enter command, e.g. tsc --noEmit)"
                value={problemCmd}
                onChange={(e) => setProblemCmd(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && runProblems()}
              />
              <button className="btn btn-primary" style={{ padding: "3px 9px", fontSize: 11 }} disabled={!connected || problemsBusy} onClick={runProblems}>
                <Play size={11} /> {problemsBusy ? "..." : "Check"}
              </button>
              {problems.length > 0 && (
                <button
                  className="btn"
                  style={{ padding: "3px 8px", fontSize: 11 }}
                  onClick={() =>
                    onFixWithAgent(
                      `Fix these diagnostics in ${workspace}:\n` +
                        problems
                          .slice(0, 15)
                          .map((p) => `- ${p.file}:${p.line}:${p.col} [${p.severity}] ${p.message}`)
                          .join("\n")
                    )
                  }
                >
                  <Sparkles size={11} /> Fix All
                </button>
              )}
            </div>
            <div style={{ flex: 1, overflowY: "auto" }}>
              {problems.length === 0 ? (
                <pre style={{ padding: 10, fontFamily: "var(--font-mono)", fontSize: 11.5, color: "var(--text-dim)", whiteSpace: "pre-wrap" }}>
                  {problemsRaw || "Tap Check to run workspace diagnostics (tsc / cargo / go vet / python)."}
                </pre>
              ) : (
                problems.map((p, idx) => (
                  <div
                    key={`${p.absPath}-${p.line}-${idx}`}
                    className="problem-row"
                    onClick={() => onJumpToProblem(p.absPath, p.line, p.col)}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ color: p.severity === "error" ? "var(--red)" : "var(--amber)", fontWeight: 500 }}>
                        {p.code ? `[${p.code}] ` : ""}
                        {p.message}
                      </div>
                      <div style={{ fontSize: 10.5, color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                        {p.file}:{p.line}:{p.col}
                      </div>
                    </div>
                    <button
                      className="btn"
                      style={{ padding: "2px 6px", fontSize: 10.5, flexShrink: 0 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onFixWithAgent(`Fix this error in ${p.absPath} at line ${p.line}, col ${p.col}: ${p.message}`);
                      }}
                    >
                      <Sparkles size={10} /> Fix
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
        {activeId === "__usage__" && (
          <pre style={{ padding: 10, fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-dim)", whiteSpace: "pre-wrap", height: "100%", overflow: "auto" }}>
            {usageText}
          </pre>
        )}
      </div>
    </section>
  );
};
