import React, { useState } from "react";
import { ChevronDown, ChevronRight, Replace, Search } from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import type { SearchFileGroup } from "../types";

interface Props {
  workspace: string;
  connected: boolean;
  onJumpToMatch: (filePath: string, line: number, col: number) => void;
  onFilesReplaced: (paths: string[]) => void;
}

export const SearchPanel: React.FC<Props> = ({ workspace, connected, onJumpToMatch, onFilesReplaced }) => {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [isRegex, setIsRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [includeGlob, setIncludeGlob] = useState("");
  const [results, setResults] = useState<SearchFileGroup[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const runSearch = async () => {
    if (!connected || !query) return;
    setBusy(true);
    setNote("");
    try {
      const res = await bridgeApi.searchWorkspace({
        root: workspace,
        query,
        isRegex,
        caseSensitive,
        includeGlob: includeGlob.trim() || undefined,
      });
      setResults(res.files || []);
      setTotalMatches(res.totalMatches || 0);
      setNote(`${res.totalMatches} matches in ${res.files.length} files (${res.engine})`);
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const runReplace = async (filePaths?: string[]) => {
    if (!connected || !query) return;
    const targetDesc = filePaths?.length ? filePaths[0].split("/").pop() : `${results.length} files`;
    if (!window.confirm(`Replace "${query}" with "${replacement}" in ${targetDesc}?`)) return;
    setBusy(true);
    try {
      const res = await bridgeApi.replaceWorkspace({
        root: workspace,
        query,
        replacement,
        isRegex,
        caseSensitive,
        filePaths,
      });
      setNote(`Replaced ${res.totalReplacements} in ${res.replacedFiles} files`);
      onFilesReplaced(res.updatedPaths || []);
      await runSearch();
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="panel-header">
        <span>Search</span>
        <span style={{ fontSize: 10, color: "var(--text-muted)", fontWeight: 400 }}>{totalMatches}</span>
      </div>

      <div style={{ padding: 8, borderBottom: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", gap: 4 }}>
          <input
            className="input"
            placeholder="Search across workspace..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runSearch()}
          />
          <button className="btn btn-primary" style={{ padding: "0 8px" }} disabled={!connected || busy || !query} onClick={runSearch}>
            <Search size={13} />
          </button>
        </div>

        <div style={{ display: "flex", gap: 4 }}>
          <input
            className="input"
            placeholder="Replace with..."
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
          />
          <button
            className="btn"
            style={{ padding: "0 8px" }}
            title="Replace All"
            disabled={!connected || busy || results.length === 0}
            onClick={() => runReplace()}
          >
            <Replace size={13} />
          </button>
        </div>

        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <button
            className={`touch-key ${caseSensitive ? "active" : ""}`}
            style={{ height: 24, minWidth: 28, fontSize: 10.5 }}
            onClick={() => setCaseSensitive((v) => !v)}
            title="Match Case"
          >
            Aa
          </button>
          <button
            className={`touch-key ${isRegex ? "active" : ""}`}
            style={{ height: 24, minWidth: 28, fontSize: 10.5 }}
            onClick={() => setIsRegex((v) => !v)}
            title="Regex"
          >
            .*
          </button>
          <input
            className="input"
            style={{ padding: "3px 6px", fontSize: 11 }}
            placeholder="glob e.g. *.ts"
            value={includeGlob}
            onChange={(e) => setIncludeGlob(e.target.value)}
          />
        </div>

        {note && <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>{note}</div>}
      </div>

      <div className="panel-scroll">
        {!connected ? (
          <div className="empty-state">Bridge offline.</div>
        ) : results.length === 0 ? (
          <div className="empty-state" style={{ fontSize: 12 }}>
            {busy ? "Searching..." : "Enter query and press Enter."}
          </div>
        ) : (
          results.map((group) => {
            const isClosed = Boolean(collapsed[group.path]);
            return (
              <div key={group.path} style={{ borderBottom: "1px solid var(--border)" }}>
                <div
                  className="tree-row"
                  onClick={() => setCollapsed((p) => ({ ...p, [group.path]: !p[group.path] }))}
                  title={group.relPath}
                >
                  {isClosed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", fontSize: 11.5, color: "var(--text)" }}>
                    {group.relPath}
                  </span>
                  <span style={{ fontSize: 10, color: "var(--text-muted)" }}>{group.matches.length}</span>
                  <button
                    className="icon-btn"
                    style={{ width: 20, height: 20 }}
                    title="Replace in file"
                    onClick={(e) => {
                      e.stopPropagation();
                      runReplace([group.path]);
                    }}
                  >
                    <Replace size={11} />
                  </button>
                </div>
                {!isClosed &&
                  group.matches.map((m, idx) => (
                    <div
                      key={`${group.path}-${m.line}-${idx}`}
                      className="search-match-row"
                      onClick={() => onJumpToMatch(group.path, m.line, m.col)}
                      title={m.text}
                    >
                      <span style={{ color: "var(--accent)", marginRight: 6 }}>{m.line}:</span>
                      <span>{m.text.trim()}</span>
                    </div>
                  ))}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
