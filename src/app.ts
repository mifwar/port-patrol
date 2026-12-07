import { paint, type Frame, type Key } from "tui"
import { commandFor, editLine, keyName } from "./keymap.ts"
import type {
  DetailLine,
  PortProcess,
  ScanResult,
  SortField,
  SortOrder,
  ViewMode
} from "./types/index.ts"
import { fuzzySearch } from "./utils/filter.ts"
import { formatAge, keyOf, whereOf } from "./utils/format.ts"
import { getProcessDetails, killProcess, scanPorts } from "./utils/process.ts"
import { theme } from "./utils/theme.ts"
import { drawDivider } from "./views/draw.ts"
import { drawHeader, drawSearchInput, drawStatusBar, drawTooSmall } from "./views/chrome.ts"
import { drawPeek, drawTable } from "./views/list.ts"
import { drawDetailsModal, drawHelpModal, drawKillModal, type HelpState } from "./views/modals.ts"

const SORT_FIELDS: SortField[] = ["port", "pid", "name"]

interface Message {
  text: string
  type: "info" | "success" | "error"
}

interface KillTarget {
  row: PortProcess
  force: boolean
}

interface State {
  scan: ScanResult | null
  scanning: boolean
  message: Message | null
  mode: ViewMode
  search: string
  sortField: SortField
  sortOrder: SortOrder
  showUdp: boolean
  live: boolean
  cursor: number
  selectedKey: string | null
  scroll: number
  killTarget: KillTarget | null
  detailsTarget: PortProcess | null
  details: { lines: DetailLine[]; loading: boolean }
  detailsOffset: number
  help: HelpState
  helpMax: number
  detailsMax: number
  now: number
}

export interface AppDeps {
  scanPorts?: () => Promise<ScanResult>
  killProcess?: (pid: number, force: boolean) => ReturnType<typeof killProcess>
  getProcessDetails?: (row: PortProcess) => Promise<DetailLine[]>
  refreshMs?: number
  toastMs?: number
}

export interface AppController {
  view: (frame: Frame) => void
  keys: (key: Key, frame: Frame) => boolean
  bind: (redraw: () => void, exit: (code?: number) => void) => void
  start: () => Promise<void>
  dispose: () => void
  getState: () => Readonly<State>
}

/** Filter queries are typed or pasted: keep them single-line and short. */
function sanitize(input: string): string {
  return input
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .slice(0, 64)
}

function sortRows(rows: PortProcess[], field: SortField, order: SortOrder): PortProcess[] {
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

function clampOffset(offset: number, index: number, maxVisible: number, length: number): number {
  const maxOffset = Math.max(0, length - maxVisible)
  if (index < offset) return Math.min(index, maxOffset)
  if (index >= offset + maxVisible) return Math.min(index - maxVisible + 1, maxOffset)
  return Math.min(offset, maxOffset)
}

function currentUser(): string | undefined {
  return process.env.USER ?? process.env.USERNAME ?? undefined
}

export function createPortPatrolApp(
  initialPort?: number,
  watch = true,
  deps: AppDeps = {}
): AppController {
  const scanFn = deps.scanPorts ?? scanPorts
  const killFn = deps.killProcess ?? killProcess
  const detailsFn = deps.getProcessDetails ?? getProcessDetails
  const refreshMs = deps.refreshMs ?? 2000
  const toastMs = deps.toastMs ?? 3000

  const state: State = {
    scan: null,
    scanning: false,
    message: null,
    mode: "list",
    search: initialPort ? String(initialPort) : "",
    sortField: "port",
    sortOrder: "asc",
    showUdp: true,
    live: watch,
    cursor: 0,
    selectedKey: null,
    scroll: 0,
    killTarget: null,
    detailsTarget: null,
    details: { lines: [], loading: false },
    detailsOffset: 0,
    help: { offset: 0 },
    helpMax: 0,
    detailsMax: 0,
    now: Date.now()
  }

  let redrawFn: () => void = () => {}
  let exitFn: (code?: number) => void = () => {}
  let toastTimer: ReturnType<typeof setTimeout> | null = null
  let liveTimer: ReturnType<typeof setInterval> | null = null
  let detailsRequest = 0
  let listHeight = 1

  function redraw(): void {
    redrawFn()
  }

  function showMessage(text: string, type: Message["type"] = "info"): void {
    if (toastTimer !== null) clearTimeout(toastTimer)
    state.message = { text, type }
    redraw()
    toastTimer = setTimeout(() => {
      toastTimer = null
      state.message = null
      redraw()
    }, toastMs)
  }

  function allRows(): PortProcess[] {
    return state.scan?.ports ?? []
  }

  function poolRows(): PortProcess[] {
    const all = allRows()
    return state.showUdp ? all : all.filter((row) => row.protocol !== "UDP")
  }

  function computeRows(): PortProcess[] {
    const pool = poolRows()
    const query = state.search.trim()
    let result = pool
    if (query) {
      // Exact substring matches first; fuzzy only as a fallback for typos, so
      // "postgre" does not pull in loose matches like "replicatord".
      const needle = query.toLowerCase()
      const direct = pool.filter(
        (row) =>
          String(row.port).includes(needle) ||
          [row.processName, row.command, row.cwd, row.user].some((value) =>
            value?.toLowerCase().includes(needle)
          )
      )
      result = direct.length > 0 ? direct : fuzzySearch(pool, query)
    }
    return sortRows(result, state.sortField, state.sortOrder)
  }

  function selectedIndex(rows: readonly PortProcess[]): number {
    if (state.selectedKey) {
      const found = rows.findIndex((row) => keyOf(row) === state.selectedKey)
      if (found >= 0) return found
    }
    return Math.min(state.cursor, Math.max(0, rows.length - 1))
  }

  function select(index: number, rows: readonly PortProcess[]): void {
    const next = Math.max(0, Math.min(index, rows.length - 1))
    state.cursor = next
    state.selectedKey = rows[next] ? keyOf(rows[next]) : null
    state.scroll = clampOffset(state.scroll, next, listHeight, rows.length)
    redraw()
  }

  async function refresh(): Promise<void> {
    if (state.scanning) return
    state.scanning = true
    redraw()
    try {
      const result = await scanFn()
      state.scan = result
      state.now = Date.now()
      // A dialog whose process is gone must not leave the list input disabled.
      if (
        state.mode === "kill" &&
        state.killTarget &&
        !result.ports.some((row) => keyOf(row) === keyOf(state.killTarget!.row))
      ) {
        state.killTarget = null
        state.mode = "list"
      }
      if (
        state.mode === "details" &&
        state.detailsTarget &&
        !result.ports.some((row) => keyOf(row) === keyOf(state.detailsTarget!))
      ) {
        state.detailsTarget = null
        state.mode = "list"
      }
    } finally {
      state.scanning = false
      redraw()
    }
  }

  function isRoot(): boolean {
    return typeof process.getuid === "function" && process.getuid() === 0
  }

  function canSignal(row: PortProcess): boolean {
    const user = currentUser()
    return isRoot() || !row.user || !user || row.user === user
  }

  function openDetails(row: PortProcess): void {
    const request = ++detailsRequest
    state.detailsTarget = row
    state.details = { lines: [], loading: true }
    state.detailsOffset = 0
    state.mode = "details"
    redraw()
    void detailsFn(row).then((lines) => {
      if (detailsRequest !== request) return
      state.details = { lines, loading: false }
      redraw()
    })
  }

  function confirmKill(force: boolean): void {
    const target = state.killTarget?.row
    state.killTarget = null
    state.mode = "list"
    if (!target) {
      redraw()
      return
    }

    const result = killFn(target.pid, force)
    if (result.success) {
      showMessage(
        `Sent ${force ? "SIGKILL" : "SIGTERM"} to ${target.processName} (pid ${target.pid}) — port ${target.port}`,
        "success"
      )
      setTimeout(() => void refresh(), 400)
    } else {
      showMessage(result.error ?? "Failed to kill process", "error")
      if (result.hint) setTimeout(() => showMessage(result.hint!, "info"), toastMs)
    }
  }

  function copySelected(frame: Frame): void {
    const rows = computeRows()
    const row = rows[selectedIndex(rows)]
    if (!row) return
    const text = whereOf(row)
    frame.copy(text)
    showMessage(`Copied: ${text}`, "success")
  }

  function searchKey(key: Key): boolean {
    const name = keyName(key)
    if (name === "esc") {
      if (state.search) state.search = ""
      else state.mode = "list"
      state.scroll = 0
      redraw()
      return true
    }
    if (name === "enter") {
      state.mode = "list"
      redraw()
      return true
    }
    const rows = computeRows()
    if (name === "down" || name === "ctrl-n") {
      select(selectedIndex(rows) + 1, rows)
      return true
    }
    if (name === "up" || name === "ctrl-p") {
      select(selectedIndex(rows) - 1, rows)
      return true
    }
    const value = editLine(state.search, key)
    if (value !== null) {
      state.search = sanitize(value)
      state.scroll = 0
      redraw()
    }
    return true
  }

  function killKey(key: Key): boolean {
    const name = keyName(key)
    if (name === "esc" || name === "n") {
      state.killTarget = null
      state.mode = "list"
      redraw()
      return true
    }
    if (name === "y" || name === "enter") {
      confirmKill(state.killTarget?.force ?? false)
      return true
    }
    if (name === "f" && state.killTarget) {
      state.killTarget.force = !state.killTarget.force
      redraw()
    }
    return true
  }

  function helpKey(key: Key): boolean {
    const name = keyName(key)
    if (name === "esc" || name === "?" || name === "q") {
      state.mode = "list"
      redraw()
      return true
    }
    if (name === "j" || name === "down") {
      state.help.offset = Math.min(state.help.offset + 1, state.helpMax)
      redraw()
    } else if (name === "k" || name === "up") {
      state.help.offset = Math.max(0, state.help.offset - 1)
      redraw()
    }
    return true
  }

  function detailsKey(key: Key): boolean {
    const name = keyName(key)
    if (name === "esc" || name === "i" || name === "q") {
      state.mode = "list"
      state.detailsTarget = null
      redraw()
      return true
    }
    if (name === "j" || name === "down") {
      state.detailsOffset = Math.min(state.detailsOffset + 1, state.detailsMax)
      redraw()
    } else if (name === "k" || name === "up") {
      state.detailsOffset = Math.max(0, state.detailsOffset - 1)
      redraw()
    }
    return true
  }

  function listKey(key: Key, frame: Frame): boolean {
    const rows = computeRows()
    const index = selectedIndex(rows)
    const selected = rows[index]

    if (key.name === "paste") {
      state.search = sanitize(key.text)
      state.mode = "search"
      state.scroll = 0
      redraw()
      return true
    }

    const command = commandFor(key)
    if (!command) return false

    switch (command) {
      case "down":
        select(index + 1, rows)
        break
      case "up":
        select(index - 1, rows)
        break
      case "top":
        select(0, rows)
        break
      case "bottom":
        select(rows.length - 1, rows)
        break
      case "filter":
        state.mode = "search"
        redraw()
        break
      case "kill":
        if (selected) {
          state.killTarget = { row: selected, force: false }
          state.mode = "kill"
          redraw()
        }
        break
      case "forceKill":
        if (selected) {
          state.killTarget = { row: selected, force: true }
          state.mode = "kill"
          redraw()
        }
        break
      case "details":
        if (selected) openDetails(selected)
        break
      case "copy":
        copySelected(frame)
        break
      case "rescan":
        void refresh()
        showMessage("Rescanning…")
        break
      case "toggleLive":
        state.live = !state.live
        showMessage(state.live ? "Live refresh on" : "Live refresh paused")
        break
      case "toggleUdp": {
        const udp = allRows().filter((row) => row.protocol === "UDP").length
        state.showUdp = !state.showUdp
        state.scroll = 0
        showMessage(state.showUdp ? "Showing UDP ports" : `Hiding ${udp} UDP ports`)
        break
      }
      case "sortField": {
        const at = SORT_FIELDS.indexOf(state.sortField)
        state.sortField = SORT_FIELDS[(at + 1) % SORT_FIELDS.length]
        showMessage(`Sorting by ${state.sortField}`)
        break
      }
      case "sortOrder":
        state.sortOrder = state.sortOrder === "asc" ? "desc" : "asc"
        showMessage(`Sort ${state.sortOrder}`)
        break
      case "help":
        state.help.offset = 0
        state.mode = "help"
        redraw()
        break
      case "quit":
        exitFn(0)
        break
    }
    return true
  }

  function keys(key: Key, frame: Frame): boolean {
    if (keyName(key) === "ctrl-c") {
      exitFn(0)
      return true
    }
    if (state.mode === "search") return searchKey(key)
    if (state.mode === "kill") return killKey(key)
    if (state.mode === "help") return helpKey(key)
    if (state.mode === "details") return detailsKey(key)
    return listKey(key, frame)
  }

  function view(frame: Frame): void {
    const { rect } = frame
    paint(frame, rect, { bg: theme.bg })

    if (rect.columns < 40 || rect.rows < 8) {
      drawTooSmall(frame, rect, rect.columns, rect.rows)
      return
    }

    const searching = state.mode === "search" || state.search.length > 0
    const modal = state.mode === "kill" || state.mode === "help" || state.mode === "details"
    const showPeek = !modal && rect.rows >= 14
    const rows = computeRows()
    const all = allRows()

    // A live refresh can remove or reorder rows; keep the selection on the same process.
    if (
      rows.length > 0 &&
      (!state.selectedKey || !rows.some((row) => keyOf(row) === state.selectedKey))
    ) {
      state.selectedKey = keyOf(rows[Math.min(state.cursor, rows.length - 1)])
    }
    const index = selectedIndex(rows)

    const headerRect = { x: 0, y: 0, columns: rect.columns, rows: 1 }
    const dividerRect = { x: 0, y: 1, columns: rect.columns, rows: 1 }
    const searchRect = { x: 0, y: 2, columns: rect.columns, rows: 1 }
    const bodyTop = 2 + (searching ? 1 : 0)
    const statusY = rect.rows - 1
    const statusDividerY = rect.rows - 2
    const peekY = statusDividerY - 1
    const bodyBottom = statusDividerY - (showPeek ? 1 : 0)
    const bodyRect = {
      x: 0,
      y: bodyTop,
      columns: rect.columns,
      rows: Math.max(0, bodyBottom - bodyTop)
    }

    const hints =
      rect.columns >= 104
        ? "↑↓ move · / filter · ⏎ kill · i details · c copy · r rescan · w live · t udp · s sort · ? help · q quit"
        : rect.columns >= 72
          ? "↑↓ · / filter · ⏎ kill · i details · ? help · q quit"
          : "↑↓ · / · ⏎ · ? · q"

    drawHeader(
      frame,
      headerRect,
      rows.length,
      all.length,
      state.live,
      state.scanning,
      state.scan ? formatAge(state.scan.scannedAt, state.now) : "…"
    )
    drawDivider(frame, dividerRect, theme.border)

    if (searching) drawSearchInput(frame, searchRect, state.search, rows.length)

    if (state.mode === "kill" && state.killTarget) {
      drawKillModal(
        frame,
        bodyRect,
        state.killTarget.row,
        canSignal(state.killTarget.row),
        state.killTarget.force
      )
    } else if (state.mode === "help") {
      state.helpMax = drawHelpModal(frame, bodyRect, state.help)
    } else if (state.mode === "details" && state.detailsTarget) {
      state.detailsMax = drawDetailsModal(
        frame,
        bodyRect,
        state.detailsTarget,
        state.details.lines,
        state.details.loading,
        state.detailsOffset
      )
    } else {
      listHeight = Math.max(1, bodyRect.rows - 1)
      state.scroll = clampOffset(state.scroll, index, listHeight, rows.length)
      const udpHidden =
        state.search.trim() && rows.length === 0 && !state.showUdp
          ? all.filter((row) => row.protocol === "UDP").length
          : 0

      drawTable(
        frame,
        bodyRect,
        rows,
        index,
        state.scroll,
        listHeight,
        state.sortField,
        state.sortOrder,
        udpHidden
      )
      if (showPeek) {
        const scrollHint =
          rows.length > listHeight
            ? `${state.scroll > 0 ? `↑${state.scroll} ` : ""}${state.scroll + listHeight < rows.length ? `↓${rows.length - state.scroll - listHeight} ` : ""}${index + 1}/${rows.length}`
            : ""
        drawPeek(frame, { x: 0, y: peekY, columns: rect.columns, rows: 1 }, rows[index], scrollHint)
      }
    }

    drawDivider(frame, { x: 0, y: statusDividerY, columns: rect.columns, rows: 1 }, theme.border)
    drawStatusBar(
      frame,
      { x: 0, y: statusY, columns: rect.columns, rows: 1 },
      hints,
      state.scan?.error ?? state.message?.text ?? null,
      state.scan?.error ? "error" : (state.message?.type ?? "info")
    )
  }

  return {
    view,
    keys,
    bind(redraw, exit) {
      redrawFn = redraw
      exitFn = exit
    },
    async start() {
      await refresh()
      liveTimer = setInterval(() => {
        if (state.live) void refresh()
      }, refreshMs)
    },
    dispose() {
      if (toastTimer !== null) clearTimeout(toastTimer)
      if (liveTimer !== null) clearInterval(liveTimer)
      toastTimer = null
      liveTimer = null
    },
    getState() {
      return state
    }
  }
}
