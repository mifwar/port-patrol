import { paint, type Frame, type Key } from "tui"
import { commandFor, editLine, keyName } from "./keymap.ts"
import {
  clampOffset,
  countUdp,
  nextSortField,
  sanitize,
  selectedIndex,
  visibleRows
} from "./rows.ts"
import type {
  DetailLine,
  KillResult,
  PortProcess,
  ScanResult,
  SortField,
  SortOrder,
  ViewMode
} from "./types/index.ts"
import { formatAge, keyOf, whereOf } from "./utils/format.ts"
import { localUrl, openUrl, probeHttp, type HttpProbe } from "./utils/net.ts"
import { getProcessDetails, killProcess, scanPorts } from "./utils/process.ts"
import { theme } from "./utils/theme.ts"
import {
  drawHeader,
  drawSearchInput,
  drawStatusBar,
  drawTooSmall,
  type KeyHint
} from "./views/chrome.ts"
import { drawDivider } from "./views/draw.ts"
import { computeLayout } from "./views/layout.ts"
import { drawPeek, drawTable } from "./views/list.ts"
import { drawDetailsModal, drawHelpModal, drawKillModal } from "./views/modals.ts"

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
  helpOffset: number
  helpMax: number
  detailsMax: number
  now: number
}

export interface AppDeps {
  scanPorts?: () => Promise<ScanResult>
  killProcess?: (pid: number, force: boolean) => KillResult
  getProcessDetails?: (row: PortProcess) => Promise<DetailLine[]>
  openUrl?: (url: string) => Promise<boolean>
  probeHttp?: (url: string) => Promise<HttpProbe>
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
  const openUrlFn = deps.openUrl ?? openUrl
  const probeFn = deps.probeHttp ?? probeHttp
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
    helpOffset: 0,
    helpMax: 0,
    detailsMax: 0,
    now: Date.now()
  }

  let redrawFn: () => void = () => {}
  let exitFn: (code?: number) => void = () => {}
  let toastTimer: ReturnType<typeof setTimeout> | null = null
  let liveTimer: ReturnType<typeof setInterval> | null = null
  let detailsRequest = 0
  let probeRequest = 0
  let listHeight = 1
  let disposed = false

  // Every delayed callback goes through here, so dispose() can cancel all of them.
  const pending = new Set<ReturnType<typeof setTimeout>>()
  function later(ms: number, run: () => void): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      pending.delete(timer)
      run()
    }, ms)
    pending.add(timer)
    return timer
  }

  function redraw(): void {
    if (!disposed) redrawFn()
  }

  function showMessage(text: string, type: Message["type"] = "info"): void {
    if (disposed) return
    if (toastTimer !== null) {
      clearTimeout(toastTimer)
      pending.delete(toastTimer)
    }
    state.message = { text, type }
    redraw()
    toastTimer = later(toastMs, () => {
      toastTimer = null
      state.message = null
      redraw()
    })
  }

  function rowsNow(): PortProcess[] {
    return visibleRows(
      state.scan?.ports ?? [],
      state.search,
      state.showUdp,
      state.sortField,
      state.sortOrder
    )
  }

  function indexNow(rows: readonly PortProcess[]): number {
    return selectedIndex(rows, state.selectedKey, state.cursor)
  }

  function select(index: number, rows: readonly PortProcess[]): void {
    const next = Math.max(0, Math.min(index, rows.length - 1))
    state.cursor = next
    state.selectedKey = rows[next] ? keyOf(rows[next]) : null
    state.scroll = clampOffset(state.scroll, next, listHeight, rows.length)
    redraw()
  }

  function isRoot(): boolean {
    return typeof process.getuid === "function" && process.getuid() === 0
  }

  function canSignal(row: PortProcess): boolean {
    const user = currentUser()
    return isRoot() || !row.user || !user || row.user === user
  }

  async function refresh(): Promise<void> {
    if (state.scanning) return
    state.scanning = true
    redraw()
    try {
      const result = await scanFn()
      if (disposed) return
      state.scan = result
      state.now = Date.now()

      const rows = rowsNow()
      if (!state.selectedKey && rows.length > 0) {
        state.selectedKey = keyOf(rows[Math.min(state.cursor, rows.length - 1)])
      }

      // A dialog whose process is gone must not leave the list input disabled.
      const killTarget = state.killTarget
      if (
        state.mode === "kill" &&
        killTarget &&
        !result.ports.some((row) => keyOf(row) === keyOf(killTarget.row))
      ) {
        state.killTarget = null
        state.mode = "list"
      }

      const detailsTarget = state.detailsTarget
      if (
        state.mode === "details" &&
        detailsTarget &&
        !result.ports.some((row) => keyOf(row) === keyOf(detailsTarget))
      ) {
        state.detailsTarget = null
        state.mode = "list"
      }
    } finally {
      state.scanning = false
      redraw()
    }
  }

  function openDetails(row: PortProcess): void {
    const request = ++detailsRequest
    state.detailsTarget = row
    state.details = { lines: [], loading: true }
    state.detailsOffset = 0
    state.mode = "details"
    redraw()

    void detailsFn(row)
      .then((lines) => {
        if (detailsRequest !== request) return
        state.details = { lines, loading: false }
        redraw()
      })
      .catch((error) => {
        if (detailsRequest !== request) return
        state.details = { lines: [], loading: false }
        showMessage(
          `Details unavailable: ${error instanceof Error ? error.message : String(error)}`,
          "error"
        )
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
      later(400, () => void refresh())
    } else {
      showMessage(result.error ?? "Failed to kill process", "error")
      const hint = result.hint
      if (hint) later(toastMs, () => showMessage(hint, "info"))
    }
  }

  function currentRow(): PortProcess | undefined {
    const rows = rowsNow()
    return rows[indexNow(rows)]
  }

  function copySelected(frame: Frame): void {
    const row = currentRow()
    if (!row) return
    const value = whereOf(row)
    frame.copy(value)
    showMessage(`Copied: ${value}`, "success")
  }

  function copyUrl(frame: Frame): void {
    const row = currentRow()
    if (!row) return
    const url = localUrl(row)
    frame.copy(url)
    showMessage(`Copied: ${url}`, "success")
  }

  function openSelectedUrl(): void {
    const row = currentRow()
    if (!row) return
    const url = localUrl(row)
    void openUrlFn(url).then((ok) => {
      showMessage(ok ? `Opened ${url}` : `Could not open ${url}`, ok ? "success" : "error")
    })
  }

  function probeSelected(): void {
    const row = currentRow()
    if (!row) return
    const request = ++probeRequest
    const url = localUrl(row)
    showMessage(`Probing ${url}…`)
    void probeFn(url).then((result) => {
      if (probeRequest !== request) return
      if (result.status === null) {
        showMessage(`Probe failed: ${result.error ?? "no HTTP response"}`, "error")
        return
      }
      showMessage(
        `HTTP ${result.status} · ${result.ms} ms`,
        result.status < 400 ? "success" : "error"
      )
    })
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
    const rows = rowsNow()
    if (name === "down" || name === "ctrl-n") {
      select(indexNow(rows) + 1, rows)
      return true
    }
    if (name === "up" || name === "ctrl-p") {
      select(indexNow(rows) - 1, rows)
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
      state.helpOffset = Math.min(state.helpOffset + 1, state.helpMax)
      redraw()
    } else if (name === "k" || name === "up") {
      state.helpOffset = Math.max(0, Math.min(state.helpOffset - 1, state.helpMax))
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
    const rows = rowsNow()
    const index = indexNow(rows)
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
      case "copyUrl":
        copyUrl(frame)
        break
      case "openUrl":
        openSelectedUrl()
        break
      case "probe":
        probeSelected()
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
        const hidden = countUdp(state.scan?.ports ?? [])
        state.showUdp = !state.showUdp
        state.scroll = 0
        showMessage(state.showUdp ? "Showing UDP ports" : `Hiding ${hidden} UDP ports`)
        break
      }
      case "sortField":
        state.sortField = nextSortField(state.sortField)
        showMessage(`Sorting by ${state.sortField}`)
        break
      case "sortOrder":
        state.sortOrder = state.sortOrder === "asc" ? "desc" : "asc"
        showMessage(`Sort ${state.sortOrder}`)
        break
      case "help":
        state.helpOffset = 0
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
    const layout = computeLayout(rect, searching, modal)
    const rows = rowsNow()
    const all = state.scan?.ports ?? []
    const index = indexNow(rows)

    drawHeader(
      frame,
      layout.header,
      rows.length,
      all.length,
      state.live,
      state.scanning,
      state.scan ? formatAge(state.scan.scannedAt, state.now) : "…"
    )
    drawDivider(frame, layout.divider, theme.border)
    if (layout.search) drawSearchInput(frame, layout.search, state.search, rows.length)

    if (state.mode === "kill" && state.killTarget) {
      drawKillModal(
        frame,
        layout.body,
        state.killTarget.row,
        canSignal(state.killTarget.row),
        state.killTarget.force
      )
    } else if (state.mode === "help") {
      state.helpMax = drawHelpModal(frame, layout.body, state.helpOffset)
    } else if (state.mode === "details" && state.detailsTarget) {
      state.detailsMax = drawDetailsModal(
        frame,
        layout.body,
        state.detailsTarget,
        state.details.lines,
        state.details.loading,
        state.detailsOffset
      )
    } else {
      listHeight = layout.listHeight
      state.scroll = clampOffset(state.scroll, index, listHeight, rows.length)
      const udpHidden =
        state.search.trim() && rows.length === 0 && !state.showUdp ? countUdp(all) : 0

      drawTable(
        frame,
        layout.body,
        rows,
        index,
        state.scroll,
        listHeight,
        state.sortField,
        state.sortOrder,
        udpHidden,
        state.search.trim(),
        state.scan === null && state.scanning
      )

      if (layout.peek) {
        const scrollHint =
          rows.length > listHeight
            ? `${state.scroll > 0 ? `↑${state.scroll} ` : ""}${state.scroll + listHeight < rows.length ? `↓${rows.length - state.scroll - listHeight} ` : ""}${index + 1}/${rows.length}`
            : ""
        drawPeek(frame, layout.peek, rows[index], scrollHint)
      }
    }

    drawDivider(frame, layout.statusDivider, theme.border)
    drawStatusBar(
      frame,
      layout.status,
      hintsFor(rect.columns),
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
      disposed = true
      if (toastTimer !== null) clearTimeout(toastTimer)
      if (liveTimer !== null) clearInterval(liveTimer)
      for (const timer of pending) clearTimeout(timer)
      pending.clear()
      toastTimer = null
      liveTimer = null
    },
    getState() {
      return state
    }
  }
}

function hintsFor(columns: number): KeyHint[] {
  if (columns >= 116) {
    return [
      ["↑↓", "move"],
      ["/", "filter"],
      ["⏎", "kill"],
      ["i", "details"],
      ["c/u", "copy"],
      ["b", "open"],
      ["p", "probe"],
      ["w", "live"],
      ["t", "udp"],
      ["s", "sort"],
      ["?", "help"],
      ["q", "quit"]
    ]
  }
  if (columns >= 104) {
    return [
      ["↑↓", "move"],
      ["/", "filter"],
      ["⏎", "kill"],
      ["i", "details"],
      ["c/u", "copy"],
      ["b", "open"],
      ["p", "probe"],
      ["?", "help"],
      ["q", "quit"]
    ]
  }
  if (columns >= 72) {
    return [
      ["↑↓", ""],
      ["/", "filter"],
      ["⏎", "kill"],
      ["i", "details"],
      ["b", "open"],
      ["p", "probe"],
      ["?", ""],
      ["q", ""]
    ]
  }
  return [
    ["↑↓", ""],
    ["/", ""],
    ["⏎", ""],
    ["?", ""],
    ["q", ""]
  ]
}
