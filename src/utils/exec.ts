import { spawn } from "node:child_process"

export interface ExecResult {
  ok: boolean
  stdout: string
  stderr: string
  code: number | null
  /** The executable does not exist on this machine. */
  missing: boolean
}

const MAX_BUFFER = 32 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 15_000

/** The errno code of a thrown value, without trusting its shape. */
export function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined
  const code = (error as { code: unknown }).code
  return typeof code === "string" ? code : undefined
}

/**
 * Run a subprocess without a shell. Uses `spawn` with piped stdio so `scriptc`
 * compiles it 100% statically (no promisify/execFile dynamic wrappers).
 */
export function execCommand(
  file: string,
  args: string[],
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<ExecResult> {
  return new Promise((resolve) => {
    let out = ""
    let err = ""
    let settled = false

    const child = spawn(file, args, { stdio: ["ignore", "pipe", "pipe"] })
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            try {
              child.kill("SIGKILL")
            } catch {
              // The process may have exited between the timeout and the signal.
            }
          }, timeoutMs)
        : null

    const done = (result: ExecResult) => {
      if (settled) return
      settled = true
      if (timer !== null) clearTimeout(timer)
      resolve(result)
    }

    child.stdout?.on("data", (chunk: Buffer | string) => {
      if (out.length < MAX_BUFFER) out += typeof chunk === "string" ? chunk : chunk.toString()
    })
    child.stderr?.on("data", (chunk: Buffer | string) => {
      if (err.length < MAX_BUFFER) err += typeof chunk === "string" ? chunk : chunk.toString()
    })
    child.on("error", (error) => {
      done({
        ok: false,
        stdout: out,
        stderr: err || error.message,
        code: null,
        missing: errorCode(error) === "ENOENT"
      })
    })
    child.on("close", (code) => {
      done({ ok: code === 0, stdout: out, stderr: err, code, missing: false })
    })
  })
}
