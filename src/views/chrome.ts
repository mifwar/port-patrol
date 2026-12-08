import { text, truncate, widthOf, type Frame, type Rect } from "tui"
import { theme } from "../utils/theme.ts"
import { drawSpans, type Span } from "./draw.ts"

export type KeyHint = readonly [key: string, label: string]

/** Top line: app name and tagline on the left, live status on the right. */
export function drawHeader(
  frame: Frame,
  rect: Rect,
  shown: number,
  total: number,
  live: boolean,
  scanning: boolean,
  age: string
): void {
  if (rect.rows <= 0 || rect.columns <= 2) return

  const narrow = rect.columns < 64
  const status: Span[] = [
    { text: live ? "●" : "○", fg: live ? theme.green : theme.amber },
    { text: live ? " live" : " paused", fg: theme.overlay }
  ]
  if (!narrow) {
    status.push({ text: " · ", fg: theme.overlay })
    status.push(
      scanning
        ? { text: "scanning…", fg: theme.blue }
        : { text: `${total} ports · ${age}`, fg: theme.overlay }
    )
  }
  const rightLength = status.reduce((sum, span) => sum + widthOf(span.text), 0)

  const parts = ["who's using my ports?"]
  if (shown !== total) parts.push(`${shown}/${total} shown`)

  // Pre-truncated: the left text cannot overlap the right status on narrow panes.
  const room = Math.max(1, rect.columns - 2 - rightLength - 1)
  const brand = "Port Patrol".slice(0, Math.max(1, room - 1))
  let tail = ` · ${parts.join(" · ")}`
  if (widthOf(brand) + widthOf(tail) > room) {
    tail = room - widthOf(brand) > 12 ? `${truncate(tail, room - widthOf(brand) - 1)}…` : ""
  }

  const rightX = Math.max(rect.x + 1, rect.x + rect.columns - 1 - rightLength)
  const leftClip: Rect = {
    x: rect.x + 1,
    y: rect.y,
    columns: Math.max(0, rightX - (rect.x + 1) - 1),
    rows: 1
  }
  if (leftClip.columns > 0) {
    drawSpans(frame, leftClip.x, rect.y, leftClip, [
      { text: brand, fg: theme.brand, bold: true },
      { text: tail, fg: theme.overlay }
    ])
  }

  const rightClip: Rect = {
    x: rightX,
    y: rect.y,
    columns: Math.max(0, rect.x + rect.columns - 1 - rightX),
    rows: 1
  }
  if (rightClip.columns > 0) {
    drawSpans(frame, rightX, rect.y, rightClip, status)
  }
}

/** Filter prompt row, shown while a query is active. */
export function drawSearchInput(frame: Frame, rect: Rect, value: string, matches: number): void {
  if (rect.rows <= 0 || rect.columns <= 3) return

  const hint = value
    ? matches === 0
      ? "no matches · esc clears"
      : `${matches} match${matches === 1 ? "" : "es"}`
    : "esc closes"
  const room = Math.max(8, rect.columns - 2 - hint.length - 3)
  const shown = value.length > room ? `${value.slice(0, room - 1)}…` : value

  const clip: Rect = { x: rect.x + 1, y: rect.y, columns: rect.columns - 2, rows: 1 }
  const spans: Span[] = [
    { text: "/", fg: theme.blue, bold: true },
    { text: shown, fg: theme.text },
    { text: "▌", fg: theme.blue }
  ]
  if (!value && room >= 34) {
    spans.push({ text: " port, process, command or path…", fg: theme.overlay })
  }
  drawSpans(frame, clip.x, rect.y, clip, spans)
  text(
    frame,
    Math.max(rect.x + 1, rect.x + rect.columns - 1 - widthOf(hint)),
    rect.y,
    hint,
    { fg: theme.overlay },
    clip
  )
}

/** Bottom line: the toast when there is one, otherwise colored key hints. */
export function drawStatusBar(
  frame: Frame,
  rect: Rect,
  hints: readonly KeyHint[],
  message: string | null,
  messageType: "info" | "success" | "error" = "info"
): void {
  if (rect.rows <= 0 || rect.columns <= 2) return
  const color =
    messageType === "success" ? theme.green : messageType === "error" ? theme.brand : theme.blue
  const clip: Rect = { x: rect.x + 1, y: rect.y, columns: rect.columns - 2, rows: 1 }

  if (message) {
    text(frame, clip.x, rect.y, truncate(message, clip.columns), { fg: color }, clip)
    return
  }

  const spans: Span[] = []
  for (let i = 0; i < hints.length; i++) {
    if (i > 0) spans.push({ text: " · ", fg: theme.overlay })
    spans.push({ text: hints[i][0], fg: theme.blue })
    if (hints[i][1]) spans.push({ text: ` ${hints[i][1]}`, fg: theme.overlay })
  }
  drawSpans(frame, clip.x, rect.y, clip, spans)
}

export function drawTooSmall(frame: Frame, rect: Rect, width: number, height: number): void {
  if (rect.rows <= 0) return
  text(
    frame,
    rect.x + 1,
    rect.y + Math.floor(rect.rows / 2),
    `Terminal too small (${width}×${height}). Port Patrol needs at least 40×8.`,
    { fg: theme.amber },
    rect
  )
}
