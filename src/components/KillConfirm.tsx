import { useState } from "react"
import { Box, Text, useInput } from "ink"
import type { PortProcess } from "../types/index.js"
import { describeBind } from "../utils/format.js"

interface Props {
  process: PortProcess
  canSignal: boolean
  initialForce?: boolean
  width: number
  maxHeight: number
  onConfirm: (force: boolean) => void
  onCancel: () => void
}

export function KillConfirm({
  process: row,
  canSignal,
  initialForce = false,
  width,
  maxHeight,
  onConfirm,
  onCancel
}: Props) {
  const [force, setForce] = useState(initialForce)
  // Bordered card normally, plain lines in a short pane, so neither the keys
  // nor the process being signalled can be clipped off screen.
  const compact = maxHeight < 14
  const title = `${force ? "Force kill" : "Kill"} port ${row.port} — ${row.processName} (pid ${row.pid})`
  const signal = `f: ${force ? "SIGKILL" : "SIGTERM"} · y/⏎ ${force ? "force kill" : "kill"} · esc cancel`

  const info = [
    { label: "Owner", value: row.user ?? "unknown" },
    { label: "Bound", value: describeBind(row) },
    ...(row.command ? [{ label: "Command", value: row.command }] : [])
  ]
  const chrome = compact ? 2 : 8 // non-info rows: border/padding/blanks/title/signal
  const room = Math.max(0, maxHeight - chrome - (canSignal ? 0 : 1))
  const visible = info.slice(0, room)

  useInput((input, key) => {
    if (key.escape || input === "n") {
      onCancel()
      return
    }
    if (input === "y" || key.return) {
      onConfirm(force)
      return
    }
    if (input === "f") setForce((value) => !value)
  })

  return (
    <Box
      flexDirection="column"
      borderStyle={compact ? undefined : "round"}
      borderColor="#f87171"
      paddingX={2}
      paddingY={compact ? 0 : 1}
      alignSelf={compact ? undefined : "center"}
      width={compact ? width : Math.max(16, Math.min(78, width - 4))}
    >
      <Text color="#f87171" bold wrap="truncate">
        {title}
      </Text>

      {!compact && <Text> </Text>}
      {visible.map((line) => (
        <Text key={line.label} wrap="truncate-middle">
          <Text color="#6b7280">{`${line.label}  `}</Text>
          <Text color="#e5e7eb" dimColor={line.label === "Command"}>
            {line.value}
          </Text>
        </Text>
      ))}

      {!canSignal && (
        <Text color="#fbbf24" wrap="truncate">
          Owned by another user — run: sudo kill {force ? "-9 " : ""}
          {row.pid}
        </Text>
      )}

      {!compact && <Text> </Text>}
      <Text wrap="truncate">{signal}</Text>
    </Box>
  )
}
