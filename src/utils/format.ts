import type { PortProcess } from "../types/index.ts"
import { theme } from "./theme.ts"

export function homePath(path: string): string {
  const home = process.env.HOME || process.env.USERPROFILE || ""
  if (home && (path === home || path.startsWith(`${home}/`) || path.startsWith(`${home}\\`))) {
    return `~${path.slice(home.length)}`
  }
  return path
}

/** ps etime (DD-HH:MM:SS | HH:MM:SS | MM:SS) -> "2d 3h" / "3h 12m" / "4m 05s". */
export function formatUptime(etime?: string): string {
  if (!etime) return "-"
  const match = etime.match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/)
  if (!match) return etime

  const days = Number(match[1] ?? 0)
  const hours = Number(match[2] ?? 0)
  const minutes = Number(match[3])
  const seconds = Number(match[4])

  if (days) return `${days}d ${hours}h`
  if (hours) return `${hours}h ${minutes}m`
  if (minutes) return `${minutes}m ${String(seconds).padStart(2, "0")}s`
  return `${seconds}s`
}

export function portColor(port: number): `#${string}` {
  if (port < 1024) return theme.portSystem
  if (port < 10000) return theme.portRegistered
  return theme.portDynamic
}

/** Newest row, matching row: "0.4s ago". */
export function formatAge(scannedAt: number, now: number): string {
  const seconds = Math.max(0, (now - scannedAt) / 1000)
  if (seconds < 1) return "just now"
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s ago`
  return `${Math.floor(seconds / 60)}m ago`
}

/** Compact bind scope for the ADDR column. */
export function bindLabel(row: PortProcess): string {
  if (row.bind === "any") return "*"
  if (row.bind === "loopback") {
    const hasV4 = row.addresses.some((address) => address.startsWith("127."))
    const hasV6 = row.addresses.includes("::1")
    return hasV4 && hasV6 ? "localhost" : (row.addresses[0] ?? "localhost")
  }
  return row.addresses[0] ?? "?"
}

export function bindColor(row: PortProcess): `#${string}` {
  if (row.bind === "any") return theme.amber
  if (row.bind === "loopback") return theme.overlay
  return theme.subtext
}

/** What to show in the WHERE column: project directory first, command otherwise. */
export function whereOf(row: PortProcess): string {
  return row.cwd ? homePath(row.cwd) : (row.command ?? row.processName)
}

/** Truncate to an exact width (padding with spaces), for fixed-width columns. */
export function fit(text: string, width: number): string {
  if (text.length <= width) return text.padEnd(width)
  if (width <= 1) return text.slice(0, width)
  return `${text.slice(0, width - 1)}…`.padEnd(width)
}

/** Keep both ends of a long path/command visible. */
export function fitMiddle(text: string, width: number): string {
  if (text.length <= width) return text.padEnd(width)
  if (width <= 1) return text.slice(0, width)
  const edge = Math.floor((width - 1) / 2)
  const tail = width - 1 - edge
  return `${text.slice(0, edge)}…${text.slice(text.length - tail)}`
}

/** Human readable bind scope: address list plus whether it is public. */
export function describeBind(row: PortProcess): string {
  const scope =
    row.bind === "any"
      ? "all interfaces"
      : row.bind === "loopback"
        ? "localhost only"
        : "specific address"
  return `${scope} (${row.addresses.join(", ")})`
}

export function keyOf(row: PortProcess): string {
  return `${row.pid}:${row.port}:${row.protocol}`
}
