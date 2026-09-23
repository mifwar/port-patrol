import { execFile, spawn } from "node:child_process"
import { promisify } from "node:util"
import { describeBind, formatUptime } from "./format.js"
import type { DetailLine, KillResult, PortProcess, ScanResult } from "../types/index.js"
import {
  parseLsofCwd,
  parseLsofSockets,
  parseNetstatTable,
  parsePsTable,
  parseSsTable,
  parseTaskList,
  summarizeSockets,
  type SocketRecord
} from "./parse.js"

const execFileAsync = promisify(execFile)

const MAX_COMMAND_LENGTH = 500
const PID_CHUNK = 200

interface ExecResult {
  ok: boolean
  stdout: string
  stderr: string
  /** Executable does not exist on this machine. */
  missing: boolean
}

async function tryExec(file: string, args: string[]): Promise<ExecResult> {
  try {
    const { stdout, stderr } = await execFileAsync(file, args, {
      maxBuffer: 32 * 1024 * 1024,
      timeout: 15_000,
      windowsHide: true
    })
    return { ok: true, stdout, stderr, missing: false }
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stdout?: string; stderr?: string }
    return {
      ok: false,
      // lsof exits non-zero when nothing matches; the output is still usable.
      stdout: typeof err.stdout === "string" ? err.stdout : "",
      stderr: typeof err.stderr === "string" ? err.stderr : "",
      missing: err.code === "ENOENT"
    }
  }
}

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

async function scanUnix(): Promise<{
  sockets: SocketRecord[]
  error: string | null
  source: ScanResult["source"]
}> {
  const [tcp, udp] = await Promise.all([
    tryExec("lsof", ["-i", "TCP", "-P", "-n", "-sTCP:LISTEN", "-F", "pcLunPT"]),
    tryExec("lsof", ["-i", "UDP", "-P", "-n", "-F", "pcLunPT"])
  ])

  if (!tcp.missing) {
    return {
      sockets: [...parseLsofSockets(tcp.stdout), ...parseLsofSockets(udp.stdout)],
      error: failure(tcp, "lsof"),
      source: "lsof"
    }
  }

  if (process.platform === "linux") {
    const ss = await tryExec("ss", ["-H", "-tulpn"])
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
    tryExec("netstat", ["-ano", "-p", "TCP"]),
    tryExec("netstat", ["-ano", "-p", "UDP"]),
    tryExec("tasklist", ["/FO", "CSV", "/NH"])
  ])

  if (tcp.missing) return { sockets: [], error: "netstat was not found.", source: "netstat" }

  const names = parseTaskList(tasks.stdout)
  const sockets = [...parseNetstatTable(tcp.stdout), ...parseNetstatTable(udp.stdout)]
  for (const socket of sockets) {
    socket.command = names.get(socket.pid) ?? ""
  }
  return { sockets, error: failure(tcp, "netstat"), source: "netstat" }
}

/** Scan listening ports, enrich them with ps/lsof metadata, never throws. */
export async function scanPorts(): Promise<ScanResult> {
  const started = Date.now()
  const scanned = process.platform === "win32" ? await scanWindows() : await scanUnix()
  const ports = summarizeSockets(scanned.sockets)

  const pids = [...new Set(ports.map((row) => row.pid).filter((pid) => pid > 0))]
  if (pids.length > 0) {
    const psOutputs = await Promise.all(
      chunk(pids, PID_CHUNK).map((group) =>
        tryExec("ps", ["-p", group.join(","), "-o", "pid=,ppid=,user=,%cpu=,%mem=,etime=,command="])
      )
    )
    const meta = new Map(psOutputs.flatMap((output) => [...parsePsTable(output.stdout).entries()]))

    const cwd =
      process.platform === "win32"
        ? new Map<number, string>()
        : parseLsofCwd(
            (
              await Promise.all(
                chunk(pids, PID_CHUNK).map((group) =>
                  tryExec("lsof", ["-a", "-d", "cwd", "-p", group.join(","), "-Fn"])
                )
              )
            )
              .map((output) => output.stdout)
              .join("")
          )

    for (const row of ports) {
      const info = meta.get(row.pid)
      if (info) {
        row.ppid = info.ppid
        row.user = row.user ?? info.user
        row.cpu = info.cpu
        row.mem = info.mem
        row.elapsed = info.elapsed
        if (info.command) row.command = shorten(info.command)
      }
      const directory = cwd.get(row.pid)
      if (directory) row.cwd = directory
    }
  }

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
    const err = error as NodeJS.ErrnoException
    if (err.code === "EPERM") {
      return {
        success: false,
        error: `Not permitted to signal ${pid} (owned by another user).`,
        hint: `sudo kill ${force ? "-9 " : ""}${pid}`
      }
    }
    if (err.code === "ESRCH") return { success: false, error: `Process ${pid} is already gone.` }
    return { success: false, error: err.message }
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
      tryExec("ps", ["-p", String(row.pid), "-o", "lstart="]),
      row.ppid && row.ppid > 0
        ? tryExec("ps", ["-p", String(row.ppid), "-o", "pid=,command="])
        : null
    ])

    const started = own.stdout.trim()
    if (started) lines.push({ label: "Started", value: started })

    if (parent?.stdout.trim()) lines.push({ label: "Parent", value: shorten(parent.stdout.trim()) })

    if (!row.cwd) {
      const cwd = parseLsofCwd(
        (await tryExec("lsof", ["-a", "-d", "cwd", "-p", String(row.pid), "-Fn"])).stdout
      )
      const directory = cwd.get(row.pid)
      if (directory) lines.push({ label: "CWD", value: directory })
    }
  }

  if (row.cwd) lines.push({ label: "CWD", value: row.cwd })
  if (row.command) lines.push({ label: "Command", value: row.command })
  return lines
}

/** Copy text with the platform clipboard tool. Returns false when none exists. */
export async function copyToClipboard(text: string): Promise<boolean> {
  const candidates: Array<[string, string[]]> =
    process.platform === "darwin"
      ? [["pbcopy", []]]
      : process.platform === "win32"
        ? [["clip", []]]
        : [
            ["wl-copy", []],
            ["xclip", ["-selection", "clipboard"]],
            ["xsel", ["--clipboard", "--input"]]
          ]

  for (const [command, args] of candidates) {
    const ok = await new Promise<boolean>((resolve) => {
      try {
        const child = spawn(command, args, { stdio: ["pipe", "ignore", "ignore"] })
        child.on("error", () => resolve(false))
        child.on("close", (code) => resolve(code === 0))
        child.stdin.end(text)
      } catch {
        resolve(false)
      }
    })
    if (ok) return true
  }
  return false
}
