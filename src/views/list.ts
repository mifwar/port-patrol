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

interface CellOptions {
  color?: Color
  bold?: boolean
  dim?: boolean
  bg?: Color
  middle?: boolean
  align?: "left" | "right"
  /** Substring to draw in the accent color, case-insensitive. */
  highlight?: string
}

/** Split `value` into plain and matched runs for the active filter. */
function highlightRuns(value: string, query: string): Array<{ text: string; hit: boolean }> {
  const needle = query.trim().toLowerCase()
  if (!needle) return [{ text: value, hit: false }]

  const hay = value.toLowerCase()
  const runs: Array<{ text: string; hit: boolean }> = []
  let at = 0
  while (at < value.length) {
    const found = hay.indexOf(needle, at)
    if (found < 0) {
      runs.push({ text: value.slice(at), hit: false })
      break
    }
    if (found > at) runs.push({ text: value.slice(at, found), hit: false })
    runs.push({ text: value.slice(found, found + needle.length), hit: true })
    at = found + needle.length
  }
  return runs
}

function drawCell(
  frame: Frame,
  x: number,
  y: number,
  value: string,
  width: number,
  clip: Rect,
  options: CellOptions = {}
): number {
  const shown = options.middle ? fitMiddle(value, width) : fit(value, width)
  const content = shown.trimEnd()
  const start = options.align === "right" ? x + Math.max(0, width - content.length) : x

  const style: StyleInput = {}
  if (options.color !== undefined) style.fg = options.color
  if (options.bg !== undefined) style.bg = options.bg
  if (options.bold) style.bold = true
  if (options.dim) style.dim = true

  if (options.highlight && options.highlight.trim()) {
    let cursor = start
    for (const run of highlightRuns(content, options.highlight)) {
      const runStyle: StyleInput = run.hit ? { fg: theme.amber, bold: true, bg: options.bg } : style
      cursor = text(frame, cursor, y, run.text, runStyle, clip)
    }
  } else {
    text(frame, start, y, content, style, clip)
  }
  return x + width + 1
}

/** The sort column gets an arrow; other headers stay quiet. */
function headerLabel(field: SortField, active: SortField, label: string, order: SortOrder): string {
  return field === active ? `${label} ${order === "asc" ? "↑" : "↓"}` : label
}

function drawHeaderRow(
  frame: Frame,
  rect: Rect,
  show: ReturnType<typeof visibleColumns>,
  sortField: SortField,
  sortOrder: SortOrder
): void {
  const whereWidth = Math.max(4, rect.columns - 2 - fixedWidth(show))
  const active = (field: SortField) => ({
    color: field === sortField ? theme.text : theme.overlay,
    bold: true
  })

  let x = rect.x + 1
  x = drawCell(frame, x, rect.y, " ", 1, rect, { color: theme.brand })
  x = drawCell(frame, x, rect.y, headerLabel("port", sortField, "PORT", sortOrder), 6, rect, {
    ...active("port"),
    align: "right"
  })
  if (show.proto) {
    x = drawCell(frame, x, rect.y, "PROTO", 5, rect, { color: theme.overlay, bold: true })
  }
  if (show.bind) {
    x = drawCell(frame, x, rect.y, "ADDR", 13, rect, { color: theme.overlay, bold: true })
  }
  if (show.pid) {
    x = drawCell(frame, x, rect.y, headerLabel("pid", sortField, "PID", sortOrder), 7, rect, {
      ...active("pid"),
      align: "right"
    })
  }
  x = drawCell(
    frame,
    x,
    rect.y,
    headerLabel("name", sortField, "PROCESS", sortOrder),
    show.name,
    rect,
    active("name")
  )
  if (show.user) {
    x = drawCell(frame, x, rect.y, "USER", 11, rect, { color: theme.overlay, bold: true })
  }
  drawCell(frame, x, rect.y, "PROJECT / COMMAND", whereWidth, rect, {
    color: theme.overlay,
    bold: true
  })
}

/** Port table with a one-row header. Cells are padded so the selection bar is continuous. */
export function drawTable(
  frame: Frame,
  rect: Rect,
  rows: readonly PortProcess[],
  selectedIndex: number,
  offset: number,
  maxVisible: number,
  sortField: SortField,
  sortOrder: SortOrder,
  udpHidden: number,
  highlight: string,
  loading: boolean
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
      bg,
      align: "right",
      highlight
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
        bg,
        align: "right",
        highlight
      })
    }
    x = drawCell(frame, x, y, row.processName, show.name, rect, {
      color: selected ? theme.white : theme.blue,
      bold: selected,
      bg,
      highlight
    })
    if (show.user) {
      x = drawCell(frame, x, y, row.user ?? "-", 11, rect, {
        color: theme.overlay,
        bg,
        highlight
      })
    }
    drawCell(frame, x, y, whereOf(row), whereWidth, rect, {
      color: selected ? theme.faint : theme.overlay,
      dim: !selected && !row.cwd,
      bg,
      middle: true,
      highlight
    })
  }

  if (rows.length === 0) {
    const message = loading
      ? "Scanning ports…"
      : udpHidden > 0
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
