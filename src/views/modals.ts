import { drawBox, paint, text, truncate, type Color, type Frame, type Rect } from "tui"
import type { DetailLine, PortProcess } from "../types/index.ts"
import { KEYMAP } from "../keymap.ts"
import { bindLabel, fit, fitMiddle, formatUptime, portColor } from "../utils/format.ts"
import { theme } from "../utils/theme.ts"
import { drawSpans, type Span } from "./draw.ts"

const HELP_COLORS: Array<[Color, string]> = [
  [theme.brand, "system port (<1024) — needs sudo to bind"],
  [theme.amber, "registered port (<10000)"],
  [theme.green, "dynamic port (10000+)"],
  [theme.amber, "ADDR * — reachable from the network"],
  [theme.overlay, "ADDR localhost — this machine only"]
]

const HELP_LINES = KEYMAP.length + 2 + HELP_COLORS.length
const MODAL_MAX_WIDTH = 78
const DETAILS_MAX_WIDTH = 96

interface Card {
  modal: Rect
  inner: Rect
  compact: boolean
}

function card(frame: Frame, rect: Rect, width: number, height: number, color: Color): Card {
  const compact = rect.rows < 13
  const cardWidth = Math.max(16, Math.min(width, rect.columns - 4))
  const cardHeight = Math.max(1, Math.min(height, rect.rows))
  const x = rect.x + Math.floor((rect.columns - cardWidth) / 2)
  const y = rect.y + Math.floor((rect.rows - cardHeight) / 2)
  const modal: Rect = { x, y, columns: cardWidth, rows: cardHeight }

  // Opaque card: the table underneath must not show through the dialog.
  paint(frame, modal, { bg: theme.panel })

  const style = frame.styles.style({ fg: color })
  if (!compact) drawBox(frame.cells, modal, { border: "rounded", style })

  const inner: Rect = compact
    ? { x: x + 2, y, columns: Math.max(1, cardWidth - 4), rows: cardHeight }
    : { x: x + 3, y: y + 2, columns: Math.max(1, cardWidth - 6), rows: Math.max(1, cardHeight - 4) }

  return { modal, inner, compact }
}

function drawFooter(frame: Frame, inner: Rect, y: number, left: string, counter: string): void {
  const clip: Rect = { x: inner.x, y, columns: inner.columns, rows: 1 }
  text(frame, inner.x, y, fit(left, inner.columns), { fg: theme.overlay }, clip)
  if (counter) {
    text(
      frame,
      Math.max(inner.x, inner.x + inner.columns - counter.length),
      y,
      counter,
      { fg: theme.overlay },
      clip
    )
  }
}

export function killModalHeight(row: PortProcess, canSignal: boolean): number {
  const info = 2 + (row.command ? 1 : 0) + (canSignal ? 0 : 1)
  return info + 8
}

export function drawKillModal(
  frame: Frame,
  rect: Rect,
  row: PortProcess,
  canSignal: boolean,
  force: boolean
): void {
  const infoCount = 2 + (row.command ? 1 : 0) + (canSignal ? 0 : 1)
  const compact = rect.rows < 13
  const height = Math.min(rect.rows, compact ? infoCount + 4 : infoCount + 8)
  const layout = card(frame, rect, MODAL_MAX_WIDTH, height, theme.brand)

  const { inner } = layout
  const clip: Rect = { x: inner.x, y: inner.y, columns: inner.columns, rows: inner.rows }

  const title = `${force ? "Force kill" : "Kill"} port ${row.port} — ${row.processName} (pid ${row.pid})`
  text(
    frame,
    inner.x,
    inner.y,
    truncate(title, inner.columns),
    { fg: theme.brand, bold: true },
    clip
  )

  let y = inner.y + (layout.compact ? 1 : 2)
  const info: Array<[string, string, boolean]> = [
    ["Owner", row.user ?? "unknown", false],
    ["Bound", bindLabel(row), false]
  ]
  if (row.command) info.push(["Command", row.command, true])

  for (const [label, value, dim] of info) {
    if (y >= inner.y + inner.rows) break
    drawSpans(frame, inner.x, y, clip, [
      { text: `${label.padEnd(9)}`, fg: theme.overlay },
      { text: truncate(value, Math.max(0, inner.columns - 9)), fg: theme.text, dim }
    ])
    y++
  }

  if (!canSignal && y < inner.y + inner.rows) {
    text(
      frame,
      inner.x,
      y,
      truncate(
        `Owned by another user — run: sudo kill ${force ? "-9 " : ""}${row.pid}`,
        inner.columns
      ),
      { fg: theme.amber },
      clip
    )
    y++
  }

  y = inner.y + inner.rows - 1
  const signal = force ? "SIGKILL" : "SIGTERM"
  drawSpans(frame, inner.x, y, clip, [
    { text: "f", fg: theme.amber, bold: true },
    { text: `: ${signal} · `, fg: theme.overlay },
    { text: `y/⏎ ${force ? "force kill" : "kill"} · `, fg: theme.text },
    { text: "esc cancel", fg: theme.overlay }
  ])
}

export interface HelpState {
  offset: number
}

/** Full keybinding and color reference. Returns the last allowed scroll offset. */
export function drawHelpModal(frame: Frame, rect: Rect, state: HelpState): number {
  const compact = rect.rows < 13
  const bodyRows = Math.max(1, rect.rows - (compact ? 3 : 8))
  const maxOffset = Math.max(0, HELP_LINES - bodyRows)
  const offset = Math.max(0, Math.min(state.offset, maxOffset))
  state.offset = offset

  const height = Math.min(rect.rows, bodyRows + (compact ? 3 : 8))
  const layout = card(frame, rect, MODAL_MAX_WIDTH, height, theme.blue)

  const { inner } = layout
  const clip: Rect = { x: inner.x, y: inner.y, columns: inner.columns, rows: inner.rows }
  text(frame, inner.x, inner.y, "Keyboard shortcuts", { fg: theme.blue, bold: true }, clip)

  const lines: Span[][] = []
  for (let i = 0; i < KEYMAP.length; i++) {
    lines.push([
      { text: KEYMAP[i].label.padEnd(13), fg: theme.amber },
      { text: KEYMAP[i].description, fg: theme.subtext }
    ])
  }
  lines.push([{ text: " ", fg: theme.overlay }])
  lines.push([{ text: "Port colors", fg: theme.overlay }])
  for (const [color, label] of HELP_COLORS) {
    lines.push([
      { text: "███".padEnd(13), fg: color },
      { text: label, fg: theme.overlay }
    ])
  }

  const bodyY = inner.y + (compact ? 1 : 2)
  const visible = Math.min(bodyRows, inner.y + inner.rows - bodyY - 1)
  for (let i = 0; i < visible; i++) {
    const line = lines[offset + i]
    if (!line) break
    drawSpans(frame, inner.x, bodyY + i, clip, line)
  }

  const footerY = inner.y + inner.rows - 1
  const counter = maxOffset > 0 ? `j/k scroll · ${offset + 1}/${maxOffset + 1}` : ""
  drawFooter(frame, inner, footerY, "esc close", counter)
  return maxOffset
}

/** Returns the last allowed scroll offset. */
export function drawDetailsModal(
  frame: Frame,
  rect: Rect,
  row: PortProcess,
  details: DetailLine[],
  loading: boolean,
  offset: number
): number {
  const compact = rect.rows < 13
  const available = Math.max(1, rect.rows - (compact ? 3 : 8))
  // A details card is as tall as its content, not the whole body area.
  const bodyRows = Math.max(1, Math.min(details.length || 1, available))
  const maxOffset = Math.max(0, details.length - bodyRows)
  const clamped = Math.max(0, Math.min(offset, maxOffset))

  const height = Math.min(rect.rows, bodyRows + (compact ? 3 : 8))
  const layout = card(frame, rect, DETAILS_MAX_WIDTH, height, theme.green)

  const { inner } = layout
  const clip: Rect = { x: inner.x, y: inner.y, columns: inner.columns, rows: inner.rows }

  drawSpans(frame, inner.x, inner.y, clip, [
    { text: String(row.port), fg: portColor(row.port), bold: true },
    { text: " · ", fg: theme.overlay },
    { text: row.processName, fg: theme.text },
    { text: ` · ${bindLabel(row)} · up ${formatUptime(row.elapsed)}`, fg: theme.overlay }
  ])

  const bodyY = inner.y + (compact ? 1 : 2)
  const visible = Math.min(bodyRows, inner.y + inner.rows - bodyY - 1)
  if (loading) {
    text(frame, inner.x, bodyY, "loading details…", { fg: theme.overlay }, clip)
  } else {
    for (let i = 0; i < visible; i++) {
      const line = details[clamped + i]
      if (!line) break
      drawSpans(frame, inner.x, bodyY + i, clip, [
        { text: fit(line.label, 11), fg: theme.overlay },
        { text: fitMiddle(line.value, Math.max(1, inner.columns - 11)), fg: theme.text }
      ])
    }
  }

  const footerY = inner.y + inner.rows - 1
  const counter =
    details.length > visible
      ? `${clamped + 1}-${Math.min(clamped + visible, details.length)} of ${details.length} · j/k scroll`
      : ""
  drawFooter(frame, inner, footerY, "esc close", counter)
  return maxOffset
}
