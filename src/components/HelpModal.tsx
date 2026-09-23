import { useState } from "react"
import { Box, Text, useInput } from "ink"
import { fit } from "../utils/format.js"

interface Props {
  width: number
  maxHeight: number
  onClose: () => void
}

const KEYS: Array<[string, string]> = [
  ["j / k / ↑↓", "navigate"],
  ["g / G", "jump to top / bottom"],
  ["/ or f", "filter by port, process, command or path"],
  ["⏎", "kill selected process (confirm)"],
  ["K", "kill with SIGKILL preselected"],
  ["i", "process details"],
  ["c", "copy project path / command"],
  ["r", "rescan now"],
  ["w", "pause / resume live refresh"],
  ["t", "show / hide UDP ports"],
  ["s / o", "sort field / sort order"],
  ["esc", "clear filter, close dialog"],
  ["?", "this help"],
  ["q", "quit"]
]

const COLORS: Array<[string, string]> = [
  ["#f87171", "system port (<1024) — needs sudo to bind"],
  ["#fbbf24", "registered port (<10000)"],
  ["#22c55e", "dynamic port (10000+)"],
  ["#fbbf24", "ADDR * — reachable from the network"],
  ["#6b7280", "ADDR localhost — this machine only"]
]

const CHROME = 8 // borders (2) + paddingY (2) + title (1) + margins (2) + footer (1)

export function HelpModal({ width, maxHeight, onClose }: Props) {
  const [offset, setOffset] = useState(0)
  // Plain lines in a short pane: borders and padding cannot fit, and the
  // overflow would be drawn over the header and status bar.
  const compact = maxHeight < 13
  const bodyHeight = Math.max(1, maxHeight - (compact ? CHROME - 6 : CHROME))

  const body = [
    ...KEYS.map(([key, action]) => (
      <Box key={key}>
        <Box width={13} flexShrink={0}>
          <Text color="#fbbf24">{key}</Text>
        </Box>
        <Text color="#9ca3af" wrap="truncate">
          {action}
        </Text>
      </Box>
    )),
    <Text key="gap"> </Text>,
    <Text key="colors-title" color="#6b7280">
      Port colors
    </Text>,
    ...COLORS.map(([color, label]) => (
      <Box key={label}>
        <Box width={13} flexShrink={0}>
          <Text color={color}>{"███"}</Text>
        </Box>
        <Text color="#6b7280" wrap="truncate">
          {label}
        </Text>
      </Box>
    ))
  ]

  const maxOffset = Math.max(0, body.length - bodyHeight)
  const current = Math.min(offset, maxOffset)
  const visible = body.slice(current, current + bodyHeight)
  const modalWidth = Math.max(16, Math.min(78, width - 4))
  const inner = compact ? width - 4 : modalWidth - 6
  const counter = maxOffset > 0 ? `j/k scroll · ${current + 1}/${maxOffset + 1}` : ""
  const left = "esc close"
  const footer = fit(
    left + " ".repeat(Math.max(1, inner - left.length - counter.length)) + counter,
    inner
  )

  useInput((input, key) => {
    if (key.escape || input === "?" || input === "q") onClose()
    else if (input === "j" || key.downArrow) setOffset((value) => Math.min(value + 1, maxOffset))
    else if (input === "k" || key.upArrow) setOffset((value) => Math.max(0, value - 1))
  })

  return (
    <Box
      flexDirection="column"
      borderStyle={compact ? undefined : "round"}
      borderColor="#60a5fa"
      paddingX={2}
      paddingY={compact ? 0 : 1}
      alignSelf={compact ? undefined : "center"}
      width={compact ? width : modalWidth}
    >
      <Text color="#60a5fa" bold>
        Keyboard shortcuts
      </Text>

      <Box marginTop={compact ? 0 : 1} flexDirection="column">
        {visible}
      </Box>

      <Box marginTop={compact ? 0 : 1}>
        <Text color="#6b7280">{footer}</Text>
      </Box>
    </Box>
  )
}
