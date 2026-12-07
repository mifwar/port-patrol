import type { BindScope, PortProcess } from "../types/index.ts"

/**
 * Pure parsers for the platform tools we shell out to. Kept separate from
 * process.ts so they can be tested against recorded fixtures.
 */

export interface SocketRecord {
  pid: number
  command: string
  user: string
  protocol: "TCP" | "UDP"
  port: number
  address: string
  state: string
  connected: boolean
}

export interface ProcMeta {
  pid: number
  ppid?: number
  user?: string
  cpu?: number
  mem?: number
  elapsed?: string
  command?: string
}

/** lsof escapes spaces in COMMAND as \x20. */
export function unescapeCommand(name: string): string {
  return name.replace(/\\x([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
}

/**
 * Parse the address part of an lsof/ss/netstat NAME field.
 * Handles `*:3000`, `127.0.0.1:3000`, `[::1]:3000` and connected
 * sockets like `10.0.0.2:51000->1.2.3.4:443` (local side wins).
 */
export function parseEndpoint(
  name: string
): { address: string; port: number; connected: boolean } | null {
  const arrow = name.indexOf("->")
  const connected = arrow !== -1
  const local = connected ? name.slice(0, arrow) : name
  const colon = local.lastIndexOf(":")
  if (colon === -1) return null

  let address = local.slice(0, colon)
  const portPart = local.slice(colon + 1)
  if (!/^\d+$/.test(portPart)) return null

  if (address.startsWith("[") && address.endsWith("]")) address = address.slice(1, -1)
  if (address === "*" || address === "") address = "any"

  return { address, port: Number(portPart), connected }
}

/**
 * Parse `lsof -F pcLunPT` output into socket records.
 * Field records repeat per fd block, so P/n/T are buffered and flushed
 * when the next `f` (or `p`) line arrives. This keeps parsing correct for
 * commands containing spaces, which the column-based parser got wrong.
 */
export function parseLsofSockets(output: string): SocketRecord[] {
  const records: SocketRecord[] = []
  let pid = 0
  let command = ""
  let user = ""
  let protocol: "TCP" | "UDP" = "TCP"
  let state = ""
  let names: string[] = []

  const flush = () => {
    for (const name of names) {
      const endpoint = parseEndpoint(name)
      if (!endpoint || !pid) continue
      records.push({
        pid,
        command,
        user,
        protocol,
        port: endpoint.port,
        address: endpoint.address,
        state,
        connected: endpoint.connected
      })
    }
    names = []
  }

  for (const line of output.split("\n")) {
    if (!line) continue
    const tag = line[0]
    const value = line.slice(1)

    switch (tag) {
      case "p":
        flush()
        pid = Number(value) || 0
        command = ""
        user = ""
        break
      case "c":
        command = unescapeCommand(value)
        break
      case "L":
        user = value
        break
      case "f":
        flush()
        protocol = "TCP"
        state = ""
        break
      case "P":
        protocol = value === "UDP" ? "UDP" : "TCP"
        break
      case "T":
        if (value.startsWith("ST=")) state = value.slice(3)
        break
      case "n":
        names.push(value)
        break
    }
  }
  flush()

  return records
}

/** `lsof -a -d cwd -p ... -Fn` output -> pid to working directory. */
export function parseLsofCwd(output: string): Map<number, string> {
  const result = new Map<number, string>()
  let pid = 0
  let isCwd = false

  for (const line of output.split("\n")) {
    if (!line) continue
    if (line[0] === "p") {
      pid = Number(line.slice(1)) || 0
      isCwd = false
    } else if (line === "fcwd") {
      isCwd = true
    } else if (line[0] === "f") {
      isCwd = false
    } else if (isCwd && line[0] === "n") {
      const cwd = line.slice(1)
      if (pid && cwd && cwd !== "/") result.set(pid, cwd)
    }
  }

  return result
}

/** `ps -o pid=,ppid=,user=,%cpu=,%mem=,etime=,command=` output. */
export function parsePsTable(output: string): Map<number, ProcMeta> {
  const result = new Map<number, ProcMeta>()

  for (const raw of output.split("\n")) {
    const line = raw.trim()
    if (!line) continue
    const match = line.match(/^(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\S+)\s+(.*)$/)
    if (!match) continue
    result.set(Number(match[1]), {
      pid: Number(match[1]),
      ppid: Number(match[2]),
      user: match[3],
      cpu: Number(match[4]),
      mem: Number(match[5]),
      elapsed: match[6],
      command: match[7]
    })
  }

  return result
}

/** `ss -H -tulpn` output (Linux fallback when lsof is missing). */
export function parseSsTable(output: string): SocketRecord[] {
  const records: SocketRecord[] = []

  for (const raw of output.split("\n")) {
    const line = raw.trim()
    if (!line) continue
    const parts = line.split(/\s+/)
    if (parts.length < 5) continue

    const [proto, state, , , local, ...rest] = parts
    if (proto !== "tcp" && proto !== "udp") continue
    if (proto === "tcp" && state !== "LISTEN") continue

    const endpoint = parseEndpoint(local)
    if (!endpoint) continue

    const owner = rest.join(" ").match(/"([^"]*)",pid=(\d+)/)
    records.push({
      pid: owner ? Number(owner[2]) : 0,
      command: owner ? owner[1] : "",
      user: "",
      protocol: proto === "udp" ? "UDP" : "TCP",
      port: endpoint.port,
      address: endpoint.address,
      state: proto === "udp" ? "BOUND" : "LISTEN",
      connected: false
    })
  }

  return records
}

/** `netstat -ano` output (Windows). TCP needs LISTENING, UDP has no state. */
export function parseNetstatTable(output: string): SocketRecord[] {
  const records: SocketRecord[] = []

  for (const raw of output.split("\n")) {
    const parts = raw.trim().split(/\s+/)
    if (parts.length < 4) continue

    const proto = parts[0]
    if (proto !== "TCP" && proto !== "UDP") continue
    if (proto === "TCP" && parts[3] !== "LISTENING") continue

    const endpoint = parseEndpoint(parts[1])
    if (!endpoint) continue

    const pid = Number(proto === "TCP" ? parts[4] : parts[3])
    if (!Number.isFinite(pid)) continue

    // UDP has no state column: a real peer address means the socket is a
    // connection (QUIC/DNS), not a bound service.
    const connected = proto === "UDP" && parts[2] !== "*:*"

    records.push({
      pid,
      command: "",
      user: "",
      protocol: proto === "UDP" ? "UDP" : "TCP",
      port: endpoint.port,
      address: endpoint.address,
      state: proto === "UDP" ? "BOUND" : "LISTENING",
      connected
    })
  }

  return records
}

/** `tasklist /FO CSV /NH` output -> pid to image name (Windows). */
export function parseTaskList(output: string): Map<number, string> {
  const result = new Map<number, string>()

  for (const raw of output.split("\n")) {
    const line = raw.trim()
    if (!line) continue
    const cells = line.split('","')
    if (cells.length < 2) continue
    const pid = Number(cells[1].replace(/"/g, ""))
    if (Number.isFinite(pid)) result.set(pid, cells[0].replace(/"/g, ""))
  }

  return result
}

function isLoopback(address: string): boolean {
  return (
    address.startsWith("127.") ||
    address === "::1" ||
    address.startsWith("::ffff:127.") ||
    address.startsWith("localhost")
  )
}

export function classifyBind(addresses: string[]): BindScope {
  if (addresses.some((address) => address === "any" || address === "0.0.0.0" || address === "::")) {
    return "any"
  }
  if (addresses.length > 0 && addresses.every(isLoopback)) return "loopback"
  return "specific"
}

/**
 * Collapse socket records into one row per pid+port.
 * Connected sockets are dropped: a UDP socket talking to :443 is not a
 * service listening on 443, and TCP LISTEN-only input has none anyway.
 */
export function summarizeSockets(records: SocketRecord[]): PortProcess[] {
  const rows = new Map<string, PortProcess>()

  for (const record of records) {
    if (record.connected) continue
    if (
      record.protocol === "TCP" &&
      record.state &&
      record.state !== "LISTEN" &&
      record.state !== "LISTENING"
    ) {
      continue
    }

    const key = `${record.pid}:${record.port}`
    let row = rows.get(key)
    if (!row) {
      row = {
        pid: record.pid,
        port: record.port,
        protocol: record.protocol,
        state: record.protocol === "UDP" ? "BOUND" : "LISTEN",
        addresses: [],
        bind: "any",
        processName: record.command || "unknown",
        user: record.user || undefined
      }
      rows.set(key, row)
    }
    if (!row.addresses.includes(record.address)) row.addresses.push(record.address)
    if (row.protocol !== record.protocol) row.protocol = "BOTH"
    if (!row.user && record.user) row.user = record.user
    if (record.command && row.processName === "unknown") row.processName = record.command
  }

  const result = [...rows.values()]
  for (const row of result) row.bind = classifyBind(row.addresses)
  return result.sort((a, b) => a.port - b.port || a.pid - b.pid)
}
