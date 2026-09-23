import { Box, Text } from "ink"
import type { PortProcess, SortField, SortOrder } from "../types/index.js"
import {
  bindColor,
  bindLabel,
  fit,
  fitMiddle,
  formatUptime,
  keyOf,
  portColor,
  whereOf
} from "../utils/format.js"

interface Props {
  rows: PortProcess[]
  selectedIndex: number
  offset: number
  maxVisible: number
  width: number
  sortField: SortField
  sortOrder: SortOrder
  udpHidden: number
}

/**
 * Cells are padded to their column width (gap included), so the selected row
 * reads as one continuous bar: Ink only colors text, not Box backgrounds,
 * hence no flex Box columns here.
 */
interface CellProps {
  text: string
  width: number
  color?: string
  bold?: boolean
  dim?: boolean
  bg?: string
  middle?: boolean
}

function Cell({ text, width, color, bold, dim, bg, middle }: CellProps) {
  const value = middle ? fitMiddle(text, width) : fit(text, width)
  return (
    <Text color={color} bold={bold} dimColor={dim} backgroundColor={bg} wrap="truncate">
      {value}{" "}
    </Text>
  )
}

function visibleColumns(width: number, usersVary: boolean) {
  return {
    proto: width >= 78,
    pid: width >= 92,
    user: width >= 104 && usersVary,
    bind: width >= 68,
    name: width >= 110 ? 22 : 18
  }
}

function Row({
  row,
  selected,
  width,
  show
}: {
  row: PortProcess
  selected: boolean
  width: number
  show: ReturnType<typeof visibleColumns>
}) {
  const bg = selected ? "#1e293b" : undefined
  const used =
    1 +
    1 + // marker + gap
    6 +
    1 + // port
    (show.proto ? 5 + 1 : 0) +
    (show.bind ? 13 + 1 : 0) +
    (show.pid ? 7 + 1 : 0) +
    show.name +
    1 +
    (show.user ? 11 + 1 : 0)
  const whereWidth = Math.max(4, width - 2 - used)

  return (
    <Box paddingX={1}>
      <Cell text={selected ? "▌" : " "} width={1} color="#f87171" bg={bg} />
      <Cell text={String(row.port)} width={6} color={portColor(row.port)} bold bg={bg} />
      {show.proto && <Cell text={row.protocol} width={5} color="#6b7280" bg={bg} />}
      {show.bind && <Cell text={bindLabel(row)} width={13} color={bindColor(row)} bg={bg} />}
      {show.pid && (
        <Cell text={row.pid > 0 ? String(row.pid) : "-"} width={7} color="#6b7280" bg={bg} />
      )}
      <Cell
        text={row.processName}
        width={show.name}
        color={selected ? "#f8fafc" : "#60a5fa"}
        bold={selected}
        bg={bg}
      />
      {show.user && <Cell text={row.user ?? "-"} width={11} color="#6b7280" bg={bg} />}
      <Cell
        text={whereOf(row)}
        width={whereWidth}
        color={selected ? "#cbd5e1" : "#6b7280"}
        dim={!selected && !row.cwd}
        bg={bg}
        middle
      />
    </Box>
  )
}

function HeaderRow({
  width,
  show,
  sortField,
  sortOrder
}: {
  width: number
  show: ReturnType<typeof visibleColumns>
  sortField: SortField
  sortOrder: SortOrder
}) {
  const used =
    1 +
    1 +
    6 +
    1 +
    (show.proto ? 5 + 1 : 0) +
    (show.bind ? 13 + 1 : 0) +
    (show.pid ? 7 + 1 : 0) +
    show.name +
    1 +
    (show.user ? 11 + 1 : 0)
  const whereWidth = Math.max(4, width - 2 - used)
  const sort = `sort ${sortField} ${sortOrder === "asc" ? "↑" : "↓"}`
  const tail =
    whereWidth >= sort.length + 18
      ? `${"PROJECT / COMMAND".padEnd(whereWidth - sort.length - 1)}${sort}`
      : "PROJECT / COMMAND"

  return (
    <Box paddingX={1}>
      <Cell text=" " width={1} />
      <Cell text="PORT" width={6} color="#6b7280" bold />
      {show.proto && <Cell text="PROTO" width={5} color="#6b7280" bold />}
      {show.bind && <Cell text="ADDR" width={13} color="#6b7280" bold />}
      {show.pid && <Cell text="PID" width={7} color="#6b7280" bold />}
      <Cell text="PROCESS" width={show.name} color="#6b7280" bold />
      {show.user && <Cell text="USER" width={11} color="#6b7280" bold />}
      <Cell text={tail} width={whereWidth} color="#6b7280" bold />
    </Box>
  )
}

export function ProcessList({
  rows,
  selectedIndex,
  offset,
  maxVisible,
  width,
  sortField,
  sortOrder,
  udpHidden
}: Props) {
  const visible = rows.slice(offset, offset + maxVisible)
  const usersVary = new Set(rows.map((row) => row.user)).size > 1
  const show = visibleColumns(width, usersVary)

  return (
    <Box flexDirection="column">
      <HeaderRow width={width} show={show} sortField={sortField} sortOrder={sortOrder} />

      {visible.map((row, index) => (
        <Row
          key={keyOf(row)}
          row={row}
          selected={offset + index === selectedIndex}
          width={width}
          show={show}
        />
      ))}

      {rows.length === 0 && (
        <Box paddingX={2} marginTop={1}>
          <Text color="#6b7280">
            {udpHidden > 0
              ? `No TCP ports match (${udpHidden} UDP port${udpHidden === 1 ? "" : "s"} hidden — press t)`
              : "No listening ports found"}
          </Text>
        </Box>
      )}
    </Box>
  )
}

/** One-line summary of the selected process, so details need no keypress. */
export function PeekLine({
  row,
  width,
  scrollHint
}: {
  row?: PortProcess
  width: number
  scrollHint?: string
}) {
  if (!row) return <Text> </Text>

  const facts = [
    `pid ${row.pid > 0 ? row.pid : "?"}`,
    row.protocol,
    bindLabel(row),
    `up ${formatUptime(row.elapsed)}`,
    row.cpu !== undefined ? `cpu ${row.cpu}%` : null,
    whereOf(row)
  ].filter(Boolean) as string[]

  const hint = scrollHint ? ` ${scrollHint}` : ""
  const text = `▌ ${row.processName} · ${facts.slice(0, width < 70 ? 3 : facts.length).join(" · ")}`

  // Pre-truncated string instead of nested flex boxes: nested wrapping text
  // measures as two rows and silently steals a line from the list.
  return (
    <Box paddingX={2} justifyContent="space-between">
      <Text color="#6b7280" wrap="truncate">
        <Text color="#94a3b8">{fit(text, Math.max(8, width - 4 - hint.length))}</Text>
      </Text>
      {hint ? <Text color="#6b7280">{hint}</Text> : null}
    </Box>
  )
}
