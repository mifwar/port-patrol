#!/usr/bin/env node
import { runApp } from "tui"
import pkg from "../package.json" with { type: "json" }
import { createPortPatrolApp } from "./app.ts"
import type { PortProcess } from "./types/index.ts"
import { scanPorts } from "./utils/process.ts"

interface Args {
  help: boolean
  version: boolean
  json: boolean
  csv: boolean
  watch: boolean
  port?: number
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

function parseArgs(argv: readonly string[]): Args {
  const args: Args = { help: false, version: false, json: false, csv: false, watch: true }
  let positional: string | undefined

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--help" || arg === "-h") {
      args.help = true
    } else if (arg === "--version" || arg === "-v") {
      args.version = true
    } else if (arg === "--json") {
      args.json = true
    } else if (arg === "--csv") {
      args.csv = true
    } else if (arg === "--no-watch") {
      args.watch = false
    } else if (arg === "--watch") {
      args.watch = true
    } else if (arg === "--port" || arg === "-p") {
      if (i + 1 < argv.length) {
        positional = argv[++i]
      }
    } else if (arg.startsWith("--port=")) {
      positional = arg.slice("--port=".length)
    } else if (!arg.startsWith("-") && positional === undefined) {
      positional = arg
    }
  }

  if (positional !== undefined && /^\d+$/.test(positional)) {
    const port = Number(positional)
    if (Number.isInteger(port) && port > 0) args.port = port
  }
  return args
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
  const args = parseArgs(process.argv.slice(2))

  if (args.version) {
    console.log(pkg.version)
    return
  }
  if (args.help) {
    showHelp()
    return
  }

  if (args.json || args.csv) {
    const result = await scanPorts()
    if (result.error) console.error(result.error)
    if (args.json) {
      console.log(JSON.stringify({ error: result.error, ports: result.ports }, null, 2))
    } else {
      console.log(toCsv(result.ports))
    }
    process.exitCode = result.error ? 1 : 0
    return
  }

  const controller = createPortPatrolApp(args.port, args.watch)
  const app = runApp({
    view: controller.view,
    keys: controller.keys,
    onSignal: () => {
      controller.dispose()
    }
  })

  controller.bind(
    () => app.redraw(),
    (code = 0) => {
      controller.dispose()
      app.exit(code)
    }
  )

  void controller.start()
}

void main()
