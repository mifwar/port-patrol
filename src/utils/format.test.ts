import assert from "node:assert/strict"
import { test } from "node:test"
import { bindLabel, fit, fitMiddle, formatUptime, homePath } from "./format.js"

test("homePath abbreviates only paths inside the home directory", () => {
  const home = process.env.HOME!
  assert.equal(homePath(`${home}/code/api`), "~/code/api")
  assert.equal(homePath(home), "~")
  assert.equal(homePath(`${home}2/code`), `${home}2/code`)
  assert.equal(homePath("/opt/homebrew/var"), "/opt/homebrew/var")
})

test("formatUptime renders ps etime compactly", () => {
  assert.equal(formatUptime("21:07:32"), "21h 7m")
  assert.equal(formatUptime("07:32"), "7m 32s")
  assert.equal(formatUptime("1-02:03:04"), "1d 2h")
  assert.equal(formatUptime("00:04"), "4s")
  assert.equal(formatUptime(undefined), "-")
})

test("fit and fitMiddle always return the exact width", () => {
  assert.equal(fit("abc", 6), "abc   ")
  assert.equal(fit("abcdefgh", 5), "abcd…")
  assert.equal(fitMiddle("/Users/eros/code/some/deep/project", 20).length, 20)
  assert.ok(fitMiddle("/Users/eros/code/some/deep/project", 20).includes("…"))
})

test("bindLabel collapses wildcard and loopback binds", () => {
  assert.equal(bindLabel({ bind: "any", addresses: ["any"] }), "*")
  assert.equal(bindLabel({ bind: "loopback", addresses: ["127.0.0.1", "::1"] }), "localhost")
  assert.equal(bindLabel({ bind: "loopback", addresses: ["::1"] }), "::1")
  assert.equal(bindLabel({ bind: "specific", addresses: ["192.168.1.4"] }), "192.168.1.4")
})
