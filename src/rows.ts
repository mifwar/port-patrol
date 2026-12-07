import { fuzzySearch } from "./utils/filter.ts"
import { keyOf } from "./utils/format.ts"
import type { PortProcess, SortField, SortOrder } from "./types/index.ts"

const SORT_FIELDS: SortField[] = ["port", "pid", "name"]

/** Filter queries are typed or pasted: keep them single-line and short. */
export function sanitize(input: string): string {
  return input
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .slice(0, 64)
}

export function countUdp(rows: readonly PortProcess[]): number {
  return rows.filter((row) => row.protocol === "UDP").length
}

export function nextSortField(field: SortField): SortField {
  return SORT_FIELDS[(SORT_FIELDS.indexOf(field) + 1) % SORT_FIELDS.length]
}

function sortRows(rows: readonly PortProcess[], field: SortField, order: SortOrder): PortProcess[] {
  const direction = order === "asc" ? 1 : -1
  return [...rows].sort((a, b) => {
    const compare =
      field === "port"
        ? a.port - b.port
        : field === "pid"
          ? a.pid - b.pid
          : a.processName.localeCompare(b.processName)
    return compare * direction || a.port - b.port
  })
}

/**
 * Apply the UDP toggle, filter and sort in one place. Exact substring matches
 * win; fuzzy ranking only runs when no row contains the query as typed.
 */
export function visibleRows(
  ports: readonly PortProcess[],
  query: string,
  showUdp: boolean,
  field: SortField,
  order: SortOrder
): PortProcess[] {
  const pool = showUdp ? ports : ports.filter((row) => row.protocol !== "UDP")
  const needle = query.trim().toLowerCase()
  let result = pool

  if (needle) {
    const direct = pool.filter(
      (row) =>
        String(row.port).includes(needle) ||
        [row.processName, row.command, row.cwd, row.user].some((value) =>
          value?.toLowerCase().includes(needle)
        )
    )
    result = direct.length > 0 ? direct : fuzzySearch(pool, needle)
  }

  return sortRows(result, field, order)
}

/** The highlighted index, anchored to the same process across live refreshes. */
export function selectedIndex(
  rows: readonly PortProcess[],
  selectedKey: string | null,
  cursor: number
): number {
  if (selectedKey) {
    const found = rows.findIndex((row) => keyOf(row) === selectedKey)
    if (found >= 0) return found
  }
  return Math.min(cursor, Math.max(0, rows.length - 1))
}

/** Scroll the minimal amount that keeps `index` inside the window. */
export function clampOffset(
  offset: number,
  index: number,
  maxVisible: number,
  length: number
): number {
  const maxOffset = Math.max(0, length - maxVisible)
  if (index < offset) return Math.min(index, maxOffset)
  if (index >= offset + maxVisible) return Math.min(index - maxVisible + 1, maxOffset)
  return Math.min(offset, maxOffset)
}
