import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";

export interface ThemedSelectOption {
  value: string;
  label: string;
  description?: string;
}

interface Props {
  value: string;
  options: ThemedSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  icon?: React.ReactNode;
  searchable?: boolean;
  align?: "left" | "right";
  style?: React.CSSProperties;
  title?: string;
}

export const ThemedSelect: React.FC<Props> = ({
  value,
  options,
  onChange,
  placeholder = "Select...",
  disabled = false,
  icon,
  searchable = false,
  align = "left",
  style,
  title,
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxHeight: number }>({
    top: 0,
    left: 8,
    width: 220,
    maxHeight: 280,
  });

  const showSearch = searchable || options.length > 8;

  const selected = useMemo(() => options.find((o) => o.value === value) || null, [options, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.description || "").toLowerCase().includes(q)
    );
  }, [options, query]);

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuWidth = Math.min(Math.max(rect.width, 210), Math.min(320, vw - 16));
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openAbove = spaceBelow < 200 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(300, openAbove ? spaceAbove : spaceBelow));
    const desiredLeft = align === "right" ? rect.right - menuWidth : rect.left;
    const left = Math.max(8, Math.min(desiredLeft, vw - menuWidth - 8));
    const estHeight = Math.min(maxHeight, options.length * 42 + (showSearch ? 44 : 12));
    const top = openAbove ? Math.max(8, rect.top - estHeight - 4) : rect.bottom + 4;
    setPos({ top, left, width: menuWidth, maxHeight });
  };

  useEffect(() => {
    if (!open) return;
    computePosition();
    setQuery("");
    const idx = options.findIndex((o) => o.value === value);
    setActiveIdx(idx >= 0 ? idx : 0);

    const onResize = () => computePosition();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, [open]);

  const pick = (val: string) => {
    onChange(val);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`themed-select-trigger ${open ? "open" : ""}`}
        style={style}
        title={title || selected?.label || placeholder}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) setOpen(false);
          if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="themed-select-label">
          {icon}
          <span className="themed-select-text">{selected ? selected.label : placeholder}</span>
        </span>
        <ChevronDown
          size={12}
          style={{
            flexShrink: 0,
            color: "var(--text-muted)",
            transform: open ? "rotate(180deg)" : "none",
            transition: "transform 0.14s ease",
          }}
        />
      </button>

      {open &&
        createPortal(
          <>
            <div className="themed-select-backdrop" onClick={() => setOpen(false)} />
            <div
              className="themed-select-menu"
              style={{
                top: pos.top,
                left: pos.left,
                width: pos.width,
                maxHeight: pos.maxHeight,
              }}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setOpen(false);
                } else if (e.key === "ArrowDown" && filtered.length > 0) {
                  e.preventDefault();
                  setActiveIdx((i) => (i + 1) % filtered.length);
                } else if (e.key === "ArrowUp" && filtered.length > 0) {
                  e.preventDefault();
                  setActiveIdx((i) => (i + filtered.length - 1) % filtered.length);
                } else if (e.key === "Enter" && filtered[activeIdx]) {
                  e.preventDefault();
                  pick(filtered[activeIdx].value);
                }
              }}
            >
              {showSearch && (
                <div className="themed-select-search">
                  <Search size={12} color="var(--text-muted)" />
                  <input
                    autoFocus
                    placeholder="Filter..."
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActiveIdx(0);
                    }}
                  />
                </div>
              )}
              <div className="themed-select-list">
                {filtered.length === 0 ? (
                  <div className="themed-select-empty">No matches</div>
                ) : (
                  filtered.map((opt, idx) => {
                    const isSelected = opt.value === value;
                    const isActive = idx === activeIdx;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        className={`themed-select-item ${isSelected ? "selected" : ""} ${isActive ? "active" : ""}`}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => pick(opt.value)}
                      >
                        <div className="themed-select-item-body">
                          <span className="themed-select-item-label">{opt.label}</span>
                          {opt.description && <span className="themed-select-desc">{opt.description}</span>}
                        </div>
                        {isSelected && <Check size={13} color="var(--accent)" style={{ flexShrink: 0 }} />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </>,
          document.body
        )}
    </>
  );
};
