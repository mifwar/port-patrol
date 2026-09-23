import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Box, Text, useInput, useStdout } from "ink"
import Fuse from "fuse.js"
import { userInfo } from "node:os"
import { Header } from "./components/Header.js"
import { PeekLine, ProcessList } from "./components/ProcessList.js"
import { KillConfirm } from "./components/KillConfirm.js"
import { SearchInput } from "./components/SearchInput.js"
import { HelpModal } from "./components/HelpModal.js"
import { ProcessDetails } from "./components/ProcessDetails.js"
import { StatusBar } from "./components/StatusBar.js"
import { copyToClipboard, getProcessDetails, killProcess, scanPorts } from "./utils/process.js"
import { formatAge, keyOf, whereOf } from "./utils/format.js"
import type {
  DetailLine,
  PortProcess,
  ScanResult,
  SortField,
  SortOrder,
  ViewMode
} from "./types/index.js"

interface Props {
  onExit: () => void
  initialPort?: number
  watch?: boolean
}

interface Message {
  text: string
  type: "info" | "success" | "error"
}

const REFRESH_MS = 2000
const SORT_FIELDS: SortField[] = ["port", "pid", "name"]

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

export function App({ onExit, initialPort, watch = true }: Props) {
  const { stdout } = useStdout()
  const width = stdout?.columns ?? 100
  const height = stdout?.rows ?? 30
  // Leave the last row unused: Ink repaints the whole screen when the frame is
  // as tall as the terminal, which flickers on every live refresh.
  const layoutHeight = Math.max(1, height - 1)

  const [scan, setScan] = useState<ScanResult | null>(null)
  const [scanning, setScanning] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)
  const [mode, setMode] = useState<ViewMode>("list")
  const [search, setSearch] = useState(initialPort ? String(initialPort) : "")
  const [sortField, setSortField] = useState<SortField>("port")
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc")
  const [showUdp, setShowUdp] = useState(true)
  const [live, setLive] = useState(watch)
  const [cursor, setCursor] = useState(0)
  const [anchor, setAnchor] = useState<string | null>(null)
  const [scroll, setScroll] = useState(0)
  // Dialogs act on the row captured when they opened: a live refresh must not
  // be able to swap a different process under a pending kill confirmation.
  const [killTarget, setKillTarget] = useState<{ row: PortProcess; force: boolean } | null>(null)
  const [detailsTarget, setDetailsTarget] = useState<PortProcess | null>(null)
  const [details, setDetails] = useState<{ lines: DetailLine[]; loading: boolean }>({
    lines: [],
    loading: false
  })
  const [now, setNow] = useState(() => Date.now())

  const scanningRef = useRef(false)
  const detailsRequest = useRef(0)
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(async () => {
    if (scanningRef.current) return
    scanningRef.current = true
    setScanning(true)
    try {
      setScan(await scanPorts())
      setNow(Date.now())
    } finally {
      scanningRef.current = false
      setScanning(false)
    }
  }, [])

  const showMessage = useCallback((text: string, type: Message["type"] = "info") => {
    if (messageTimer.current) clearTimeout(messageTimer.current)
    setMessage({ text, type })
    messageTimer.current = setTimeout(() => setMessage(null), 3000)
  }, [])

  useEffect(() => {
    void refresh()
    return () => {
      if (messageTimer.current) clearTimeout(messageTimer.current)
    }
  }, [refresh])

  // Live refresh: rescan in the background and keep the selection anchored.
  useEffect(() => {
    if (!live) return
    const timer = setInterval(() => void refresh(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [live, refresh])

  const all = scan?.ports ?? []
  const udpCount = useMemo(() => all.filter((row) => row.protocol === "UDP").length, [all])

  // Hiding UDP keeps TCP and dual-protocol rows: those still hold a TCP port.
  const pool = useMemo(
    () => (showUdp ? all : all.filter((row) => row.protocol !== "UDP")),
    [all, showUdp]
  )

  const fuse = useMemo(
    () =>
      new Fuse(pool, {
        keys: ["port", "processName", "command", "user", "cwd"],
        threshold: 0.4,
        ignoreLocation: true
      }),
    [pool]
  )

  const rows = useMemo(() => {
    const query = search.trim()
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
      result = direct.length > 0 ? direct : fuse.search(query).map((hit) => hit.item)
    }
    return sortRows(result, sortField, sortOrder)
  }, [pool, search, fuse, sortField, sortOrder])

  const selectedIndex = useMemo(() => {
    if (anchor) {
      const found = rows.findIndex((row) => keyOf(row) === anchor)
      if (found >= 0) return found
    }
    return Math.min(cursor, Math.max(0, rows.length - 1))
  }, [rows, anchor, cursor])

  // Keep the selection anchored to a live row: without this a refresh that
  // inserts or removes a row above the cursor would move the highlight.
  useEffect(() => {
    if (rows.length === 0) return
    if (anchor && rows.some((row) => keyOf(row) === anchor)) return
    setAnchor(keyOf(rows[Math.min(cursor, rows.length - 1)]))
  }, [rows, anchor, cursor])

  const selected = rows[selectedIndex]

  // A dialog whose process is gone must not leave the list input disabled.
  useEffect(() => {
    const gone = (key: string) => !rows.some((row) => keyOf(row) === key)
    if (mode === "kill" && killTarget && gone(keyOf(killTarget.row))) {
      setKillTarget(null)
      setMode("list")
    }
    if (mode === "details" && detailsTarget && gone(keyOf(detailsTarget))) {
      setDetailsTarget(null)
      setMode("list")
    }
  }, [mode, rows, killTarget, detailsTarget])

  const searching = mode === "search" || search.length > 0
  const modal = mode === "kill" || mode === "help" || mode === "details"
  const showPeek = !modal && layoutHeight >= 14
  const maxVisible = Math.max(
    1,
    layoutHeight - (2 + (searching ? 1 : 0) + 1 + (showPeek ? 1 : 0) + 2)
  )
  const offset = clampOffset(scroll, selectedIndex, maxVisible, rows.length)
  const scrollHint =
    rows.length > maxVisible
      ? `${offset > 0 ? `↑${offset} ` : ""}${offset + maxVisible < rows.length ? `↓${rows.length - offset - maxVisible} ` : ""}${selectedIndex + 1}/${rows.length}`
      : ""

  const notFoundRows = search.trim() && rows.length === 0

  const select = useCallback(
    (index: number) => {
      const next = Math.max(0, Math.min(index, rows.length - 1))
      setCursor(next)
      setAnchor(rows[next] ? keyOf(rows[next]) : null)
      setScroll((current) => clampOffset(current, next, maxVisible, rows.length))
    },
    [rows, maxVisible]
  )

  const currentUser = useMemo(() => {
    try {
      return userInfo().username
    } catch {
      return undefined
    }
  }, [])
  const isRoot = typeof process.getuid === "function" && process.getuid() === 0
  const canSignal = (row: PortProcess) => isRoot || !row.user || row.user === currentUser

  const openDetails = useCallback((row: PortProcess) => {
    const request = ++detailsRequest.current
    setDetailsTarget(row)
    setDetails({ lines: [], loading: true })
    setMode("details")
    void getProcessDetails(row).then((lines) => {
      if (detailsRequest.current === request) setDetails({ lines, loading: false })
    })
  }, [])

  const handleKill = useCallback(
    (force: boolean) => {
      const target = killTarget?.row
      setKillTarget(null)
      setMode("list")
      if (!target) return

      const result = killProcess(target.pid, force)
      if (result.success) {
        showMessage(
          `Sent ${force ? "SIGKILL" : "SIGTERM"} to ${target.processName} (pid ${target.pid}) — port ${target.port}`,
          "success"
        )
        setTimeout(() => void refresh(), 400)
      } else {
        showMessage(result.error ?? "Failed to kill process", "error")
        if (result.hint) setTimeout(() => showMessage(result.hint!, "info"), 3000)
      }
    },
    [killTarget, refresh, showMessage]
  )

  const handleCopy = useCallback(() => {
    if (!selected) return
    const text = whereOf(selected)
    void copyToClipboard(text).then((ok) =>
      showMessage(
        ok ? `Copied: ${text}` : "Clipboard tool not found (pbcopy/clip/wl-copy)",
        ok ? "success" : "error"
      )
    )
  }, [selected, showMessage])

  useInput(
    (input, key) => {
      if (input === "q" || (input === "c" && key.ctrl)) {
        onExit()
        return
      }
      if (key.escape) {
        if (search) setSearch("")
        return
      }
      // Pasted text (Ink delivers multi-character chunks as one call): treat it
      // as a filter query instead of dropping it. Newlines would render as an
      // extra row and blow the layout budget.
      if (input.length > 1 && !key.ctrl && !key.meta) {
        setSearch(sanitize(input))
        setMode("search")
        return
      }
      if (key.upArrow || input === "k") select(selectedIndex - 1)
      else if (key.downArrow || input === "j") select(selectedIndex + 1)
      else if (input === "g") select(0)
      else if (input === "G") select(rows.length - 1)
      else if (input === "/" || input === "f") setMode("search")
      else if (key.return && selected) {
        setKillTarget({ row: selected, force: false })
        setMode("kill")
      } else if (input === "K" && selected) {
        setKillTarget({ row: selected, force: true })
        setMode("kill")
      } else if (input === "i" && selected) openDetails(selected)
      else if (input === "r") {
        void refresh()
        showMessage("Rescanning…")
      } else if (input === "w") {
        setLive(!live)
        showMessage(live ? "Live refresh paused" : "Live refresh on")
      } else if (input === "t") {
        setShowUdp(!showUdp)
        showMessage(showUdp ? `Hiding ${udpCount} UDP ports` : "Showing UDP ports")
      } else if (input === "s") {
        setSortField((field) => SORT_FIELDS[(SORT_FIELDS.indexOf(field) + 1) % SORT_FIELDS.length])
      } else if (input === "o") {
        setSortOrder((order) => (order === "asc" ? "desc" : "asc"))
      } else if (input === "?") setMode("help")
      else if (input === "c") handleCopy()
    },
    { isActive: mode === "list" }
  )

  const hints =
    width >= 104
      ? "↑↓ move · / filter · ⏎ kill · i details · c copy · r rescan · w live · t udp · s sort · ? help · q quit"
      : width >= 72
        ? "↑↓ · / filter · ⏎ kill · i details · ? help · q quit"
        : "↑↓ · / · ⏎ · ? · q"

  const modalMaxHeight = layoutHeight - (searching ? 5 : 4)

  if (width < 40 || layoutHeight < 7) {
    return (
      <Box padding={1}>
        <Text color="#fbbf24">
          Terminal too small ({width}×{height}). Port Patrol needs at least 40×8.
        </Text>
      </Box>
    )
  }

  return (
    <Box flexDirection="column" width={width} height={layoutHeight}>
      <Header
        shown={rows.length}
        total={all.length}
        live={live}
        scanning={scanning}
        age={scan ? formatAge(scan.scannedAt, now) : "…"}
        width={width}
      />

      {searching && (
        <SearchInput
          value={search}
          matches={rows.length}
          width={width}
          isActive={mode === "search"}
          onAppend={(text) => setSearch((value) => sanitize(value + text))}
          onBackspace={() => setSearch((value) => value.slice(0, -1))}
          onClear={() => setSearch("")}
          onClose={() => setMode("list")}
        />
      )}

      <Box flexDirection="column" flexGrow={1}>
        {mode === "kill" && killTarget && (
          <KillConfirm
            key={`${keyOf(killTarget.row)}:${killTarget.force}`}
            process={killTarget.row}
            canSignal={canSignal(killTarget.row)}
            initialForce={killTarget.force}
            width={width}
            maxHeight={modalMaxHeight}
            onConfirm={handleKill}
            onCancel={() => {
              setKillTarget(null)
              setMode("list")
            }}
          />
        )}

        {mode === "help" && (
          <HelpModal width={width} maxHeight={modalMaxHeight} onClose={() => setMode("list")} />
        )}

        {mode === "details" && detailsTarget && (
          <ProcessDetails
            process={detailsTarget}
            details={details.lines}
            loading={details.loading}
            width={width}
            maxHeight={modalMaxHeight}
            onClose={() => setMode("list")}
          />
        )}

        {(mode === "list" || mode === "search") && (
          <>
            <ProcessList
              rows={rows}
              selectedIndex={selectedIndex}
              offset={offset}
              maxVisible={maxVisible}
              width={width}
              sortField={sortField}
              sortOrder={sortOrder}
              udpHidden={notFoundRows && !showUdp ? udpCount : 0}
            />
            {showPeek && maxVisible > 1 && (
              <PeekLine row={selected} width={width} scrollHint={scrollHint} />
            )}
          </>
        )}
      </Box>

      <StatusBar
        hints={hints}
        message={scan?.error ?? message?.text ?? null}
        messageType={scan?.error ? "error" : message?.type}
      />
    </Box>
  )
}
