export interface ShortcutDef {
  combo: string;
  label: string;
  description: string;
  category: string;
}

export const SHORTCUT_LIST: ShortcutDef[] = [
  { combo: "Ctrl+Shift+P", label: "Ctrl+Shift+P", description: "Command Palette", category: "General" },
  { combo: "Ctrl+K", label: "Ctrl+K", description: "Search Conversations & Full Text", category: "Navigation" },
  { combo: "Ctrl+Shift+K", label: "Ctrl+Shift+K", description: "Quick-Approve Pending Permission", category: "Agent" },
  { combo: "Ctrl+M", label: "Ctrl+M", description: "Voice Dictation", category: "Agent" },
  { combo: "Ctrl+P", label: "Ctrl+P", description: "Quick Open File", category: "Navigation" },
  { combo: "Ctrl+Shift+F", label: "Ctrl+Shift+F", description: "Global Search & Replace", category: "Navigation" },
  { combo: "Ctrl+G", label: "Ctrl+G", description: "Go to Line", category: "Navigation" },
  { combo: "Ctrl+Shift+O", label: "Ctrl+Shift+O", description: "Go to Symbol in File", category: "Navigation" },
  { combo: "Ctrl+E", label: "Ctrl+E", description: "Toggle Agent Manager / IDE", category: "View" },
  { combo: "Ctrl+L", label: "Ctrl+L", description: "Toggle Agent Panel / Attach Selection", category: "Agent" },
  { combo: "Ctrl+I", label: "Ctrl+I", description: "Inline AI Command", category: "Agent" },
  { combo: "Ctrl+N", label: "Ctrl+N", description: "New Agent Conversation", category: "Agent" },
  { combo: "Ctrl+B", label: "Ctrl+B", description: "Toggle Left Sidebar", category: "View" },
  { combo: "Ctrl+`", label: "Ctrl+`", description: "Toggle Terminal Panel", category: "View" },
  { combo: "Ctrl+J", label: "Ctrl+J", description: "Toggle Terminal Panel", category: "View" },
  { combo: "Ctrl+S", label: "Ctrl+S", description: "Save Active File", category: "Editor" },
  { combo: "Ctrl+W", label: "Ctrl+W", description: "Close Active Tab", category: "Editor" },
  { combo: "Ctrl+,", label: "Ctrl+,", description: "Open Settings", category: "General" },
  { combo: "OpenFolder", label: "Folder", description: "Open Workspace Folder", category: "General" },
  { combo: "Theme", label: "Theme", description: "Preferences: Color Theme", category: "Preferences" },
  { combo: "Esc", label: "Esc", description: "Close Overlay / Cancel", category: "General" },
];

export function eventToCombo(e: KeyboardEvent): string | null {
  const key = e.key;
  if (key === "Escape") return "Esc";
  const mod = e.ctrlKey || e.metaKey;
  if (!mod) return null;
  const shift = e.shiftKey;
  const lower = key.toLowerCase();

  if (shift && lower === "p") return "Ctrl+Shift+P";
  if (shift && lower === "k") return "Ctrl+Shift+K";
  if (!shift && lower === "k") return "Ctrl+K";
  if (!shift && lower === "m") return "Ctrl+M";
  if (!shift && lower === "j") return "Ctrl+J";
  if (shift && lower === "f") return "Ctrl+Shift+F";
  if (shift && lower === "o") return "Ctrl+Shift+O";
  if (!shift && lower === "g") return "Ctrl+G";
  if (!shift && lower === "p") return "Ctrl+P";
  if (!shift && lower === "e") return "Ctrl+E";
  if (!shift && lower === "l") return "Ctrl+L";
  if (!shift && lower === "i") return "Ctrl+I";
  if (!shift && lower === "n") return "Ctrl+N";
  if (!shift && lower === "b") return "Ctrl+B";
  if (!shift && (lower === "`" || e.code === "Backquote")) return "Ctrl+`";
  if (!shift && lower === "s") return "Ctrl+S";
  if (!shift && lower === "w") return "Ctrl+W";
  if (!shift && lower === ",") return "Ctrl+,";
  return null;
}
