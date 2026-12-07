import { text, truncate, widthOf, type Color, type Frame, type Rect, type StyleInput } from "tui"

export interface Span {
  text: string
  fg?: Color
  bold?: boolean
  dim?: boolean
}

/** Draw styled spans sequentially on one line, clipped to `clip` with optional shared `bg`. */
export function drawSpans(
  frame: Frame,
  x: number,
  y: number,
  clip: Rect,
  spans: readonly Span[],
  bg?: Color
): number {
  let cursor = x
  const rightEdge = clip.x + clip.columns
  for (let i = 0; i < spans.length; i++) {
    const room = rightEdge - cursor
    if (room <= 0) break
    const span = spans[i]
    const shown = widthOf(span.text) > room ? truncate(span.text, room) : span.text
    const style: StyleInput = {}
    if (span.fg !== undefined) style.fg = span.fg
    if (bg !== undefined) style.bg = bg
    if (span.bold) style.bold = true
    if (span.dim) style.dim = true
    cursor = text(frame, cursor, y, shown, style, clip)
  }
  return cursor
}

export function drawDivider(frame: Frame, rect: Rect, color: Color): void {
  text(frame, rect.x, rect.y, "─".repeat(Math.max(0, rect.columns)), { fg: color }, rect)
}
