import { paint, text, truncate, type Color, type Frame, type Rect, type StyleInput } from "tui"
import type { PortProcess, SortField, SortOrder } from "../types/index.ts"
import {
  bindColor,
  bindLabel,
  fit,
  fitMiddle,
  formatUptime,
  portColor,
  whereOf
} from "../utils/format.ts"
import { theme } from "../utils/theme.ts"
import { drawSpans } from "./draw.ts"

function visibleColumns(width: number, usersVary: boolean) {
  return {
    proto: width >= 78,
    pid: width >= 92,
    user: width >= 104 && usersVary,
    bind: width >= 68,
    name: width >= 110 ? 22 : 18
  }
}

/** Width taken by every column except the trailing project/command one. */
function fixedWidth(show: ReturnType<typeof visibleColumns>): number {
  return (
    1 + // marker
    1 + // gap
    6 +
    1 + // port
    (show.proto ? 5 + 1 : 0) +
    (show.bind ? 13 + 1 : 0) +
    (show.pid ? 7 + 1 : 0) +
    show.name +
    1 +
    (show.user ? 11 + 1 : 0)
  )
}

function drawCell(
  frame: Frame,
  x: number,
  y: number,
  value: string,
  width: number,
  clip: Rect,
  options: { color?: Color; bold?: boolean; dim?: boolean; middle?: boolean; bg?: Color } = {}
): number {
  const shown = options.middle ? fitMiddle(value, width) : fit(value, width)
  const style: StyleInput = {}
  if (options.color !== undefined) style.fg = options.color
  if (options.bg !== undefined) style.bg = options.bg
  if (options.bold) style.bold = true
  if (options.dim) style.dim = true
  return text(frame, x, y, `${shown} `, style, clip)
}

function drawHeaderRow(
  frame: Frame,
  rect: Rect,
  show: ReturnType<typeof visibleColumns>,
  sortField: SortField,
  sortOrder: SortOrder
): void {
  const whereWidth = Math.max(4, rect.columns - 2 - fixedWidth(show))
  const sort = `sort ${sortField} ${sortOrder === "asc" ? "↑" : "↓"}`
  const tail =
    whereWidth >= sort.length + 18
      ? `${"PROJECT / COMMAND".padEnd(whereWidth - sort.length - 1)}${sort}`
      : "PROJECT / COMMAND"

  let x = rect.x + 1
  x = drawCell(frame, x, rect.y, " ", 1, rect, { color: theme.brand })
  x = drawCell(frame, x, rect.y, "PORT", 6, rect, { color: theme.overlay, bold: true })
  if (show.proto)
    x = drawCell(frame, x, rect.y, "PROTO", 5, rect, { color: theme.overlay, bold: true })
  if (show.bind)
    x = drawCell(frame, x, rect.y, "ADDR", 13, rect, { color: theme.overlay, bold: true })
  if (show.pid) x = drawCell(frame, x, rect.y, "PID", 7, rect, { color: theme.overlay, bold: true })
  x = drawCell(frame, x, rect.y, "PROCESS", show.name, rect, { color: theme.overlay, bold: true })
  if (show.user)
    x = drawCell(frame, x, rect.y, "USER", 11, rect, { color: theme.overlay, bold: true })
  drawCell(frame, x, rect.y, tail, whereWidth, rect, { color: theme.overlay, bold: true })
}

/** Port table with a one-row header. Rows are pre-padded so the selection bar is continuous. */
export function drawTable(
  frame: Frame,
  rect: Rect,
  rows: readonly PortProcess[],
  selectedIndex: number,
  offset: number,
  maxVisible: number,
  sortField: SortField,
  sortOrder: SortOrder,
  udpHidden: number
): void {
  if (rect.rows <= 0 || rect.columns <= 0) return

  let usersVary = false
  let firstUser: string | undefined
  for (let i = 0; i < rows.length; i++) {
    if (i === 0) firstUser = rows[i].user
    else if (rows[i].user !== firstUser) {
      usersVary = true
      break
    }
  }
  const show = visibleColumns(rect.columns, usersVary)
  drawHeaderRow(frame, rect, show, sortField, sortOrder)

  const visible = rows.slice(offset, offset + Math.max(0, maxVisible))
  const whereWidth = Math.max(4, rect.columns - 2 - fixedWidth(show))

  for (let i = 0; i < visible.length; i++) {
    const row = visible[i]
    const y = rect.y + 1 + i
    if (y >= rect.y + rect.rows) break
    const selected = offset + i === selectedIndex
    const bg = selected ? theme.selection : undefined
    if (selected) paint(frame, { x: rect.x, y, columns: rect.columns, rows: 1 }, { bg })

    let x = rect.x + 1
    x = drawCell(frame, x, y, selected ? "▌" : " ", 1, rect, { color: theme.brand, bg })
    x = drawCell(frame, x, y, String(row.port), 6, rect, {
      color: portColor(row.port),
      bold: true,
      bg
    })
    if (show.proto) {
      x = drawCell(frame, x, y, row.protocol, 5, rect, { color: theme.overlay, bg })
    }
    if (show.bind) {
      x = drawCell(frame, x, y, bindLabel(row), 13, rect, { color: bindColor(row), bg })
    }
    if (show.pid) {
      x = drawCell(frame, x, y, row.pid > 0 ? String(row.pid) : "-", 7, rect, {
        color: theme.overlay,
        bg
      })
    }
    x = drawCell(frame, x, y, row.processName, show.name, rect, {
      color: selected ? theme.white : theme.blue,
      bold: selected,
      bg
    })
    if (show.user) {
      x = drawCell(frame, x, y, row.user ?? "-", 11, rect, { color: theme.overlay, bg })
    }
    drawCell(frame, x, y, whereOf(row), whereWidth, rect, {
      color: selected ? theme.faint : theme.overlay,
      dim: !selected && !row.cwd,
      bg,
      middle: true
    })
  }

  if (rows.length === 0) {
    const message =
      udpHidden > 0
        ? `No TCP ports match (${udpHidden} UDP port${udpHidden === 1 ? "" : "s"} hidden — press t)`
        : "No listening ports found"
    text(
      frame,
      rect.x + 2,
      rect.y + 2,
      truncate(message, rect.columns - 2),
      { fg: theme.overlay },
      rect
    )
  }
}

/** One-line summary of the selected process, so details need no keypress. */
export function drawPeek(
  frame: Frame,
  rect: Rect,
  row: PortProcess | undefined,
  scrollHint: string
): void {
  if (rect.rows <= 0 || rect.columns <= 4) return
  if (!row) {
    text(frame, rect.x + 2, rect.y, " ", { fg: theme.overlay }, rect)
    return
  }

  const facts = [
    `pid ${row.pid > 0 ? row.pid : "?"}`,
    row.protocol,
    bindLabel(row),
    `up ${formatUptime(row.elapsed)}`,
    row.cpu !== undefined ? `cpu ${row.cpu}%` : null,
    whereOf(row)
  ].filter((value) => value !== null) as string[]

  const hint = scrollHint ? ` ${scrollHint}` : ""
  const visibleFacts = rect.columns < 70 ? facts.slice(0, 3) : facts
  const line = `▌ ${row.processName} · ${visibleFacts.join(" · ")}`
  const lineWidth = Math.max(8, rect.columns - 4 - hint.length)

  drawSpans(frame, rect.x + 2, rect.y, { ...rect, columns: lineWidth }, [
    { text: fit(line, lineWidth), fg: theme.subtext }
  ])
  if (hint) {
    text(
      frame,
      Math.max(rect.x + 2, rect.x + rect.columns - 1 - hint.length),
      rect.y,
      hint,
      { fg: theme.overlay },
      rect
    )
  }
}
