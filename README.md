# Port Patrol

A terminal UI to inspect listening ports and terminate the owning process.

Compiled with [`tui`](https://tui-sdk.dev) + [`scriptc`](https://scriptc.dev) to a
standalone native executable: ~1.9 MB, ~6 ms startup, no Node.js runtime.

![Port Patrol - Main view](./assets/port-patrol.png)

## Features

- **Live view** — refreshes every 2s and keeps your selection on the same
  process, so you can watch a dev server start and stop (`w` pauses it)
- **One line per port** with protocol, bind scope (`localhost` vs `*`), pid,
  process, user and the project directory when it can be resolved
- **Kill processes** gracefully (SIGTERM) or with SIGKILL, with a confirm dialog
- **Filter** by port, process, command, user or path (substring first, fuzzy as
  a fallback) and **sort** by port, pid or name
- **Details view** with start time, parent process, CPU/memory and full command
- **Copy** the project path or command to the clipboard with one key
- **Open or copy** the local URL (`b` / `u`), and **probe** it for HTTP status
  and latency (`p`) without leaving the terminal
- **Scriptable**: `pp --json` / `pp --csv` for shell pipelines
- **Fast**: three batched subprocess calls per scan (~100ms), no more
  per-process `ps`/`lsof` fan-out
- **Cross-platform** (macOS, Linux, Windows) with an `ss` fallback on Linux
  when `lsof` is missing

## Installation

### Prebuilt native binary (recommended — no Node / nvm required)

Downloads a standalone binary for macOS or Linux into `~/.local/bin/pp`:

```sh
curl -fsSL https://raw.githubusercontent.com/mifwar/port-patrol/main/install.sh | sh
```

### Build from source

Requires Node.js >= 24 and a C/LLVM linker (`clang`, preinstalled via Xcode CLT
on macOS) at build time:

```sh
git clone https://github.com/mifwar/port-patrol.git
cd port-patrol
npm ci
npm run install:bin
```

To build locally without installing, `npm run build` writes `dist/port-patrol`.

## Usage

```sh
pp                 # open the TUI
pp 3000            # start filtered to a port
pp -p 3000
pp --no-watch      # start with live refresh paused

# Scripting
pp --json | jq '.ports[] | select(.port == 3000)'
pp --csv > ports.csv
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
| `u`      | Copy `http://127.0.0.1:<port>`   |
| `b`      | Open the URL in the browser      |
| `p`      | HTTP probe (status + latency)    |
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

- **Red** — System ports (< 1024) — usually need sudo to bind
- **Yellow** — Registered ports (< 10000)
- **Green** — Dynamic/private ports (>= 10000)

UDP sockets are included when they hold a port; connected UDP sockets (e.g. a
QUIC connection whose remote port happens to be 443) are not listening services
and are filtered out. Press `t` to hide UDP entirely.

## Development

```bash
npm install
npm run dev          # run from source under Node 24

npm test             # parser + headless TUI tests
npm run typecheck
npm run coverage     # scriptc: how much compiles statically
npm run build        # dist/port-patrol
```

The TUI is a whole-screen `view(frame)` function: state changes call `redraw()`
and the next frame repaints from scratch. `src/app.test.ts` drives it through
`createTestApp`, so keys, dialogs and filtering are tested without a terminal.

## License

MIT
