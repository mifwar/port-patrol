import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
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

async function boot(t: TestContext, deps: AppDeps = {}, columns = 110, rows = 30) {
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
  t.after(() => controller.dispose())
  app.settle()
  return { app, controller, exited: () => exited }
}

test("renders the port table with live status", async (t) => {
  const { app } = await boot(t)
  const screen = app.screen().join("\n")
  assert.match(screen, /Port Patrol/)
  assert.match(screen, /3000/)
  assert.match(screen, /5432/)
  assert.match(screen, /6000/)
  assert.match(screen, /node/)
})

test("filter narrows rows and escapes back out", async (t) => {
  const { app } = await boot(t)
  app.press("/")
  app.type("54")
  let screen = app.screen().join("\n")
  assert.match(screen, /5432/)
  assert.doesNotMatch(screen, /3000/)
  assert.match(screen, /1 match\b/)

  app.press("escape")
  screen = app.screen().join("\n")
  assert.match(screen, /3000/)
})

test("fuzzy fallback finds a typo match", async (t) => {
  const { app } = await boot(t)
  app.press("/")
  app.type("postgre")
  assert.match(app.screen().join("\n"), /5432/)
})

test("shows a scanning placeholder before the first result", async (t) => {
  let release: (result: ScanResult) => void = () => {}
  const scan = new Promise<ScanResult>((resolve) => {
    release = resolve
  })
  const controller = createPortPatrolApp(undefined, false, {
    scanPorts: () => scan,
    refreshMs: 1_000_000
  })
  const app = createTestApp({
    view: controller.view,
    keys: controller.keys,
    columns: 110,
    rows: 30
  })
  controller.bind(
    () => app.frame.redraw(),
    () => {}
  )
  t.after(() => controller.dispose())

  void controller.start()
  app.settle()
  assert.match(app.screen().join("\n"), /Scanning ports…/)

  release(scanResult(PORTS))
  await new Promise((resolve) => setImmediate(resolve))
  app.settle()
  assert.match(app.screen().join("\n"), /3000/)
})

test("u copies the local URL of the selected port", async (t) => {
  const { app } = await boot(t)
  app.press("u")
  assert.deepEqual(app.copied(), ["http://127.0.0.1:3000"])
})

test("b opens the selected port through the injected opener", async (t) => {
  const opened: string[] = []
  const { app } = await boot(t, {
    openUrl: async (url) => {
      opened.push(url)
      return true
    }
  })
  app.press("b")
  await new Promise((resolve) => setImmediate(resolve))
  app.settle()
  assert.deepEqual(opened, ["http://127.0.0.1:3000"])
  assert.match(app.screen().join("\n"), /Opened http:\/\/127\.0\.0\.1:3000/)
})

test("p reports HTTP status and latency", async (t) => {
  const { app } = await boot(t, {
    probeHttp: async () => ({ status: 200, ms: 14 })
  })
  app.press("p")
  await new Promise((resolve) => setImmediate(resolve))
  app.settle()
  assert.match(app.screen().join("\n"), /HTTP 200 · 14 ms/)
})

test("p reports a failed probe", async (t) => {
  const { app } = await boot(t, {
    probeHttp: async () => ({ status: null, ms: 3000, error: "Failed to connect" })
  })
  app.press("p")
  await new Promise((resolve) => setImmediate(resolve))
  app.settle()
  assert.match(app.screen().join("\n"), /Probe failed: Failed to connect/)
})

test("t toggles UDP rows", async (t) => {
  const { app } = await boot(t)
  assert.match(app.screen().join("\n"), /6000/)
  app.press("t")
  assert.doesNotMatch(app.screen().join("\n"), /6000/)
})

test("enter opens the kill dialog, f toggles force, esc cancels", async (t) => {
  const { app, controller } = await boot(t)
  app.press("enter")
  assert.match(app.screen().join("\n"), /Kill port 3000/)

  app.press("f")
  assert.match(app.screen().join("\n"), /Force kill port 3000/)

  app.press("escape")
  assert.equal(controller.getState().mode, "list")
  assert.doesNotMatch(app.screen().join("\n"), /Force kill port 3000/)
})

test("y confirms a kill and reports it", async (t) => {
  const killed: number[] = []
  const { app } = await boot(t, {
    killProcess: (pid) => {
      killed.push(pid)
      return { success: true }
    }
  })
  app.press("enter")
  app.press("y")
  assert.deepEqual(killed, [100])
  assert.match(app.screen().join("\n"), /Sent SIGTERM to node/)
})

test("help modal opens and closes", async (t) => {
  const { app } = await boot(t)
  app.press("?")
  assert.match(app.screen().join("\n"), /Keyboard shortcuts/)
  app.press("escape")
  assert.match(app.screen().join("\n"), /Port Patrol/)
})

test("details load asynchronously and close with esc", async (t) => {
  const { app, controller } = await boot(t)
  app.press("i")
  await new Promise((resolve) => setImmediate(resolve))
  app.settle()
  const screen = app.screen().join("\n")
  assert.match(screen, /Started/)
  assert.match(screen, /today/)

  app.press("escape")
  assert.match(app.screen().join("\n"), /Port Patrol/)
})

test("q exits with code 0", async (t) => {
  const { app, exited } = await boot(t)
  app.press("q")
  assert.equal(exited(), 0)
})

test("narrow terminals show a size guard", async (t) => {
  const { app } = await boot(t, {}, 30, 6)
  assert.match(app.screen().join("\n"), /Terminal too small/)
})
