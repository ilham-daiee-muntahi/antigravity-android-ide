import React, { useEffect, useState } from "react";
import { Check, Palette, RefreshCw, Save, Search, Terminal, X } from "lucide-react";
import { bridgeApi, getBridgeConfig, saveBridgeConfig } from "../lib/bridge";
import { IDE_THEMES } from "../lib/themes";
import type { BridgeConnState } from "../types";

export type SettingsTab = "bridge" | "themes" | "editor" | "cli" | "usage";

interface Props {
  open: boolean;
  initialTab?: SettingsTab;
  connState: BridgeConnState;
  themeId: string;
  fontSize: number;
  wordWrap: boolean;
  showTouchBar: boolean;
  onChangeTheme: (id: string) => void;
  onChangeFontSize: (n: number) => void;
  onChangeWordWrap: (v: boolean) => void;
  onChangeShowTouchBar: (v: boolean) => void;
  onReconnect: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<Props> = ({
  open,
  initialTab = "bridge",
  connState,
  themeId,
  fontSize,
  wordWrap,
  showTouchBar,
  onChangeTheme,
  onChangeFontSize,
  onChangeWordWrap,
  onChangeShowTouchBar,
  onReconnect,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [themeQuery, setThemeQuery] = useState("");
  const [themeFilter, setThemeFilter] = useState<"all" | "dark" | "light">("all");
  const [port, setPort] = useState(4490);
  const [token, setToken] = useState("");
  const [settingsRaw, setSettingsRaw] = useState("");
  const [settingsPath, setSettingsPath] = useState("");
  const [usageRaw, setUsageRaw] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    const cfg = getBridgeConfig();
    setPort(cfg.port);
    setToken(cfg.token);
    setNote("");
    if (connState === "connected") {
      bridgeApi.agySettings().then((s) => {
        setSettingsRaw(s.raw);
        setSettingsPath(s.path);
      }).catch(() => {});
      bridgeApi.agyUsage().then((u) => setUsageRaw(u.raw)).catch(() => {});
    }
  }, [open, connState, initialTab]);

  if (!open) return null;

  const filteredThemes = IDE_THEMES.filter((t) => {
    if (themeFilter !== "all" && t.kind !== themeFilter) return false;
    const q = themeQuery.trim().toLowerCase();
    return !q || t.name.toLowerCase().includes(q) || t.author.toLowerCase().includes(q);
  });

  const android = window.AndroidBridge;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" style={{ maxHeight: "82vh" }} onClick={(e) => e.stopPropagation()}>
        <div className="panel-header" style={{ padding: "0 12px" }}>
          <span>Settings</span>
          <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div style={{ display: "flex", gap: 4, padding: "6px 10px", borderBottom: "1px solid var(--border)", overflowX: "auto" }}>
          {(["bridge", "themes", "editor", "cli", "usage"] as const).map((t) => (
            <button key={t} className={`term-tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
              {t === "themes" && <Palette size={11} />}
              {t === "bridge" ? "Bridge" : t === "themes" ? "Themes" : t === "editor" ? "Editor" : t === "cli" ? "CLI JSON" : "Quota"}
            </button>
          ))}
        </div>

        <div className="panel-scroll" style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          {tab === "bridge" && (
            <>
              <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
                Status: <strong style={{ color: connState === "connected" ? "var(--green)" : "var(--amber)" }}>{connState}</strong>
              </div>
              <label style={{ fontSize: 12, color: "var(--text-dim)" }}>
                Bridge Port
                <input className="input" type="number" value={port} onChange={(e) => setPort(Number(e.target.value))} />
              </label>
              <label style={{ fontSize: 12, color: "var(--text-dim)" }}>
                Auth Token (optional)
                <input className="input" value={token} onChange={(e) => setToken(e.target.value)} />
              </label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    saveBridgeConfig(port, token);
                    setNote("Saved config. Reconnecting...");
                    onReconnect();
                  }}
                >
                  <Save size={12} /> Save & Reconnect
                </button>
                {android?.isAndroidApp() && (
                  <>
                    <button
                      className="btn"
                      onClick={() => {
                        const res = android.wakeTermuxAndStart(port, token);
                        setNote(`Wake Termux: ${res}`);
                      }}
                    >
                      <Terminal size={12} /> Wake Termux & Start
                    </button>
                    <button
                      className="btn"
                      onClick={() => {
                        const res = android.installTermuxBridge(port, token);
                        setNote(`Install Bridge: ${res}`);
                      }}
                    >
                      Install / Update Bridge
                    </button>
                    <button className="btn" onClick={() => android.openTermux()}>
                      Open Termux
                    </button>
                  </>
                )}
              </div>
              {note && <div style={{ fontSize: 11.5, color: "var(--amber)" }}>{note}</div>}
            </>
          )}

          {tab === "themes" && (
            <>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 140, background: "var(--bg-chrome)", border: "1px solid var(--border)", borderRadius: 6, padding: "4px 8px" }}>
                  <Search size={12} color="var(--text-muted)" />
                  <input
                    style={{ background: "transparent", border: "none", width: "100%", fontSize: 12, color: "var(--text)" }}
                    placeholder="Filter 20 VS Code themes..."
                    value={themeQuery}
                    onChange={(e) => setThemeQuery(e.target.value)}
                  />
                </div>
                <div style={{ display: "flex", gap: 3 }}>
                  {(["all", "dark", "light"] as const).map((k) => (
                    <button
                      key={k}
                      className={`term-tab ${themeFilter === k ? "active" : ""}`}
                      onClick={() => setThemeFilter(k)}
                      style={{ textTransform: "capitalize" }}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>

              <div className="theme-grid">
                {filteredThemes.map((th) => {
                  const active = th.id === themeId;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      className={`theme-card ${active ? "active" : ""}`}
                      onClick={() => onChangeTheme(th.id)}
                    >
                      <div className="theme-card-head">
                        <span className="theme-card-name">{th.name}</span>
                        {active ? <Check size={12} color="var(--accent)" /> : <span className="theme-card-kind">{th.kind}</span>}
                      </div>
                      <div className="theme-swatches">
                        <span className="theme-dot" style={{ background: th.bgEditor }} />
                        <span className="theme-dot" style={{ background: th.bgPanel }} />
                        <span className="theme-dot" style={{ background: th.accent }} />
                        <span className="theme-dot" style={{ background: th.keyword }} />
                        <span className="theme-dot" style={{ background: th.string }} />
                      </div>
                      <div style={{ fontSize: 10, color: "var(--text-muted)" }}>{th.author}</div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {tab === "editor" && (
            <>
              <label style={{ fontSize: 12, color: "var(--text-dim)" }}>
                Editor Font Size ({fontSize}px)
                <input
                  type="range"
                  min={10}
                  max={22}
                  value={fontSize}
                  onChange={(e) => onChangeFontSize(Number(e.target.value))}
                  style={{ width: "100%", marginTop: 4 }}
                />
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                <input type="checkbox" checked={wordWrap} onChange={(e) => onChangeWordWrap(e.target.checked)} />
                Word Wrap
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                <input type="checkbox" checked={showTouchBar} onChange={(e) => onChangeShowTouchBar(e.target.checked)} />
                Show Touch Shortcut Bar
              </label>
            </>
          )}

          {tab === "cli" && (
            <>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{settingsPath || "~/.gemini/antigravity-cli/settings.json"}</div>
              <textarea
                className="textarea"
                rows={12}
                style={{ fontFamily: "var(--font-mono)", fontSize: 11.5 }}
                value={settingsRaw}
                onChange={(e) => setSettingsRaw(e.target.value)}
              />
              <button
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    await bridgeApi.agySaveSettings(settingsRaw);
                    setNote("settings.json saved.");
                  } catch (err) {
                    setNote(`Invalid JSON / error: ${(err as Error).message}`);
                  }
                }}
              >
                <Save size={12} /> Save settings.json
              </button>
              {note && <div style={{ fontSize: 11.5, color: "var(--amber)" }}>{note}</div>}
            </>
          )}

          {tab === "usage" && (
            <>
              <button
                className="btn"
                style={{ alignSelf: "flex-start" }}
                onClick={async () => {
                  setUsageRaw("Fetching...");
                  try {
                    setUsageRaw((await bridgeApi.agyUsage()).raw);
                  } catch (err) {
                    setUsageRaw((err as Error).message);
                  }
                }}
              >
                <RefreshCw size={12} /> Refresh Quota
              </button>
              <pre style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-dim)", whiteSpace: "pre-wrap" }}>
                {usageRaw || "Connect bridge to load quota."}
              </pre>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
