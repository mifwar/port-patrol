import { useState } from "react"
import { Box, Text, useInput } from "ink"
import type { DetailLine, PortProcess } from "../types/index.js"
import { fit, bindLabel, formatUptime, portColor } from "../utils/format.js"

interface Props {
  process: PortProcess
  details: DetailLine[]
  loading: boolean
  width: number
  maxHeight: number
  onClose: () => void
}

const LABEL_WIDTH = 11

export function ProcessDetails({
  process: row,
  details,
  loading,
  width,
  maxHeight,
  onClose
}: Props) {
  const [offset, setOffset] = useState(0)
  const modalWidth = Math.max(16, Math.min(96, width - 4))
  // Plain lines in a short pane: borders and padding cannot fit, and the
  // overflow would be drawn over the header and status bar.
  const compact = maxHeight < 13
  const bodyHeight = Math.max(1, maxHeight - (compact ? 2 : 8))
  const visible = details.slice(offset, offset + bodyHeight)
  // Padded to the exact inner width: Ink caches a Text's measured width, so a
  // footer that grows from "esc close" to the scroll hint would wrap at the
  // old width. A constant width keeps the node stable.
  const footer = fit(
    details.length > bodyHeight
      ? `j/k scroll · ${offset + 1}-${Math.min(offset + bodyHeight, details.length)} of ${details.length} · esc close`
      : "esc close",
    compact ? width - 4 : modalWidth - 6
  )

  useInput((input, key) => {
    if (key.escape || input === "i" || input === "q") onClose()
    else if (input === "j" || key.downArrow)
      setOffset((value) => Math.max(0, Math.min(value + 1, details.length - bodyHeight)))
    else if (input === "k" || key.upArrow) setOffset((value) => Math.max(0, value - 1))
  })

  return (
    <Box
      flexDirection="column"
      borderStyle={compact ? undefined : "round"}
      borderColor="#22c55e"
      paddingX={2}
      paddingY={compact ? 0 : 1}
      alignSelf={compact ? undefined : "center"}
      width={compact ? width : modalWidth}
    >
      <Text wrap="truncate">
        <Text color={portColor(row.port)} bold>
          {row.port}
        </Text>
        <Text color="#6b7280"> · </Text>
        <Text color="#e5e7eb">{row.processName}</Text>
        <Text color="#6b7280">
          {" "}
          · {bindLabel(row)} · up {formatUptime(row.elapsed)}
        </Text>
      </Text>

      <Box marginTop={compact ? 0 : 1} flexDirection="column">
        {loading && <Text color="#6b7280">loading details…</Text>}
        {visible.map((line) => (
          <Box key={line.label}>
            <Box width={LABEL_WIDTH} flexShrink={0}>
              <Text color="#6b7280">{line.label}</Text>
            </Box>
            <Box flexGrow={1} flexShrink={1}>
              <Text color="#e5e7eb" wrap="truncate-middle">
                {line.value}
              </Text>
            </Box>
          </Box>
        ))}
      </Box>

      <Box marginTop={compact ? 0 : 1}>
        <Text color="#6b7280">{footer}</Text>
      </Box>
    </Box>
  )
}
