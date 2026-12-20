import React, { useMemo, useState } from "react";
import { Braces, Hash } from "lucide-react";

interface GoToLineProps {
  open: boolean;
  onClose: () => void;
  onGo: (line: number) => void;
}

export const GoToLineModal: React.FC<GoToLineProps> = ({ open, onClose, onGo }) => {
  const [val, setVal] = useState("");
  if (!open) return null;

  const submit = () => {
    const n = parseInt(val.trim(), 10);
    if (Number.isFinite(n) && n >= 1) {
      onGo(n);
      setVal("");
      onClose();
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" style={{ maxWidth: 360 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px" }}>
          <Hash size={15} color="var(--accent)" />
          <input
            className="input"
            autoFocus
            type="number"
            min={1}
            placeholder="Go to line number..."
            value={val}
            onChange={(e) => setVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
              if (e.key === "Escape") onClose();
            }}
          />
          <button className="btn btn-primary" onClick={submit}>
            Go
          </button>
        </div>
      </div>
    </div>
  );
};

interface SymbolItem {
  name: string;
  kind: string;
  line: number;
}

function extractSymbols(code: string, filePath: string): SymbolItem[] {
  const lines = code.split(/\r?\n/);
  const ext = filePath.split(".").pop()?.toLowerCase() || "";
  const items: SymbolItem[] = [];

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (ext === "md" || ext === "markdown") {
      const m = l.match(/^(#{1,4})\s+(.+)$/);
      if (m) items.push({ name: m[2].trim(), kind: `H${m[1].length}`, line: i + 1 });
      continue;
    }

    let m = l.match(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/);
    if (m) { items.push({ name: m[1], kind: "fn", line: i + 1 }); continue; }

    m = l.match(/^\s*(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/);
    if (m) { items.push({ name: m[1], kind: "fn", line: i + 1 }); continue; }

    m = l.match(/^\s*(?:export\s+)?(?:abstract\s+)?(?:data\s+)?(?:class|interface|type|enum|struct|trait)\s+([A-Za-z_$][\w$]*)/);
    if (m) { items.push({ name: m[1], kind: "type", line: i + 1 }); continue; }

    m = l.match(/^\s*(?:public|private|protected|internal|override|\s)*(?:fun|def|fn)\s+([A-Za-z_][\w]*)/);
    if (m) { items.push({ name: m[1], kind: "fn", line: i + 1 }); continue; }
  }
  return items;
}

interface OutlineProps {
  open: boolean;
  filePath: string;
  content: string;
  onClose: () => void;
  onGo: (line: number) => void;
}

export const SymbolOutlineModal: React.FC<OutlineProps> = ({ open, filePath, content, onClose, onGo }) => {
  const [query, setQuery] = useState("");
  const symbols = useMemo(() => (open ? extractSymbols(content, filePath) : []), [open, content, filePath]);
  const filtered = symbols.filter((s) => !query || s.name.toLowerCase().includes(query.toLowerCase()));

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
          <Braces size={15} color="var(--accent)" />
          <input
            className="input"
            autoFocus
            style={{ border: "none", background: "transparent", padding: 0 }}
            placeholder="Filter symbols in active file..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter" && filtered[0]) {
                onGo(filtered[0].line);
                onClose();
              }
            }}
          />
        </div>
        <div style={{ overflowY: "auto", maxHeight: "50vh" }}>
          {filtered.length === 0 ? (
            <div className="empty-state">No symbols found.</div>
          ) : (
            filtered.map((s, idx) => (
              <div
                key={`${s.name}-${s.line}-${idx}`}
                className="ac-item"
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
                onClick={() => {
                  onGo(s.line);
                  onClose();
                }}
              >
                <span className="ac-item-title">
                  <span style={{ color: "var(--violet)", marginRight: 6, fontSize: 10.5 }}>{s.kind}</span>
                  {s.name}
                </span>
                <span className="kbd">:{s.line}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
