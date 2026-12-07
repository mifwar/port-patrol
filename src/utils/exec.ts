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

/**
 * Run a subprocess without a shell. Uses `spawn` with piped stdio so `scriptc`
 * compiles it 100% statically (no promisify/execFile dynamic wrappers).
 */
export function execCommand(file: string, args: string[]): Promise<ExecResult> {
  return new Promise((resolve) => {
    let out = ""
    let err = ""
    let settled = false

    const done = (result: ExecResult) => {
      if (settled) return
      settled = true
      resolve(result)
    }

    const child = spawn(file, args, { stdio: ["ignore", "pipe", "pipe"] })

    child.stdout?.on("data", (chunk: Buffer | string) => {
      if (out.length < MAX_BUFFER) out += typeof chunk === "string" ? chunk : chunk.toString()
    })
    child.stderr?.on("data", (chunk: Buffer | string) => {
      if (err.length < MAX_BUFFER) err += typeof chunk === "string" ? chunk : chunk.toString()
    })
    child.on("error", (error) => {
      const code = (error as { code?: string }).code
      done({
        ok: false,
        stdout: out,
        stderr: err || error.message,
        code: null,
        missing: code === "ENOENT"
      })
    })
    child.on("close", (code) => {
      done({ ok: code === 0, stdout: out, stderr: err, code, missing: false })
    })
  })
}
