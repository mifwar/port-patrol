#!/usr/bin/env node
import { readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { run } from "./index.js"
import { scanPorts } from "./utils/process.js"
import type { PortProcess } from "./types/index.js"

const __dirname = dirname(fileURLToPath(import.meta.url))

function getVersion(): string {
  try {
    return JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf-8")).version
  } catch {
    return "unknown"
  }
}

function showHelp(): void {
  console.log(`
Port Patrol - inspect listening ports and kill the owning process

Usage: pp [port] [options]

Options:
  -p, --port <n>   Start filtered to a port (same as positional)
      --json       Print ports as JSON and exit (no TUI)
      --csv        Print ports as CSV and exit (no TUI)
      --no-watch   Start with live refresh paused
  -v, --version    Print version and exit
  -h, --help       Print this help and exit

TUI keys:
  j/k ↑↓  move        / or f  filter       ⏎  kill process
  i       details     K       force kill   c  copy project path
  r       rescan      w       live pause   t  show/hide UDP
  s/o     sort        ?       help         q  quit
`)
}

function toCsv(rows: PortProcess[]): string {
  const header = [
    "pid",
    "port",
    "protocol",
    "state",
    "bind",
    "addresses",
    "user",
    "process",
    "command",
    "cwd"
  ]
  const escape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`
  return [
    header.join(","),
    ...rows.map((row) =>
      [
        row.pid,
        row.port,
        row.protocol,
        row.state,
        row.bind,
        row.addresses.join(" "),
        row.user,
        row.processName,
        row.command,
        row.cwd
      ]
        .map(escape)
        .join(",")
    )
  ].join("\n")
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    options: {
      port: { type: "string", short: "p" },
      json: { type: "boolean" },
      csv: { type: "boolean" },
      watch: { type: "boolean", default: true },
      "no-watch": { type: "boolean" },
      version: { type: "boolean", short: "v" },
      help: { type: "boolean", short: "h" }
    },
    allowPositionals: true
  })

  if (values.version) {
    console.log(getVersion())
    return
  }
  if (values.help) {
    showHelp()
    return
  }

  const positionalPort = positionals.find((arg) => /^\d+$/.test(arg))
  const parsedPort = Number(values.port ?? positionalPort)
  const initialPort = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : undefined

  if (values.json || values.csv) {
    const result = await scanPorts()
    if (result.error) console.error(result.error)
    if (values.json) {
      console.log(JSON.stringify({ error: result.error, ports: result.ports }, null, 2))
    } else {
      console.log(toCsv(result.ports))
    }
    process.exitCode = result.error ? 1 : 0
    return
  }

  run(initialPort, values.watch && !values["no-watch"])
}

void main()
