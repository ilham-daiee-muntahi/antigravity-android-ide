import React, { useEffect, useState } from "react";
import { Plus, RefreshCw, Server, Trash2 } from "lucide-react";
import { bridgeApi } from "../lib/bridge";

interface Props {
  connected: boolean;
}

export const PluginsMcpPanel: React.FC<Props> = ({ connected }) => {
  const [tab, setTab] = useState<"mcp" | "plugins">("mcp");
  const [mcpRaw, setMcpRaw] = useState("");
  const [mcpServers, setMcpServers] = useState<Record<string, unknown>>({});
  const [plugins, setPlugins] = useState<{ name: string; enabled?: boolean; description?: string; version?: string }[]>([]);
  const [pluginRaw, setPluginRaw] = useState("");
  const [pluginTarget, setPluginTarget] = useState("");
  const [log, setLog] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!connected) return;
    try {
      const [m, p] = await Promise.all([bridgeApi.agyMcp(), bridgeApi.agyPlugins()]);
      setMcpRaw(m.raw);
      setMcpServers(m.servers || {});
      setPlugins(Array.isArray(p.plugins) ? p.plugins : []);
      setPluginRaw(p.raw);
    } catch (err) {
      setLog((err as Error).message);
    }
  };

  useEffect(() => {
    load();
  }, [connected]);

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

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="panel-header">
        <span>Plugins & MCP</span>
        <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={load} title="Refresh">
          <RefreshCw size={13} />
        </button>
      </div>
      <div style={{ display: "flex", borderBottom: "1px solid var(--border)", padding: "4px 8px", gap: 4 }}>
        <button className={`term-tab ${tab === "mcp" ? "active" : ""}`} onClick={() => setTab("mcp")}>
          MCP Servers
        </button>
        <button className={`term-tab ${tab === "plugins" ? "active" : ""}`} onClick={() => setTab("plugins")}>
          Plugins
        </button>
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
                    <button className="btn" style={{ padding: "2px 6px", fontSize: 11 }} disabled={busy} onClick={() => mutateMcp("enable", name)}>
                      On
                    </button>
                    <button className="btn" style={{ padding: "2px 6px", fontSize: 11 }} disabled={busy} onClick={() => mutateMcp("disable", name)}>
                      Off
                    </button>
                  </div>
                </div>
              ))
            )}
            <pre style={{ fontSize: 10.5, color: "var(--text-muted)", background: "var(--bg-chrome)", padding: 6, borderRadius: 6, overflow: "auto", whiteSpace: "pre-wrap" }}>
              {mcpRaw}
            </pre>
          </>
        ) : (
          <>
            <div style={{ display: "flex", gap: 4 }}>
              <input
                className="input"
                placeholder="plugin[@marketplace]"
                value={pluginTarget}
                onChange={(e) => setPluginTarget(e.target.value)}
              />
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
                      <button
                        className="icon-btn"
                        style={{ width: 22, height: 22 }}
                        disabled={busy}
                        onClick={() => mutatePlugin("uninstall", p.name)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  {p.description && <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{p.description}</span>}
                </div>
              ))
            )}
          </>
        )}
        {log && (
          <div style={{ fontSize: 11, color: "var(--text-dim)", background: "var(--bg-chrome)", padding: 6, borderRadius: 6, whiteSpace: "pre-wrap" }}>
            {log}
          </div>
        )}
      </div>
    </div>
  );
};
