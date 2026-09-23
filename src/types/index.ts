export type BindScope = "any" | "loopback" | "specific"

export interface PortProcess {
  /** Process id. 0 means the owner could not be determined (needs elevated privileges). */
  pid: number
  ppid?: number
  port: number
  protocol: "TCP" | "UDP" | "BOTH"
  state: "LISTEN" | "BOUND" | "LISTENING"
  /** Bound addresses, normalized: "any", "127.0.0.1", "::1", "192.168.1.4"... */
  addresses: string[]
  bind: BindScope
  processName: string
  command?: string
  user?: string
  cwd?: string
  elapsed?: string
  cpu?: number
  mem?: number
}

export interface ScanResult {
  ports: PortProcess[]
  /** Actionable message when the scan could not run at all. */
  error: string | null
  source: "lsof" | "ss" | "netstat"
  scannedAt: number
  durationMs: number
}

export interface DetailLine {
  label: string
  value: string
}

export interface KillResult {
  success: boolean
  error?: string
  /** Suggested shell command when the user lacks permission. */
  hint?: string
}

export type ViewMode = "list" | "kill" | "help" | "details" | "search"

export type SortField = "port" | "pid" | "name"
export type SortOrder = "asc" | "desc"
