#!/usr/bin/env node
import { render } from "ink"
import { App } from "./App.js"

export function run(initialPort?: number, watch = true) {
  const { unmount, waitUntilExit } = render(
    <App
      onExit={() => {
        unmount()
        process.exit(0)
      }}
      initialPort={initialPort}
      watch={watch}
    />
  )

  waitUntilExit().catch(() => {})
}
