import React, { useEffect, useState } from "react";
import { Clock, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import type { AutomationItem } from "../types";

interface Props {
  workspace: string;
  connected: boolean;
  defaultModel: string;
}

export const AutomationsPanel: React.FC<Props> = ({ workspace, connected, defaultModel }) => {
  const [items, setItems] = useState<AutomationItem[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const load = async () => {
    if (!connected) return;
    try {
      const res = await bridgeApi.automationsList();
      setItems(res.items || []);
    } catch (err) {
      setNote((err as Error).message);
    }
  };

  useEffect(() => {
    load();
  }, [connected]);

  const handleCreate = async () => {
    if (!prompt.trim()) return;
    try {
      await bridgeApi.automationsCreate({
        name: name.trim() || "Scheduled task",
        prompt: prompt.trim(),
        cwd: workspace,
        model: defaultModel || "gemini-4-hydrogen-medium",
        intervalMinutes,
      });
      setName("");
      setPrompt("");
      setShowNew(false);
      await load();
    } catch (err) {
      setNote((err as Error).message);
    }
  };

  const handleRun = async (id: string) => {
    setBusyId(id);
    try {
      await bridgeApi.automationsRun(id);
      await load();
      setExpandedId(id);
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="panel-header">
        <span>Automations</span>
        <div style={{ display: "flex", gap: 2 }}>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setShowNew((v) => !v)} title="New Automation">
            <Plus size={13} />
          </button>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={load} title="Refresh">
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      <div className="panel-scroll" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 8 }}>
        {!connected ? (
          <div className="empty-state">Bridge offline.</div>
        ) : (
          <>
            {showNew && (
              <div className="agent-card" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                <input className="input" placeholder="Automation name" value={name} onChange={(e) => setName(e.target.value)} />
                <textarea className="textarea" rows={3} placeholder="Prompt to run on schedule..." value={prompt} onChange={(e) => setPrompt(e.target.value)} />
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "var(--text-dim)" }}>
                  <span>Every</span>
                  <input
                    className="input"
                    type="number"
                    min={5}
                    style={{ width: 68, padding: "3px 6px" }}
                    value={intervalMinutes}
                    onChange={(e) => setIntervalMinutes(Math.max(5, Number(e.target.value || 60)))}
                  />
                  <span>min</span>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="btn btn-primary" style={{ flex: 1 }} onClick={handleCreate} disabled={!prompt.trim()}>
                    Save
                  </button>
                  <button className="btn" onClick={() => setShowNew(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {note && <div style={{ fontSize: 11, color: "var(--amber)" }}>{note}</div>}

            {items.length === 0 ? (
              <div className="empty-state" style={{ fontSize: 12 }}>
                <Clock size={22} color="var(--text-muted)" />
                <div>No scheduled automations.</div>
                <button className="btn btn-primary" onClick={() => setShowNew(true)}>
                  <Plus size={12} /> Create Automation
                </button>
              </div>
            ) : (
              items.map((it) => (
                <div key={it.id} className="agent-card" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <span style={{ fontWeight: 600, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {it.name}
                    </span>
                    <input
                      type="checkbox"
                      checked={it.enabled}
                      onChange={(e) => bridgeApi.automationsUpdate(it.id, { enabled: e.target.checked }).then(load)}
                      title="Enabled"
                    />
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    Every {it.intervalMinutes}m · {it.lastStatus}
                    {it.lastRunAt ? ` · ${new Date(it.lastRunAt).toLocaleTimeString()}` : ""}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {it.prompt}
                  </div>
                  <div style={{ display: "flex", gap: 5 }}>
                    <button
                      className="btn btn-primary"
                      style={{ padding: "2px 7px", fontSize: 11 }}
                      disabled={busyId === it.id || it.isRunning}
                      onClick={() => handleRun(it.id)}
                    >
                      <Play size={10} /> {busyId === it.id || it.isRunning ? "Running" : "Run Now"}
                    </button>
                    {it.lastOutput && (
                      <button
                        className="btn"
                        style={{ padding: "2px 7px", fontSize: 11 }}
                        onClick={() => setExpandedId((cur) => (cur === it.id ? null : it.id))}
                      >
                        Output
                      </button>
                    )}
                    <button
                      className="icon-btn"
                      style={{ width: 22, height: 22, marginLeft: "auto" }}
                      onClick={() => bridgeApi.automationsDelete(it.id).then(load)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  {expandedId === it.id && it.lastOutput && (
                    <div className="agent-card-body" style={{ maxHeight: 160 }}>
                      {it.lastOutput}
                    </div>
                  )}
                </div>
              ))
            )}
          </>
        )}
      </div>
    </div>
  );
};
