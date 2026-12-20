import React, { useEffect, useState } from "react";
import { Check, Palette, Plus, RefreshCw, Save, Search, Shield, Terminal, Trash2, X } from "lucide-react";
import { bridgeApi, getBridgeConfig, saveBridgeConfig } from "../lib/bridge";
import { IDE_THEMES } from "../lib/themes";
import type { BridgeConnState, LayoutMode, NotificationPrefs, SecuritySettings } from "../types";

export type SettingsTab = "bridge" | "security" | "themes" | "editor" | "cli" | "usage";

interface Props {
  open: boolean;
  initialTab?: SettingsTab;
  connState: BridgeConnState;
  themeId: string;
  layoutMode: LayoutMode;
  fontSize: number;
  wordWrap: boolean;
  showTouchBar: boolean;
  yoloMode: boolean;
  rememberYolo: boolean;
  notifyPrefs: NotificationPrefs;
  onToggleYolo: (enabled: boolean) => void;
  onChangeRememberYolo: (v: boolean) => void;
  onChangeNotifyPrefs: (next: NotificationPrefs) => void;
  onChangeTheme: (id: string) => void;
  onChangeLayoutMode: (mode: LayoutMode) => void;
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
  layoutMode,
  fontSize,
  wordWrap,
  showTouchBar,
  yoloMode,
  rememberYolo,
  notifyPrefs,
  onToggleYolo,
  onChangeRememberYolo,
  onChangeNotifyPrefs,
  onChangeTheme,
  onChangeLayoutMode,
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
  const [sec, setSec] = useState<SecuritySettings>({
    enableTerminalSandbox: false,
    allowNonWorkspaceAccess: false,
    allow: [],
    deny: [],
    hooks: {},
  });
  const [newAllow, setNewAllow] = useState("");
  const [newDeny, setNewDeny] = useState("");
  const [rcOut, setRcOut] = useState("");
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
      bridgeApi.agySecurity().then((s) => setSec(s)).catch(() => {});
      bridgeApi.agyRemoteControl().then((r) => setRcOut(r.output)).catch(() => {});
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
          {(["bridge", "security", "themes", "editor", "cli", "usage"] as const).map((t) => (
            <button key={t} className={`term-tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
              {t === "themes" && <Palette size={11} />}
              {t === "security" && <Shield size={11} />}
              {t === "bridge"
                ? "Bridge"
                : t === "security"
                  ? "Security"
                  : t === "themes"
                    ? "Themes"
                    : t === "editor"
                      ? "Editor"
                      : t === "cli"
                        ? "CLI JSON"
                        : "Quota"}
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

          {tab === "security" && (
            <>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-dim)" }}>Interface Layout</div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  className={`btn ${layoutMode === "engineering" ? "btn-primary" : ""}`}
                  style={{ flex: 1 }}
                  onClick={() => onChangeLayoutMode("engineering")}
                >
                  Software Engineering
                </button>
                <button
                  className={`btn ${layoutMode === "knowledge" ? "btn-primary" : ""}`}
                  style={{ flex: 1 }}
                  onClick={() => onChangeLayoutMode("knowledge")}
                >
                  Knowledge Work
                </button>
              </div>

              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={sec.enableTerminalSandbox}
                  onChange={async (e) => {
                    const updated = await bridgeApi.agySaveSecurity({ enableTerminalSandbox: e.target.checked });
                    setSec(updated);
                  }}
                />
                Enable Terminal Sandbox
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={sec.allowNonWorkspaceAccess}
                  onChange={async (e) => {
                    const updated = await bridgeApi.agySaveSecurity({ allowNonWorkspaceAccess: e.target.checked });
                    setSec(updated);
                  }}
                />
                Allow Non-Workspace File Access
              </label>

              <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--amber)", marginTop: 4 }}>Guarded YOLO Mode</div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={yoloMode}
                  onChange={(e) => onToggleYolo(e.target.checked)}
                />
                Auto-approve all tools except Deny Rules below
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={rememberYolo}
                  onChange={(e) => onChangeRememberYolo(e.target.checked)}
                />
                Remember YOLO across app restarts (resets OFF by default)
              </label>

              <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--accent)", marginTop: 4 }}>Notifications</div>
              {android?.isAndroidApp() && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ fontSize: 11.5, color: android.hasNotificationPermission?.() ? "var(--green)" : "var(--amber)" }}>
                    Android permission: {android.hasNotificationPermission?.() ? "Granted" : "Not granted"}
                  </span>
                  {!android.hasNotificationPermission?.() && (
                    <button
                      className="btn btn-primary"
                      style={{ padding: "2px 8px", fontSize: 11 }}
                      onClick={() => android.requestNotificationPermission?.()}
                    >
                      Grant Permission
                    </button>
                  )}
                  <button
                    className="btn"
                    style={{ padding: "2px 8px", fontSize: 11 }}
                    onClick={() =>
                      android.showTaskNotification?.(
                        "antigravity_tasks",
                        "Antigravity IDE",
                        "Test notification delivered successfully.",
                        "test_notif"
                      )
                    }
                  >
                    Test Notification
                  </button>
                </div>
              )}
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={notifyPrefs.enabled}
                  onChange={(e) => onChangeNotifyPrefs({ ...notifyPrefs, enabled: e.target.checked })}
                />
                Enable Notifications
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={notifyPrefs.always}
                  onChange={(e) => onChangeNotifyPrefs({ ...notifyPrefs, always: e.target.checked })}
                />
                Notify even when app is open
              </label>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 12 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <input
                    type="checkbox"
                    checked={notifyPrefs.onComplete}
                    onChange={(e) => onChangeNotifyPrefs({ ...notifyPrefs, onComplete: e.target.checked })}
                  />
                  Completions
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <input
                    type="checkbox"
                    checked={notifyPrefs.onError}
                    onChange={(e) => onChangeNotifyPrefs({ ...notifyPrefs, onError: e.target.checked })}
                  />
                  Errors
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <input
                    type="checkbox"
                    checked={notifyPrefs.onPermission}
                    onChange={(e) => onChangeNotifyPrefs({ ...notifyPrefs, onPermission: e.target.checked })}
                  />
                  Permissions
                </label>
              </div>

              <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--green)" }}>Allow Rules ({sec.allow.length})</div>
              <div style={{ display: "flex", gap: 4 }}>
                <input className="input" placeholder="e.g. command(git)" value={newAllow} onChange={(e) => setNewAllow(e.target.value)} />
                <button
                  className="btn btn-primary"
                  onClick={async () => {
                    if (!newAllow.trim()) return;
                    const updated = await bridgeApi.agySaveSecurity({ allow: [...sec.allow, newAllow.trim()] });
                    setSec(updated);
                    setNewAllow("");
                  }}
                >
                  <Plus size={12} />
                </button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: 110, overflowY: "auto" }}>
                {sec.allow.map((rule, i) => (
                  <div key={`${rule}-${i}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11, fontFamily: "var(--font-mono)", background: "var(--bg-chrome)", padding: "3px 7px", borderRadius: 5 }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{rule}</span>
                    <button
                      onClick={async () => {
                        const updated = await bridgeApi.agySaveSecurity({ allow: sec.allow.filter((_, idx) => idx !== i) });
                        setSec(updated);
                      }}
                    >
                      <Trash2 size={11} color="var(--red)" />
                    </button>
                  </div>
                ))}
              </div>

              <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--red)" }}>Deny Rules ({sec.deny.length})</div>
              <div style={{ display: "flex", gap: 4 }}>
                <input className="input" placeholder="e.g. command(rm -rf)" value={newDeny} onChange={(e) => setNewDeny(e.target.value)} />
                <button
                  className="btn btn-danger"
                  onClick={async () => {
                    if (!newDeny.trim()) return;
                    const updated = await bridgeApi.agySaveSecurity({ deny: [...sec.deny, newDeny.trim()] });
                    setSec(updated);
                    setNewDeny("");
                  }}
                >
                  <Plus size={12} />
                </button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: 80, overflowY: "auto" }}>
                {sec.deny.map((rule, i) => (
                  <div key={`${rule}-${i}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11, fontFamily: "var(--font-mono)", background: "var(--bg-chrome)", padding: "3px 7px", borderRadius: 5 }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{rule}</span>
                    <button
                      onClick={async () => {
                        const updated = await bridgeApi.agySaveSecurity({ deny: sec.deny.filter((_, idx) => idx !== i) });
                        setSec(updated);
                      }}
                    >
                      <Trash2 size={11} color="var(--red)" />
                    </button>
                  </div>
                ))}
              </div>

              <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-dim)" }}>Remote Control (agy remote-control)</div>
              <div style={{ display: "flex", gap: 6 }}>
                <button className="btn" onClick={async () => setRcOut((await bridgeApi.agyRemoteControl("status")).output)}>Status</button>
                <button className="btn btn-success" onClick={async () => setRcOut((await bridgeApi.agyRemoteControl("start")).output)}>Start</button>
                <button className="btn btn-danger" onClick={async () => setRcOut((await bridgeApi.agyRemoteControl("stop")).output)}>Stop</button>
              </div>
              {rcOut && (
                <pre style={{ fontSize: 11, fontFamily: "var(--font-mono)", color: "var(--text-dim)", background: "var(--bg-code)", padding: 6, borderRadius: 6, whiteSpace: "pre-wrap" }}>
                  {rcOut}
                </pre>
              )}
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
