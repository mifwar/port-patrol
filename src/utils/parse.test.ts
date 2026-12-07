import assert from "node:assert/strict"
import { test } from "node:test"
import {
  parseEndpoint,
  parseLsofCwd,
  parseLsofSockets,
  parseNetstatTable,
  parsePsTable,
  parseSsTable,
  parseTaskList,
  summarizeSockets
} from "./parse.ts"

test("parseEndpoint handles ipv4, ipv6, wildcard and connected sockets", () => {
  assert.deepEqual(parseEndpoint("*:3000"), { address: "any", port: 3000, connected: false })
  assert.deepEqual(parseEndpoint("0.0.0.0:80"), { address: "0.0.0.0", port: 80, connected: false })
  assert.deepEqual(parseEndpoint("[::1]:5432"), { address: "::1", port: 5432, connected: false })
  assert.deepEqual(parseEndpoint("[fe80::1%lo0]:5353"), {
    address: "fe80::1%lo0",
    port: 5353,
    connected: false
  })
  assert.deepEqual(parseEndpoint("10.0.0.2:51000->1.2.3.4:443"), {
    address: "10.0.0.2",
    port: 51000,
    connected: true
  })
  // ephemeral unbound UDP socket: no port to report
  assert.equal(parseEndpoint("*:*"), null)
  assert.equal(parseEndpoint("not-a-socket"), null)
})

const LSOF = [
  "p644",
  "crapportd",
  "u501",
  "Leros",
  "f10",
  "PTCP",
  "n*:49176",
  "TST=LISTEN",
  "f12",
  "PTCP",
  "n*:49176",
  "TST=LISTEN",
  "p1107",
  "cSpotify",
  "u501",
  "Leros",
  "f20",
  "PUDP",
  "n*:1900",
  "f21",
  "PUDP",
  "n*:*",
  "f22",
  "PUDP",
  "n172.16.0.2:63208->162.159.136.232:443",
  "p786",
  "cGoogle\\x20Chrome\\x20Helper",
  "u501",
  "Leros",
  "f25",
  "PTCP",
  "n127.0.0.1:9222",
  "TST=LISTEN"
].join("\n")

test("parseLsofSockets keeps listening sockets, unescapes names, skips connected UDP", () => {
  const records = parseLsofSockets(LSOF)

  assert.equal(records.length, 5)
  assert.deepEqual(records[0], {
    pid: 644,
    command: "rapportd",
    user: "eros",
    protocol: "TCP",
    port: 49176,
    address: "any",
    state: "LISTEN",
    connected: false
  })
  assert.equal(records[2].command, "Spotify")
  assert.equal(records[2].address, "any")
  assert.equal(records[2].port, 1900)
  // the *:* fd has no port and is skipped; the connected UDP socket keeps its
  // local port (63208), never the remote one (443)
  assert.ok(records[3].connected && records[3].port === 63208)
  assert.equal(records[4].command, "Google Chrome Helper")
  assert.ok(!records.some((record) => record.port === 0))
})

test("summarizeSockets merges protocols and classifies bind scope", () => {
  const rows = summarizeSockets(parseLsofSockets(LSOF))
  const rapportd = rows.find((row) => row.port === 49176)
  assert.equal(rapportd?.protocol, "TCP")
  assert.equal(rapportd?.bind, "any")
  assert.equal(rapportd?.addresses.length, 1, "duplicate ipv4/ipv6 any address collapses")

  const chrome = rows.find((row) => row.processName === "Google Chrome Helper")
  assert.equal(chrome?.bind, "loopback")
  assert.ok(!rows.some((row) => row.port === 443), "connected UDP 443 must not be listed")

  const both = summarizeSockets([
    ...parseLsofSockets("p1\ncnode\nu1\nLme\nf1\nPTCP\nn127.0.0.1:4000\nTST=LISTEN"),
    ...parseLsofSockets("p1\ncnode\nu1\nLme\nf2\nPUDP\nn*:4000")
  ])
  assert.equal(both.length, 1)
  assert.equal(both[0].protocol, "BOTH")
  assert.equal(both[0].bind, "any")
})

test("parseLsofCwd maps pids to directories and drops root", () => {
  const cwd = parseLsofCwd("p644\nfcwd\nn/\np1087\nfcwd\nn/opt/homebrew/var/postgresql@14\n")
  assert.equal(cwd.get(644), undefined)
  assert.equal(cwd.get(1087), "/opt/homebrew/var/postgresql@14")
})

test("parsePsTable reads pid, ppid, cpu, mem, etime and command with spaces", () => {
  const meta = parsePsTable(
    "  1087   1 eros  0.1  1.9 21:07:33 /opt/homebrew/opt/postgresql@14/bin/postgres -D /opt/homebrew/var/postgresql@14\n" +
      "  674    1 eros  0.0  0.2 21:07:45 /System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter\n"
  )
  assert.equal(meta.size, 2)
  assert.equal(meta.get(1087)?.ppid, 1)
  assert.equal(meta.get(1087)?.elapsed, "21:07:33")
  assert.equal(
    meta.get(1087)?.command,
    "/opt/homebrew/opt/postgresql@14/bin/postgres -D /opt/homebrew/var/postgresql@14"
  )
})

test("parseSsTable reads tcp listeners and udp bound sockets", () => {
  const records = parseSsTable(
    [
      'tcp   LISTEN 0      511          0.0.0.0:80         0.0.0.0:*    users:(("nginx",pid=1,fd=6))',
      "tcp   TIME-WAIT 0    0            127.0.0.1:41234    127.0.0.1:80",
      'udp   UNCONN 0      0            127.0.0.53:53      0.0.0.0:*    users:(("systemd-resolve",pid=712,fd=13))',
      'tcp   LISTEN 0      4096         [::]:22             [::]:*       users:(("sshd",pid=900,fd=4))'
    ].join("\n")
  )

  assert.equal(records.length, 3)
  assert.deepEqual(records[0], {
    pid: 1,
    command: "nginx",
    user: "",
    protocol: "TCP",
    port: 80,
    address: "0.0.0.0",
    state: "LISTEN",
    connected: false
  })
  assert.equal(records[1].protocol, "UDP")
  assert.equal(records[1].port, 53)
  assert.equal(records[2].address, "::")
})

test("parseNetstatTable keeps TCP LISTENING and UDP, ignores TCP established", () => {
  const records = parseNetstatTable(
    [
      "  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1234",
      "  TCP    10.0.0.5:54321         93.184.216.34:443      ESTABLISHED     4321",
      "  UDP    0.0.0.0:5353           *:*                                    5678",
      "  UDP    [::]:5353              *:*                                    5678",
      "  UDP    192.168.1.5:52713      8.8.8.8:443                            9012"
    ].join("\n")
  )

  assert.equal(records.length, 4)
  assert.equal(records[0].pid, 1234)
  assert.equal(records[0].state, "LISTENING")
  assert.equal(records[1].port, 5353)
  assert.equal(records[1].protocol, "UDP")
  assert.equal(records[2].address, "::")
  assert.equal(records[3].connected, true, "UDP with a peer is a connection, not a service")

  const rows = summarizeSockets(records)
  assert.ok(!rows.some((row) => row.port === 52713), "connected UDP must not be listed")
})

test("parseTaskList maps pids to image names", () => {
  const names = parseTaskList(
    '"chrome.exe","1234","Console","1","100 K"\n"node.exe","5678","Console","1","50 K"'
  )
  assert.equal(names.get(1234), "chrome.exe")
  assert.equal(names.get(5678), "node.exe")
})
