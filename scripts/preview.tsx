/**
 * Dev-only harness: render <App/> against a fake TTY and print the screen it
 * produced, so layout can be checked without resizing a real terminal.
 *
 *   npx tsx scripts/preview.tsx [columns] [rows] [keys] [watch]
 *
 * keys is typed one character at a time (same as a human), e.g. "i", "/80", "?".
 * EXTRA_WAIT (ms) overrides the settle time when you need to watch refreshes.
 */
// JSX here compiles with the classic runtime because scripts/ is outside tsconfig include.
import React from "react"
import { EventEmitter } from "node:events"
import { render } from "ink"
import { App } from "../src/App.js"

class FakeStdout extends EventEmitter {
  isTTY = true
  output = ""

  constructor(
    public columns: number,
    public rows: number
  ) {
    super()
  }

  write(data: string | Uint8Array): boolean {
    this.output += String(data)
    return true
  }
}

class FakeStdin extends EventEmitter {
  isTTY = true
  private queue: string[] = []

  setRawMode() {}
  setEncoding() {}
  resume() {}
  pause() {}
  ref() {}
  unref() {}

  read(): string | null {
    return this.queue.shift() ?? null
  }

  feed(text: string) {
    this.queue.push(text)
    this.emit("readable")
  }
}

/** Ink writes erase + the whole frame per render: the tail after the last
 * erase is the current screen, which avoids emulating a terminal. */
function lastFrame(output: string): string {
  const marker = output.lastIndexOf("\u001b[2K")
  const tail = marker >= 0 ? output.slice(marker) : output
  return tail
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "")
    .replace(/\u001b/g, "")
    .replace(/\n$/, "")
}

async function main() {
  const columns = Number(process.argv[2] ?? 80)
  const rows = Number(process.argv[3] ?? 24)
  const keys = process.argv[4] ?? ""
  const watch = process.argv[5] === "watch"

  const stdout = new FakeStdout(columns, rows)
  const stdin = new FakeStdin()

  const { unmount } = render(<App onExit={() => unmount()} watch={watch} />, {
    stdout: stdout as unknown as NodeJS.WriteStream,
    stdin: stdin as unknown as NodeJS.ReadStream,
    exitOnCtrlC: false,
    patchConsole: false
  })

  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  await pause(Number(process.env.EXTRA_WAIT ?? 1500))

  for (const key of keys) {
    stdin.feed(key === "\n" ? "\r" : key)
    await pause(120)
  }
  if (keys) await pause(Number(process.env.EXTRA_WAIT ?? 900))

  const lines = lastFrame(stdout.output)
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))

  unmount()

  console.log(`--- ${columns}x${rows} keys=${JSON.stringify(keys)} ---`)
  lines.forEach((line, index) => {
    const over = line.length > columns ? ` OVER+${line.length - columns}` : ""
    console.log(`${String(index).padStart(2)}|${line}|${over}`)
  })
  process.exit(0)
}

void main()
