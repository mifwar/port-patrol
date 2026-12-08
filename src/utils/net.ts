import type { PortProcess } from "../types/index.ts"
import { execCommand } from "./exec.ts"

export interface HttpProbe {
  /** The HTTP status, or null when the port never answered with HTTP. */
  status: number | null
  /** Wall time of the attempt, in milliseconds. */
  ms: number
  error?: string
}

/**
 * Prefer IPv4 loopback (dev servers bind there more often); only use [::1]
 * when the socket is loopback and IPv4 was not among its addresses.
 */
export function localUrl(row: PortProcess): string {
  const v6Only =
    row.bind === "loopback" &&
    row.addresses.includes("::1") &&
    !row.addresses.some((address) => address.startsWith("127."))
  return `http://${v6Only ? "[::1]" : "127.0.0.1"}:${row.port}`
}

function nullDevice(): string {
  return process.platform === "win32" ? "NUL" : "/dev/null"
}

function firstLine(text: string): string {
  const line = text.trim().split("\n")[0] ?? ""
  return line.replace(/^curl: \(\d+\)\s*/, "")
}

/**
 * Ask the port for HTTP without downloading the body. `curl` is preinstalled
 * on macOS, Linux and modern Windows; a refused or non-HTTP port reports the
 * curl error instead of throwing.
 */
export async function probeHttp(url: string, timeoutMs = 3000): Promise<HttpProbe> {
  const started = Date.now()
  const result = await execCommand(
    "curl",
    [
      "-sS",
      "-m",
      String(Math.max(1, Math.ceil(timeoutMs / 1000))),
      "-o",
      nullDevice(),
      "-w",
      "%{http_code} %{time_total}",
      url
    ],
    timeoutMs + 1000
  )
  const elapsed = Date.now() - started

  if (!result.ok) {
    return { status: null, ms: elapsed, error: firstLine(result.stderr) || "no response" }
  }

  const [statusText, secondsText] = result.stdout.trim().split(/\s+/)
  const status = Number(statusText)
  const seconds = Number(secondsText)
  return {
    status: Number.isFinite(status) ? status : null,
    ms: Number.isFinite(seconds) ? Math.round(seconds * 1000) : elapsed
  }
}

/** Open a URL with the platform's default handler. False when it could not start. */
export async function openUrl(url: string): Promise<boolean> {
  let command: string
  let args: string[]

  if (process.platform === "darwin") {
    command = "open"
    args = [url]
  } else if (process.platform === "win32") {
    command = "cmd"
    args = ["/c", "start", "", url]
  } else {
    command = "xdg-open"
    args = [url]
  }

  const result = await execCommand(command, args, 5000)
  return result.ok
}
