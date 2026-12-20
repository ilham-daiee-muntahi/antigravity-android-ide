import React, { useEffect, useState } from "react";
import { RefreshCw, Save, Terminal, X } from "lucide-react";
import { bridgeApi, getBridgeConfig, saveBridgeConfig } from "../lib/bridge";
import type { BridgeConnState } from "../types";

interface Props {
  open: boolean;
  connState: BridgeConnState;
  fontSize: number;
  wordWrap: boolean;
  showTouchBar: boolean;
  onChangeFontSize: (n: number) => void;
  onChangeWordWrap: (v: boolean) => void;
  onChangeShowTouchBar: (v: boolean) => void;
  onReconnect: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<Props> = ({
  open,
  connState,
  fontSize,
  wordWrap,
  showTouchBar,
  onChangeFontSize,
  onChangeWordWrap,
  onChangeShowTouchBar,
  onReconnect,
  onClose,
}) => {
  const [tab, setTab] = useState<"bridge" | "editor" | "cli" | "usage">("bridge");
  const [port, setPort] = useState(4490);
  const [token, setToken] = useState("");
  const [settingsRaw, setSettingsRaw] = useState("");
  const [settingsPath, setSettingsPath] = useState("");
  const [usageRaw, setUsageRaw] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open) return;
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
  }, [open, connState]);

  if (!open) return null;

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

        <div style={{ display: "flex", gap: 4, padding: "6px 10px", borderBottom: "1px solid var(--border)" }}>
          {(["bridge", "editor", "cli", "usage"] as const).map((t) => (
            <button key={t} className={`term-tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
              {t === "bridge" ? "Termux Bridge" : t === "editor" ? "Editor" : t === "cli" ? "CLI JSON" : "Quota & Usage"}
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
