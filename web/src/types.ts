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
}

export interface ContextChip {
  id: string;
  label: string;
  path?: string;
  content: string;
}

export type ActivityView = "explorer" | "git" | "plugins" | "conversations" | "settings";
export type BridgeConnState = "connected" | "connecting" | "disconnected";
