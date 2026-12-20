export interface FsEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  children?: FsEntry[];
}

export interface EditorTab {
  id: string;
  path: string;
  name: string;
  content: string;
  savedContent: string;
  dirty: boolean;
  isDiff?: boolean;
  diffOriginal?: string;
  diffModified?: string;
  diffSource?: "git" | "agent" | "inline";
  inlineRange?: { from: number; to: number };
  diskChanged?: boolean;
  diskContent?: string;
}

export interface GitFileItem {
  path: string;
  absPath: string;
  status: string;
}

export interface GitStatus {
  isRepo: boolean;
  root: string | null;
  branch: string | null;
  ahead: number;
  behind: number;
  staged: GitFileItem[];
  unstaged: GitFileItem[];
  untracked: GitFileItem[];
  error?: string;
}

export interface AgyModel {
  modelId?: string;
  id?: string;
  name: string;
}

export interface OrchestratorConfig {
  model: string;
  planner: string;
  executor: string;
}

export interface AgyMode {
  id: string;
  name: string;
  description?: string;
}

export interface SlashCommand {
  name: string;
  description?: string;
}

export interface ChangedFile {
  sessionId: string;
  path: string;
  original: string;
  modified: string;
  existed: boolean;
  ts: number;
}

export interface PermissionOption {
  optionId: string;
  name: string;
  kind?: string;
}

export interface PermissionRequest {
  requestId: string;
  sessionId: string;
  toolCall?: { title?: string; kind?: string; rawInput?: unknown };
  options: PermissionOption[];
}

export interface AgentMessageItem {
  id: string;
  kind: "user" | "agent" | "thought" | "tool" | "plan" | "shell" | "system";
  text: string;
  title?: string;
  status?: string;
  rawInput?: unknown;
  rawOutput?: unknown;
  toolCallId?: string;
  collapsed?: boolean;
  checkpointId?: string;
}

export interface ConversationSummary {
  id: string;
  size: string;
  modified: string;
  status: string;
  title: string;
  line: string;
}

export interface SearchFileGroup {
  path: string;
  relPath: string;
  matches: { line: number; col: number; text: string }[];
}

export interface DiagnosticItem {
  file: string;
  absPath: string;
  line: number;
  col: number;
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
}

export interface ImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  base64: string;
}

export interface CheckpointInfo {
  id: string;
  sessionId: string;
  label: string;
  ts: number;
  fileCount: number;
  files: string[];
}

export interface ContextChip {
  id: string;
  label: string;
  path?: string;
  content: string;
}

export type ActivityView = "explorer" | "search" | "git" | "plugins" | "conversations" | "settings";
export type BridgeConnState = "connected" | "connecting" | "disconnected";
