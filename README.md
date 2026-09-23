# Port Patrol

[![npm](https://img.shields.io/npm/v/port-patrol)](https://www.npmjs.com/package/port-patrol)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-18+-339933?logo=node.js&logoColor=white)](https://nodejs.org)

A terminal UI to inspect listening ports and terminate the owning process.

Built with [Ink](https://github.com/vadimdemedes/ink) + [React](https://react.dev).

![Port Patrol - Main view](./assets/port-patrol.png)

## Features

- **Live view** - refreshes every 2s and keeps your selection on the same
  process, so you can watch a dev server start and stop (`w` pauses it)
- **One line per port** with protocol, bind scope (`localhost` vs `*`), pid,
  process, user and the project directory when it can be resolved
- **Kill processes** gracefully (SIGTERM) or with SIGKILL, with a confirm dialog
- **Filter** by port, process, command, user or path (substring first, fuzzy as
  a fallback) and **sort** by port, pid or name
- **Details view** with start time, parent process, CPU/memory and full command
- **Copy** the project path or command to the clipboard with one key
- **Scriptable**: `pp --json` / `pp --csv` for shell pipelines
- **Fast**: three batched subprocess calls per scan (~100ms), no more
  per-process `ps`/`lsof` fan-out
- **Cross-platform** (macOS, Linux, Windows) with an `ss` fallback on Linux
  when `lsof` is missing

## Installation

```bash
# Run directly
npx port-patrol

# Or install globally
npm install -g port-patrol
pp
```

## Usage

```bash
# Open TUI
pp

# Start filtered to a port
pp 3000
pp -p 3000

# Scripting
pp --json | jq '.ports[] | select(.port == 3000)'
pp --csv > ports.csv

# Watch without the auto-refresh
pp --no-watch
```

### Keyboard Shortcuts

| Key      | Action                           |
| -------- | -------------------------------- |
| `j / ↓`  | Move down                        |
| `k / ↑`  | Move up                          |
| `g`      | Jump to top                      |
| `G`      | Jump to bottom                   |
| `/ or f` | Filter                           |
| `Enter`  | Kill selected process (confirm)  |
| `K`      | Kill with SIGKILL preselected    |
| `i`      | Process details                  |
| `c`      | Copy project path / command      |
| `r`      | Rescan now                       |
| `w`      | Pause / resume live refresh      |
| `t`      | Show / hide UDP ports            |
| `s`      | Cycle sort field (port/pid/name) |
| `o`      | Toggle sort order                |
| `Esc`    | Clear filter / close dialog      |
| `?`      | Show help                        |
| `q`      | Quit                             |

Filter results update as you type. Press `Enter` to accept a filter and get
back to the list (the filter stays applied), `Esc` to clear it.

### Reading the table

- **ADDR** shows where the socket is bound: `*` means every interface
  (reachable from the network), `localhost` means loopback only, otherwise the
  specific address.
- **PROJECT / COMMAND** shows the process working directory when it has one
  (typically your project) and the full command otherwise.

### Port Colors

- **Red** - System ports (< 1024) - usually need sudo to bind
- **Yellow** - Registered ports (< 10000)
- **Green** - Dynamic/private ports (>= 10000)

UDP sockets are included when they hold a port; connected UDP sockets (e.g. a
QUIC connection whose remote port happens to be 443) are not listening services
and are filtered out. Press `t` to hide UDP entirely.

## Development

```bash
npm install
npm run dev

# Tests (parsers for lsof/ps/ss/netstat output)
npm test

# Layout check without a terminal: renders the TUI against a fake TTY
npm run preview -- 80 24 ""      # columns rows keys
npm run preview -- 120 30 "i"    # open the details dialog

# Build
npm run build
```

## License

MIT
