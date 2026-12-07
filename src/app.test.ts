import assert from "node:assert/strict"
import { test } from "node:test"
import { createTestApp } from "tui"
import { createPortPatrolApp, type AppDeps } from "./app.ts"
import type { DetailLine, PortProcess, ScanResult } from "./types/index.ts"

function row(overrides: Partial<PortProcess>): PortProcess {
  return {
    pid: 100,
    port: 3000,
    protocol: "TCP",
    state: "LISTEN",
    addresses: ["127.0.0.1"],
    bind: "loopback",
    processName: "node",
    ...overrides
  }
}

const PORTS: PortProcess[] = [
  row({ port: 3000, processName: "node", command: "node server.js", cwd: "/Users/eros/code/app" }),
  row({
    port: 5432,
    pid: 200,
    processName: "postgres",
    protocol: "BOTH",
    bind: "any",
    addresses: ["any"]
  }),
  row({
    port: 6000,
    pid: 300,
    processName: "Spotify",
    protocol: "UDP",
    state: "BOUND",
    bind: "any",
    addresses: ["any"]
  })
]

function scanResult(ports: PortProcess[]): ScanResult {
  return { ports, error: null, source: "lsof", scannedAt: Date.now(), durationMs: 5 }
}

const DETAILS: DetailLine[] = [
  { label: "Started", value: "today" },
  { label: "Parent", value: "launchd" }
]

async function boot(deps: AppDeps = {}, columns = 110, rows = 30) {
  const controller = createPortPatrolApp(undefined, false, {
    scanPorts: async () => scanResult(PORTS),
    killProcess: () => ({ success: true }),
    getProcessDetails: async () => DETAILS,
    refreshMs: 1_000_000,
    ...deps
  })
  let exited: number | null = null
  const app = createTestApp({
    view: controller.view,
    keys: controller.keys,
    columns,
    rows
  })
  controller.bind(
    () => app.frame.redraw(),
    (code = 0) => {
      exited = code
    }
  )
  await controller.start()
  controller.dispose()
  app.settle()
  return { app, controller, exited: () => exited }
}

test("renders the port table with live status", async () => {
  const { app } = await boot()
  const screen = app.screen().join("\n")
  assert.match(screen, /Port Patrol/)
  assert.match(screen, /3000/)
  assert.match(screen, /5432/)
  assert.match(screen, /6000/)
  assert.match(screen, /node/)
})

test("filter narrows rows and escapes back out", async () => {
  const { app } = await boot()
  app.press("/")
  app.type("54")
  app.settle()
  let screen = app.screen().join("\n")
  assert.match(screen, /5432/)
  assert.doesNotMatch(screen, /3000/)
  assert.match(screen, /1 match\b/)

  app.press("escape")
  app.settle()
  screen = app.screen().join("\n")
  assert.match(screen, /3000/)
})

test("fuzzy fallback finds a typo match", async () => {
  const { app } = await boot()
  app.press("/")
  app.type("postgre")
  app.settle()
  assert.match(app.screen().join("\n"), /5432/)
})

test("t toggles UDP rows", async () => {
  const { app } = await boot()
  assert.match(app.screen().join("\n"), /6000/)
  app.press("t")
  app.settle()
  assert.doesNotMatch(app.screen().join("\n"), /6000/)
})

test("enter opens the kill dialog, f toggles force, esc cancels", async () => {
  const { app, controller } = await boot()
  app.press("enter")
  app.settle()
  assert.match(app.screen().join("\n"), /Kill port 3000/)

  app.press("f")
  app.settle()
  assert.match(app.screen().join("\n"), /Force kill port 3000/)

  app.press("escape")
  app.settle()
  assert.equal(controller.getState().mode, "list")
  assert.doesNotMatch(app.screen().join("\n"), /Force kill port 3000/)
})

test("y confirms a kill and reports it", async () => {
  const killed: number[] = []
  const { app } = await boot({
    killProcess: (pid) => {
      killed.push(pid)
      return { success: true }
    }
  })
  app.press("enter")
  app.settle()
  app.press("y")
  app.settle()
  assert.deepEqual(killed, [100])
  assert.match(app.screen().join("\n"), /Sent SIGTERM to node/)
})

test("help modal opens and closes", async () => {
  const { app } = await boot()
  app.press("?")
  app.settle()
  assert.match(app.screen().join("\n"), /Keyboard shortcuts/)
  app.press("escape")
  app.settle()
  assert.match(app.screen().join("\n"), /Port Patrol/)
})

test("details load asynchronously and close with esc", async () => {
  const { app, controller } = await boot()
  app.press("i")
  await new Promise((resolve) => setTimeout(resolve, 20))
  app.settle()
  const screen = app.screen().join("\n")
  assert.match(screen, /Started/)
  assert.match(screen, /today/)

  app.press("escape")
  app.settle()
  assert.match(app.screen().join("\n"), /Port Patrol/)
})

test("q exits with code 0", async () => {
  const { app, exited } = await boot()
  app.press("q")
  app.settle()
  assert.equal(exited(), 0)
})

test("narrow terminals show a size guard", async () => {
  const { app } = await boot({}, 30, 6)
  assert.match(app.screen().join("\n"), /Terminal too small/)
})
