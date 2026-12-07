import type { Rect } from "tui"

export interface ScreenLayout {
  header: Rect
  divider: Rect
  search: Rect | null
  body: Rect
  peek: Rect | null
  statusDivider: Rect
  status: Rect
  /** Rows available for the table itself, after its header row. */
  listHeight: number
}

/**
 * Split the terminal into the fixed chrome and the one flexible body.
 * The peek line appears only on tall-enough screens and never over a modal.
 */
export function computeLayout(rect: Rect, searching: boolean, modal: boolean): ScreenLayout {
  const showPeek = !modal && rect.rows >= 14
  const statusY = rect.rows - 1
  const statusDividerY = rect.rows - 2
  const bodyTop = 2 + (searching ? 1 : 0)
  const bodyBottom = statusDividerY - (showPeek ? 1 : 0)

  const body: Rect = {
    x: 0,
    y: bodyTop,
    columns: rect.columns,
    rows: Math.max(0, bodyBottom - bodyTop)
  }

  return {
    header: { x: 0, y: 0, columns: rect.columns, rows: 1 },
    divider: { x: 0, y: 1, columns: rect.columns, rows: 1 },
    search: searching ? { x: 0, y: 2, columns: rect.columns, rows: 1 } : null,
    body,
    peek: showPeek ? { x: 0, y: statusDividerY - 1, columns: rect.columns, rows: 1 } : null,
    statusDivider: { x: 0, y: statusDividerY, columns: rect.columns, rows: 1 },
    status: { x: 0, y: statusY, columns: rect.columns, rows: 1 },
    listHeight: Math.max(1, body.rows - 1)
  }
}
