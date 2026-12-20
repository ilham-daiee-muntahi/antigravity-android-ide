import React, { useEffect, useState } from "react";
import { FileText, Plus, RefreshCw, Save, Server, Sparkles, Trash2 } from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import type { CustomizationsData } from "../types";

interface Props {
  workspace: string;
  connected: boolean;
  onOpenFile: (path: string) => void;
}

export const PluginsMcpPanel: React.FC<Props> = ({ workspace, connected, onOpenFile }) => {
  const [tab, setTab] = useState<"mcp" | "plugins" | "skills" | "hooks">("mcp");
  const [mcpRaw, setMcpRaw] = useState("");
  const [mcpServers, setMcpServers] = useState<Record<string, unknown>>({});
  const [plugins, setPlugins] = useState<{ name: string; enabled?: boolean; description?: string; version?: string }[]>([]);
  const [pluginRaw, setPluginRaw] = useState("");
  const [pluginTarget, setPluginTarget] = useState("");
  const [customs, setCustoms] = useState<CustomizationsData>({ skills: [], rules: [], hooks: {} });
  const [hooksRaw, setHooksRaw] = useState("{}");
  const [log, setLog] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!connected) return;
    try {
      const [m, p, c] = await Promise.all([
        bridgeApi.agyMcp(),
        bridgeApi.agyPlugins(),
        bridgeApi.agyCustomizations(workspace),
      ]);
      setMcpRaw(m.raw);
      setMcpServers(m.servers || {});
      setPlugins(Array.isArray(p.plugins) ? p.plugins : []);
      setPluginRaw(p.raw);
      setCustoms(c);
      setHooksRaw(JSON.stringify(c.hooks || {}, null, 2));
    } catch (err) {
      setLog((err as Error).message);
    }
  };

  useEffect(() => {
    load();
  }, [connected, workspace]);

  const mutateMcp = async (action: string, name: string) => {
    setBusy(true);
    try {
      const res = await bridgeApi.agyMcpMutate(action, [name]);
      setLog(res.output);
      await load();
    } catch (err) {
      setLog((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const mutatePlugin = async (action: string, target: string) => {
    if (!target.trim()) return;
    setBusy(true);
    try {
      const res = await bridgeApi.agyPluginMutate(action, target);
      setLog(res.output);
      if (action === "install") setPluginTarget("");
      await load();
    } catch (err) {
      setLog((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveHooks = async () => {
    setBusy(true);
    try {
      const parsed = JSON.parse(hooksRaw);
      await bridgeApi.agySaveSecurity({ hooks: parsed });
      setLog("Hooks saved to settings.json.");
    } catch (err) {
      setLog(`Invalid hooks JSON: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const createAgentsMd = async () => {
    const p = `${workspace.replace(/\/+$/, "")}/AGENTS.md`;
    await bridgeApi.writeFile(p, "# Project Rules\n\n- Keep changes minimal and tested.\n");
    await load();
    onOpenFile(p);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="panel-header">
        <span>Customizations</span>
        <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={load} title="Refresh">
          <RefreshCw size={13} />
        </button>
      </div>
      <div style={{ display: "flex", borderBottom: "1px solid var(--border)", padding: "4px 6px", gap: 3, overflowX: "auto" }}>
        <button className={`term-tab ${tab === "mcp" ? "active" : ""}`} onClick={() => setTab("mcp")}>MCP</button>
        <button className={`term-tab ${tab === "plugins" ? "active" : ""}`} onClick={() => setTab("plugins")}>Plugins</button>
        <button className={`term-tab ${tab === "skills" ? "active" : ""}`} onClick={() => setTab("skills")}>Skills/Rules</button>
        <button className={`term-tab ${tab === "hooks" ? "active" : ""}`} onClick={() => setTab("hooks")}>Hooks</button>
      </div>
      <div className="panel-scroll" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 8 }}>
        {!connected ? (
          <div className="empty-state">Bridge offline.</div>
        ) : tab === "mcp" ? (
          <>
            {Object.keys(mcpServers).length === 0 ? (
              <div style={{ fontSize: 11.5, color: "var(--text-muted)", whiteSpace: "pre-wrap" }}>{mcpRaw || "No MCP servers."}</div>
            ) : (
              Object.keys(mcpServers).map((name) => (
                <div key={name} className="agent-card" style={{ padding: 8, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <Server size={13} color="var(--accent)" />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button className="btn" style={{ padding: "2px 6px", fontSize: 11 }} disabled={busy} onClick={() => mutateMcp("enable", name)}>On</button>
                    <button className="btn" style={{ padding: "2px 6px", fontSize: 11 }} disabled={busy} onClick={() => mutateMcp("disable", name)}>Off</button>
                  </div>
                </div>
              ))
            )}
            <pre style={{ fontSize: 10.5, color: "var(--text-muted)", background: "var(--bg-code)", padding: 6, borderRadius: 6, overflow: "auto", whiteSpace: "pre-wrap" }}>
              {mcpRaw}
            </pre>
          </>
        ) : tab === "plugins" ? (
          <>
            <div style={{ display: "flex", gap: 4 }}>
              <input className="input" placeholder="plugin[@marketplace]" value={pluginTarget} onChange={(e) => setPluginTarget(e.target.value)} />
              <button className="btn btn-primary" disabled={busy || !pluginTarget.trim()} onClick={() => mutatePlugin("install", pluginTarget)}>
                <Plus size={13} />
              </button>
            </div>
            {plugins.length === 0 ? (
              <div style={{ fontSize: 11.5, color: "var(--text-muted)", whiteSpace: "pre-wrap" }}>
                {pluginRaw === "[]" ? "No plugins installed." : pluginRaw}
              </div>
            ) : (
              plugins.map((p) => (
                <div key={p.name} className="agent-card" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>{p.name}</strong>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button
                        className="btn"
                        style={{ padding: "2px 6px", fontSize: 11 }}
                        disabled={busy}
                        onClick={() => mutatePlugin(p.enabled === false ? "enable" : "disable", p.name)}
                      >
                        {p.enabled === false ? "Enable" : "Disable"}
                      </button>
                      <button className="icon-btn" style={{ width: 22, height: 22 }} disabled={busy} onClick={() => mutatePlugin("uninstall", p.name)}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  {p.description && <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{p.description}</span>}
                </div>
              ))
            )}
          </>
        ) : tab === "skills" ? (
          <>
            <button className="btn" style={{ alignSelf: "flex-start" }} onClick={createAgentsMd}>
              <Plus size={12} /> Create AGENTS.md
            </button>
            <div style={{ fontSize: 10.5, color: "var(--text-muted)", textTransform: "uppercase" }}>Rules ({customs.rules.length})</div>
            {customs.rules.map((r) => (
              <div key={r.path} className="tree-row" onClick={() => onOpenFile(r.path)}>
                <FileText size={13} color="var(--amber)" />
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
                <span className="kbd">{r.scope}</span>
              </div>
            ))}
            <div style={{ fontSize: 10.5, color: "var(--text-muted)", textTransform: "uppercase", marginTop: 4 }}>Skills ({customs.skills.length})</div>
            {customs.skills.map((s) => (
              <div key={s.path} className="tree-row" onClick={() => onOpenFile(s.path)}>
                <Sparkles size={13} color="var(--violet)" />
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</span>
                <span className="kbd">{s.scope}</span>
              </div>
            ))}
          </>
        ) : (
          <>
            <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Edit JSON hooks in settings.json:</div>
            <textarea
              className="textarea"
              rows={10}
              style={{ fontFamily: "var(--font-mono)", fontSize: 11.5 }}
              value={hooksRaw}
              onChange={(e) => setHooksRaw(e.target.value)}
            />
            <button className="btn btn-primary" disabled={busy} onClick={saveHooks}>
              <Save size={12} /> Save Hooks
            </button>
          </>
        )}
        {log && (
          <div style={{ fontSize: 11, color: "var(--text-dim)", background: "var(--bg-code)", padding: 6, borderRadius: 6, whiteSpace: "pre-wrap" }}>
            {log}
          </div>
        )}
      </div>
    </div>
  );
};
