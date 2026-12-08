import type { Key } from "tui"

/** Commands the list view understands. The help modal renders from KEYMAP. */
export type Command =
  | "down"
  | "up"
  | "top"
  | "bottom"
  | "filter"
  | "kill"
  | "forceKill"
  | "details"
  | "copy"
  | "copyUrl"
  | "openUrl"
  | "probe"
  | "rescan"
  | "toggleLive"
  | "toggleUdp"
  | "sortField"
  | "sortOrder"
  | "help"
  | "quit"

export interface Binding {
  command: Command
  keys: string[]
  label: string
  description: string
}

export const KEYMAP: Binding[] = [
  { command: "down", keys: ["j", "down"], label: "j / ↓", description: "Move down" },
  { command: "up", keys: ["k", "up"], label: "k / ↑", description: "Move up" },
  { command: "top", keys: ["g"], label: "g", description: "Jump to top" },
  { command: "bottom", keys: ["G"], label: "G", description: "Jump to bottom" },
  {
    command: "filter",
    keys: ["/", "f"],
    label: "/ or f",
    description: "Filter by port, process, command or path"
  },
  { command: "kill", keys: ["enter"], label: "⏎", description: "Kill selected process (confirm)" },
  { command: "forceKill", keys: ["K"], label: "K", description: "Kill with SIGKILL preselected" },
  { command: "details", keys: ["i"], label: "i", description: "Process details" },
  { command: "copy", keys: ["c"], label: "c", description: "Copy project path / command" },
  { command: "copyUrl", keys: ["u"], label: "u", description: "Copy localhost URL" },
  { command: "openUrl", keys: ["b"], label: "b", description: "Open URL in the browser" },
  { command: "probe", keys: ["p"], label: "p", description: "HTTP probe (status + latency)" },
  { command: "rescan", keys: ["r"], label: "r", description: "Rescan now" },
  { command: "toggleLive", keys: ["w"], label: "w", description: "Pause / resume live refresh" },
  { command: "toggleUdp", keys: ["t"], label: "t", description: "Show / hide UDP ports" },
  { command: "sortField", keys: ["s"], label: "s", description: "Cycle sort field" },
  { command: "sortOrder", keys: ["o"], label: "o", description: "Toggle sort order" },
  { command: "help", keys: ["?"], label: "?", description: "Toggle help" },
  { command: "quit", keys: ["q"], label: "q / Ctrl-c", description: "Quit" }
]

/** Normalize a `tui` Key event to the names used in KEYMAP. */
export function keyName(key: Key): string {
  if (key.name === "escape") return "esc"
  if (key.name === "char") return key.ctrl ? `ctrl-${key.text.toLowerCase()}` : key.text
  return key.name
}

const byKey = new Map<string, Command>()
for (const binding of KEYMAP) {
  for (const name of binding.keys) {
    byKey.set(name, binding.command)
  }
}

export function commandFor(key: Key): Command | undefined {
  return byKey.get(keyName(key))
}

/**
 * Apply a keystroke or bracketed paste to a single-line text field.
 * Returns the new value, or null when the key is not a text edit.
 */
export function editLine(value: string, key: Key): string | null {
  if (key.name === "backspace" || key.name === "delete") return value.slice(0, -1)
  if (key.name === "paste") return key.text ? value + key.text : null
  if (key.name === "char" && key.text && !key.ctrl && !key.alt) return value + key.text
  return null
}
