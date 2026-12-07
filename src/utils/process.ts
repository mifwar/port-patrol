import { errorCode, execCommand, type ExecResult } from "./exec.ts"
import { describeBind, formatUptime } from "./format.ts"
import type { DetailLine, KillResult, PortProcess, ScanResult } from "../types/index.ts"
import {
  parseLsofCwd,
  parseLsofSockets,
  parseNetstatTable,
  parsePsTable,
  parseSsTable,
  parseTaskList,
  summarizeSockets,
  type ProcMeta,
  type SocketRecord
} from "./parse.ts"

const MAX_COMMAND_LENGTH = 500
const PID_CHUNK = 200

/** A command that ran but failed is not the same as "nothing is listening". */
function failure(result: ExecResult, command: string): string | null {
  if (result.ok || result.stdout) return null
  const detail = result.stderr.trim().split("\n")[0]
  return detail ? `${command} failed: ${detail}` : null
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size))
  return chunks
}

function shorten(command: string): string {
  return command.length > MAX_COMMAND_LENGTH
    ? `${command.slice(0, MAX_COMMAND_LENGTH - 1)}…`
    : command
}

/** Merge `ps`/`lsof` metadata into a socket row as one new object. */
function enrich(
  row: PortProcess,
  info: ProcMeta | undefined,
  directory: string | undefined
): PortProcess {
  return {
    pid: row.pid,
    ppid: info?.ppid,
    port: row.port,
    protocol: row.protocol,
    state: row.state,
    addresses: row.addresses,
    bind: row.bind,
    processName: row.processName,
    command: info?.command ? shorten(info.command) : row.command,
    user: row.user ?? info?.user,
    cwd: row.cwd ?? directory,
    elapsed: info?.elapsed,
    cpu: info?.cpu,
    mem: info?.mem
  }
}

async function scanUnix(): Promise<{
  sockets: SocketRecord[]
  error: string | null
  source: ScanResult["source"]
}> {
  const [tcp, udp] = await Promise.all([
    execCommand("lsof", ["-i", "TCP", "-P", "-n", "-sTCP:LISTEN", "-F", "pcLunPT"]),
    execCommand("lsof", ["-i", "UDP", "-P", "-n", "-F", "pcLunPT"])
  ])

  if (!tcp.missing) {
    return {
      sockets: [...parseLsofSockets(tcp.stdout), ...parseLsofSockets(udp.stdout)],
      error: failure(tcp, "lsof"),
      source: "lsof"
    }
  }

  if (process.platform === "linux") {
    const ss = await execCommand("ss", ["-H", "-tulpn"])
    if (!ss.missing) {
      return { sockets: parseSsTable(ss.stdout), error: failure(ss, "ss"), source: "ss" }
    }
    return {
      sockets: [],
      error:
        "Neither lsof nor ss is available. Install one: apt install lsof (or iproute2 for ss).",
      source: "ss"
    }
  }

  return {
    sockets: [],
    error:
      "lsof was not found. Install it (macOS: xcode-select --install, Linux: apt install lsof).",
    source: "lsof"
  }
}

async function scanWindows(): Promise<{
  sockets: SocketRecord[]
  error: string | null
  source: ScanResult["source"]
}> {
  const [tcp, udp, tasks] = await Promise.all([
    execCommand("netstat", ["-ano", "-p", "TCP"]),
    execCommand("netstat", ["-ano", "-p", "UDP"]),
    execCommand("tasklist", ["/FO", "CSV", "/NH"])
  ])

  if (tcp.missing) return { sockets: [], error: "netstat was not found.", source: "netstat" }

  const names = parseTaskList(tasks.stdout)
  const sockets = [...parseNetstatTable(tcp.stdout), ...parseNetstatTable(udp.stdout)].map(
    (socket) => ({ ...socket, command: names.get(socket.pid) ?? "" })
  )
  return { sockets, error: failure(tcp, "netstat"), source: "netstat" }
}

/** Scan listening ports, enrich them with ps/lsof metadata, never throws. */
export async function scanPorts(): Promise<ScanResult> {
  const started = Date.now()
  const scanned = process.platform === "win32" ? await scanWindows() : await scanUnix()
  const sockets = summarizeSockets(scanned.sockets)

  const pids = [...new Set(sockets.map((row) => row.pid).filter((pid) => pid > 0))]
  let meta = new Map<number, ProcMeta>()
  let cwd = new Map<number, string>()

  if (pids.length > 0) {
    const psOutputs = await Promise.all(
      chunk(pids, PID_CHUNK).map((group) =>
        execCommand("ps", [
          "-p",
          group.join(","),
          "-o",
          "pid=,ppid=,user=,%cpu=,%mem=,etime=,command="
        ])
      )
    )
    meta = new Map(psOutputs.flatMap((output) => [...parsePsTable(output.stdout).entries()]))

    if (process.platform !== "win32") {
      const outputs = await Promise.all(
        chunk(pids, PID_CHUNK).map((group) =>
          execCommand("lsof", ["-a", "-d", "cwd", "-p", group.join(","), "-Fn"])
        )
      )
      cwd = parseLsofCwd(outputs.map((output) => output.stdout).join(""))
    }
  }

  const ports = sockets.map((row) => enrich(row, meta.get(row.pid), cwd.get(row.pid)))
  return {
    ports,
    error: scanned.error,
    source: scanned.source,
    scannedAt: Date.now(),
    durationMs: Date.now() - started
  }
}

/**
 * Signal a process. Uses the Node stdlib instead of shelling out to kill(1),
 * which keeps the exit code/errno intact for error reporting.
 */
export function killProcess(pid: number, force: boolean): KillResult {
  if (!Number.isInteger(pid) || pid <= 0) {
    return { success: false, error: "This port has no known owner (requires elevated privileges)." }
  }
  if (pid === process.pid) {
    return { success: false, error: "Refusing to kill port-patrol itself." }
  }

  try {
    process.kill(pid, force ? "SIGKILL" : "SIGTERM")
    return { success: true }
  } catch (error) {
    const code = errorCode(error)
    if (code === "EPERM") {
      return {
        success: false,
        error: `Not permitted to signal ${pid} (owned by another user).`,
        hint: `sudo kill ${force ? "-9 " : ""}${pid}`
      }
    }
    if (code === "ESRCH") return { success: false, error: `Process ${pid} is already gone.` }
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Extra metadata for the details view, fetched on demand. */
export async function getProcessDetails(row: PortProcess): Promise<DetailLine[]> {
  const lines: DetailLine[] = [
    { label: "Port", value: `${row.port} (${row.protocol})` },
    { label: "Bind", value: describeBind(row) },
    { label: "Process", value: row.processName },
    { label: "PID", value: String(row.pid) },
    { label: "User", value: row.user ?? "unknown" },
    { label: "Uptime", value: formatUptime(row.elapsed) },
    { label: "CPU / MEM", value: `${row.cpu ?? 0}% / ${row.mem ?? 0}%` }
  ]

  if (process.platform !== "win32" && row.pid > 0) {
    const [own, parent] = await Promise.all([
      execCommand("ps", ["-p", String(row.pid), "-o", "lstart="]),
      row.ppid && row.ppid > 0
        ? execCommand("ps", ["-p", String(row.ppid), "-o", "pid=,command="])
        : null
    ])

    const started = own.stdout.trim()
    if (started) lines.push({ label: "Started", value: started })

    if (parent?.stdout.trim()) lines.push({ label: "Parent", value: shorten(parent.stdout.trim()) })

    if (!row.cwd) {
      const cwd = parseLsofCwd(
        (await execCommand("lsof", ["-a", "-d", "cwd", "-p", String(row.pid), "-Fn"])).stdout
      )
      const directory = cwd.get(row.pid)
      if (directory) lines.push({ label: "CWD", value: directory })
    }
  }

  if (row.cwd) lines.push({ label: "CWD", value: row.cwd })
  if (row.command) lines.push({ label: "Command", value: row.command })
  return lines
}
