import assert from "node:assert/strict"
import { test } from "node:test"
import { localUrl } from "./net.ts"
import type { PortProcess } from "../types/index.ts"

function row(overrides: Partial<PortProcess>): PortProcess {
  return {
    pid: 1,
    port: 3000,
    protocol: "TCP",
    state: "LISTEN",
    addresses: ["127.0.0.1"],
    bind: "loopback",
    processName: "node",
    ...overrides
  }
}

test("localUrl uses IPv4 loopback by default", () => {
  assert.equal(localUrl(row({})), "http://127.0.0.1:3000")
  assert.equal(localUrl(row({ bind: "any", addresses: ["any"] })), "http://127.0.0.1:3000")
})

test("localUrl brackets an IPv6-only loopback socket", () => {
  assert.equal(localUrl(row({ addresses: ["::1"], port: 5180 })), "http://[::1]:5180")
})
