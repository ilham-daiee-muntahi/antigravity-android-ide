import React, { useEffect, useMemo, useRef, useState } from "react";
import { basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { java } from "@codemirror/lang-java";
import { rust } from "@codemirror/lang-rust";
import { go } from "@codemirror/lang-go";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { xml } from "@codemirror/lang-xml";
import { yaml } from "@codemirror/lang-yaml";
import { marked } from "marked";
import { diffLines } from "diff";
import { Check, Eye, FileCode2, RefreshCw, Save, Sparkles, X } from "lucide-react";
import { bridgeApi } from "../lib/bridge";
import type { IdeTheme } from "../lib/themes";
import type { EditorTab } from "../types";

function buildCmTheme(t: IdeTheme) {
  return EditorView.theme(
    {
      "&": {
        backgroundColor: t.bgEditor,
        color: t.text,
        height: "100%",
      },
      ".cm-content": {
        caretColor: t.accent,
        padding: "8px 0",
      },
      ".cm-cursor, .cm-dropCursor": {
        borderLeftColor: t.accent,
        borderLeftWidth: "2px",
      },
      "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
        backgroundColor: t.selection,
      },
      ".cm-activeLine": {
        backgroundColor: t.activeLine,
      },
      ".cm-gutters": {
        backgroundColor: t.gutterBg,
        color: t.gutterFg,
        borderRight: `1px solid ${t.gutterBorder}`,
      },
      ".cm-activeLineGutter": {
        backgroundColor: t.activeLine,
        color: t.textDim,
      },
      ".cm-tooltip": {
        backgroundColor: t.bgSurface,
        border: `1px solid ${t.borderStrong}`,
        color: t.text,
      },
    },
    { dark: t.kind === "dark" }
  );
}

function buildHighlight(t: IdeTheme) {
  return HighlightStyle.define([
    { tag: tags.keyword, color: t.keyword },
    { tag: [tags.name, tags.deleted, tags.character, tags.macroName], color: t.variable },
    { tag: [tags.function(tags.variableName), tags.labelName], color: t.fn },
    { tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)], color: t.constant },
    { tag: [tags.definition(tags.name), tags.separator], color: t.definition },
    { tag: [tags.typeName, tags.className, tags.number, tags.changed, tags.annotation], color: t.type },
    { tag: [tags.string, tags.inserted], color: t.string },
    { tag: [tags.comment, tags.meta], color: t.comment, fontStyle: "italic" },
    { tag: tags.operator, color: t.operator },
  ]);
}

function langForFile(filePath: string) {
  const ext = filePath.split(".").pop()?.toLowerCase() || "";
  if (["ts", "tsx", "mts", "cts"].includes(ext)) return javascript({ typescript: true, jsx: ext.includes("x") });
  if (["js", "jsx", "mjs", "cjs"].includes(ext)) return javascript({ jsx: ext.includes("x") });
  if (["py"].includes(ext)) return python();
  if (["java", "kt", "kts"].includes(ext)) return java();
  if (["rs"].includes(ext)) return rust();
  if (["go"].includes(ext)) return go();
  if (["html", "htm"].includes(ext)) return html();
  if (["css", "scss"].includes(ext)) return css();
  if (["json"].includes(ext)) return json();
  if (["md", "markdown"].includes(ext)) return markdown();
  if (["xml", "svg"].includes(ext)) return xml();
  if (["yml", "yaml"].includes(ext)) return yaml();
  return [];
}

interface Props {
  tabs: EditorTab[];
  activeTabId: string | null;
  workspace: string;
  fontSize: number;
  wordWrap: boolean;
  theme: IdeTheme;
  inlineAiOpen: boolean;
  currentModel?: string;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onChangeContent: (id: string, content: string) => void;
  onSaveTab: (id: string) => void;
  onAcceptDiff: (tab: EditorTab) => void;
  onRejectDiff: (tab: EditorTab) => void;
  onCloseInlineAi: () => void;
  onApplyInlineAi: (tabId: string, original: string, modified: string, isSelection: boolean, from: number, to: number) => void;
  onRegisterGetSelection: (fn: () => { filePath: string; text: string; from: number; to: number } | null) => void;
  onReloadFromDisk: (id: string) => void;
  onViewDiskDiff: (tab: EditorTab) => void;
  onDismissDiskChange: (id: string) => void;
  onDiffComment?: (filePath: string, lineNum: number, lineText: string, comment: string) => void;
  jumpTarget?: { path: string; line: number; col?: number; nonce: number } | null;
}

export const CodeEditorPane: React.FC<Props> = ({
  tabs,
  activeTabId,
  workspace,
  fontSize,
  wordWrap,
  theme,
  inlineAiOpen,
  currentModel,
  onSelectTab,
  onCloseTab,
  onChangeContent,
  onSaveTab,
  onAcceptDiff,
  onRejectDiff,
  onCloseInlineAi,
  onApplyInlineAi,
  onRegisterGetSelection,
  onReloadFromDisk,
  onViewDiskDiff,
  onDismissDiskChange,
  onDiffComment,
  jumpTarget,
}) => {
  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) || null, [tabs, activeTabId]);
  const cmHostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [aiInstruction, setAiInstruction] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [commentLineIdx, setCommentLineIdx] = useState<number | null>(null);
  const [commentText, setCommentText] = useState("");

  const previewExt = activeTab?.path.split(".").pop()?.toLowerCase() || "";
  const canPreview = Boolean(activeTab && !activeTab.isDiff && ["md", "markdown", "html", "htm"].includes(previewExt));

  useEffect(() => {
    onRegisterGetSelection(() => {
      const view = viewRef.current;
      if (!view || !activeTab) return null;
      const sel = view.state.selection.main;
      return {
        filePath: activeTab.path,
        text: view.state.sliceDoc(sel.from, sel.to),
        from: sel.from,
        to: sel.to,
      };
    });
  }, [activeTab, onRegisterGetSelection]);

  useEffect(() => {
    if (!cmHostRef.current || !activeTab || activeTab.isDiff) {
      viewRef.current?.destroy();
      viewRef.current = null;
      return;
    }

    const extensions = [
      basicSetup,
      keymap.of([indentWithTab]),
      buildCmTheme(theme),
      syntaxHighlighting(buildHighlight(theme)),
      EditorView.theme({ "&": { fontSize: `${fontSize}px` } }),
      langForFile(activeTab.path),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          onChangeContent(activeTab.id, update.state.doc.toString());
        }
      }),
    ];
    if (wordWrap) extensions.push(EditorView.lineWrapping);

    const state = EditorState.create({
      doc: activeTab.content,
      extensions,
    });

    viewRef.current?.destroy();
    const view = new EditorView({ state, parent: cmHostRef.current });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [activeTab?.id, activeTab?.isDiff, fontSize, wordWrap, theme.id]);

  // Sync external clean disk reloads into CodeMirror without resetting cursor unnecessarily
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !activeTab || activeTab.isDiff) return;
    const current = view.state.doc.toString();
    if (current !== activeTab.content && !activeTab.dirty) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: activeTab.content },
      });
    }
  }, [activeTab?.content, activeTab?.dirty, activeTab?.isDiff]);

  // Programmatic Go-to-Line / Search / Outline / Problems jump
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !activeTab || !jumpTarget || activeTab.path !== jumpTarget.path) return;
    const lineCount = view.state.doc.lines;
    const targetLine = Math.max(1, Math.min(jumpTarget.line, lineCount));
    const lineInfo = view.state.doc.line(targetLine);
    const colOffset = Math.max(0, (jumpTarget.col || 1) - 1);
    const pos = Math.min(lineInfo.to, lineInfo.from + colOffset);
    view.dispatch({
      selection: { anchor: pos, head: lineInfo.to },
      effects: EditorView.scrollIntoView(pos, { y: "center" }),
    });
    view.focus();
  }, [jumpTarget?.nonce, activeTab?.id]);

  const diffRows = useMemo(() => {
    if (!activeTab?.isDiff) return [];
    const changes = diffLines(activeTab.diffOriginal || "", activeTab.diffModified || "");
    const lines: { type: "ctx" | "add" | "rem"; text: string }[] = [];
    for (const part of changes) {
      const rawLines = part.value.replace(/\n$/, "").split("\n");
      for (const l of rawLines) {
        lines.push({ type: part.added ? "add" : part.removed ? "rem" : "ctx", text: l });
      }
    }
    return lines;
  }, [activeTab?.isDiff, activeTab?.diffOriginal, activeTab?.diffModified]);

  const handleRunInlineAi = async () => {
    if (!activeTab || !aiInstruction.trim() || !viewRef.current) return;
    const view = viewRef.current;
    const sel = view.state.selection.main;
    const selectedText = view.state.sliceDoc(sel.from, sel.to);
    const fullDoc = view.state.doc.toString();
    setAiBusy(true);
    setAiError("");
    try {
      const res = await bridgeApi.agyInlineEdit({
        cwd: workspace,
        filePath: activeTab.path,
        code: fullDoc,
        selection: selectedText,
        instruction: aiInstruction,
        model: currentModel,
      });
      const updatedDoc = res.isSelection
        ? fullDoc.slice(0, sel.from) + res.replacement + fullDoc.slice(sel.to)
        : res.replacement;
      onApplyInlineAi(activeTab.id, fullDoc, updatedDoc, res.isSelection, sel.from, sel.to);
      setAiInstruction("");
      onCloseInlineAi();
    } catch (err) {
      setAiError((err as Error).message);
    } finally {
      setAiBusy(false);
    }
  };

  if (tabs.length === 0) {
    return (
      <div className="editor-area">
        <div className="empty-state">
          <FileCode2 size={36} strokeWidth={1.3} color="#3f3f4e" />
          <div style={{ fontSize: 15, color: "var(--text-dim)", fontWeight: 500 }}>Antigravity IDE</div>
          <div style={{ fontSize: 12, color: "var(--text-muted)", maxWidth: 320 }}>
            Open a file from the Explorer or press <span className="kbd">Ctrl+P</span> to jump anywhere. Press{" "}
            <span className="kbd">Ctrl+L</span> for the Agent or <span className="kbd">Ctrl+E</span> for Agent Manager.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="editor-area">
      <div className="tab-bar">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={`editor-tab ${tab.id === activeTabId ? "active" : ""}`}
            onClick={() => onSelectTab(tab.id)}
          >
            {tab.isDiff ? <Sparkles size={12} color="#a78bfa" /> : <FileCode2 size={12} color="var(--text-muted)" />}
            <span>{tab.name}</span>
            {tab.dirty && <span className="tab-dirty" />}
            <span
              className="tab-close"
              onClick={(e) => {
                e.stopPropagation();
                onCloseTab(tab.id);
              }}
            >
              <X size={12} />
            </span>
          </div>
        ))}
      </div>

      {activeTab && (
        <div className="breadcrumbs">
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{activeTab.path}</span>
          <div style={{ display: "flex", gap: 4 }}>
            {canPreview && (
              <button
                className={`btn ${previewOpen ? "btn-primary" : ""}`}
                style={{ padding: "1px 7px", fontSize: 11 }}
                onClick={() => setPreviewOpen((v) => !v)}
              >
                <Eye size={11} /> Preview
              </button>
            )}
            {!activeTab.isDiff && (
              <button
                className="btn"
                style={{ padding: "1px 7px", fontSize: 11 }}
                onClick={() => onSaveTab(activeTab.id)}
                disabled={!activeTab.dirty}
              >
                <Save size={11} /> Save
              </button>
            )}
          </div>
        </div>
      )}

      {activeTab?.diskChanged && !activeTab.isDiff && (
        <div className="disk-banner">
          <span>File changed on disk by Agent / external edit.</span>
          <div style={{ display: "flex", gap: 5 }}>
            <button className="btn" style={{ padding: "2px 7px", fontSize: 11 }} onClick={() => onViewDiskDiff(activeTab)}>
              View Diff
            </button>
            <button className="btn btn-primary" style={{ padding: "2px 7px", fontSize: 11 }} onClick={() => onReloadFromDisk(activeTab.id)}>
              <RefreshCw size={11} /> Reload
            </button>
            <button className="btn" style={{ padding: "2px 6px", fontSize: 11 }} onClick={() => onDismissDiskChange(activeTab.id)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {inlineAiOpen && activeTab && !activeTab.isDiff && (
        <div className="inline-ai-overlay">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 6, color: "#c4b5fd", fontWeight: 500 }}>
              <Sparkles size={13} /> Inline AI Command (Ctrl+I)
            </span>
            <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={onCloseInlineAi}>
              <X size={13} />
            </button>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              className="input"
              autoFocus
              placeholder="Describe the edit (e.g. add error handling, refactor to async)..."
              value={aiInstruction}
              onChange={(e) => setAiInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) handleRunInlineAi();
                if (e.key === "Escape") onCloseInlineAi();
              }}
            />
            <button className="btn btn-primary" disabled={aiBusy || !aiInstruction.trim()} onClick={handleRunInlineAi}>
              {aiBusy ? "..." : "Edit"}
            </button>
          </div>
          {aiError && <div style={{ fontSize: 11, color: "var(--red)" }}>{aiError}</div>}
        </div>
      )}

      {activeTab?.isDiff ? (
        <>
          <div className="diff-banner">
            <span>
              Diff Review ({activeTab.diffSource === "agent" ? "Agent Edit" : activeTab.diffSource === "inline" ? "Inline AI" : "Git"}) — {activeTab.name}
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              {activeTab.diffSource !== "git" && (
                <>
                  <button className="btn btn-success" style={{ padding: "3px 8px", fontSize: 11.5 }} onClick={() => onAcceptDiff(activeTab)}>
                    <Check size={12} /> Accept
                  </button>
                  <button className="btn btn-danger" style={{ padding: "3px 8px", fontSize: 11.5 }} onClick={() => onRejectDiff(activeTab)}>
                    <X size={12} /> Reject
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="diff-scroll">
            {diffRows.map((row, idx) => (
              <React.Fragment key={idx}>
                <div
                  className={`diff-line ${row.type === "add" ? "add" : row.type === "rem" ? "rem" : ""}`}
                  style={{ cursor: onDiffComment ? "pointer" : "default" }}
                  title={onDiffComment ? "Tap to add comment for Agent" : undefined}
                  onClick={() => {
                    if (!onDiffComment) return;
                    setCommentLineIdx((cur) => (cur === idx ? null : idx));
                    setCommentText("");
                  }}
                >
                  <span className="diff-line-prefix">{row.type === "add" ? "+" : row.type === "rem" ? "-" : " "}</span>
                  <span>{row.text}</span>
                </div>
                {commentLineIdx === idx && onDiffComment && activeTab && (
                  <div style={{ display: "flex", gap: 6, padding: "6px 10px", background: "var(--bg-surface)", borderTop: "1px solid var(--border)", borderBottom: "1px solid var(--border)" }}>
                    <input
                      className="input"
                      autoFocus
                      placeholder="Comment on this diff line for Agent..."
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && commentText.trim()) {
                          onDiffComment(activeTab.path, idx + 1, row.text, commentText.trim());
                          setCommentLineIdx(null);
                          setCommentText("");
                        } else if (e.key === "Escape") {
                          setCommentLineIdx(null);
                        }
                      }}
                    />
                    <button
                      className="btn btn-primary"
                      disabled={!commentText.trim()}
                      onClick={() => {
                        onDiffComment(activeTab.path, idx + 1, row.text, commentText.trim());
                        setCommentLineIdx(null);
                        setCommentText("");
                      }}
                    >
                      Send
                    </button>
                  </div>
                )}
              </React.Fragment>
            ))}
          </div>
        </>
      ) : canPreview && previewOpen ? (
        <div className="preview-split">
          <div className="cm-host" style={{ flex: 1, minWidth: 0 }} ref={cmHostRef} />
          <div className="preview-pane">
            {previewExt === "html" || previewExt === "htm" ? (
              <iframe title="HTML Preview" sandbox="allow-scripts" srcDoc={activeTab?.content || ""} />
            ) : (
              <div
                className="msg-agent"
                dangerouslySetInnerHTML={{
                  __html: marked.parse(activeTab?.content || "", { async: false }) as string,
                }}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="cm-host" ref={cmHostRef} />
      )}
    </div>
  );
};
