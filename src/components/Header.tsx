import { Box, Text } from "ink"

interface Props {
  shown: number
  total: number
  live: boolean
  scanning: boolean
  age: string
  width: number
}

export function Header({ shown, total, live, scanning, age, width }: Props) {
  const right =
    width < 64
      ? live
        ? "● live"
        : "○ paused"
      : `${live ? "● live" : "○ paused"} · ${scanning ? "scanning…" : `${total} ports · ${age}`}`

  const parts = ["who's using my ports?"]
  if (shown !== total) parts.push(`${shown}/${total} shown`)

  // Pre-truncated: two flex siblings would otherwise overlap on narrow panes.
  const room = width - 2 - right.length - 1
  const brand = "Port Patrol".slice(0, Math.max(1, room - 1))
  let tail = ` · ${parts.join(" · ")}`
  if (brand.length + tail.length > room) {
    tail = room - brand.length > 12 ? `${tail.slice(0, room - brand.length - 1)}…` : ""
  }

  return (
    <Box
      paddingX={1}
      justifyContent="space-between"
      borderStyle="single"
      borderBottom
      borderTop={false}
      borderLeft={false}
      borderRight={false}
      borderColor="#27272a"
    >
      <Text wrap="truncate">
        <Text bold color="#f87171">
          {brand}
        </Text>
        <Text color="#6b7280">{tail}</Text>
      </Text>
      <Text color="#6b7280" wrap="truncate">
        {right}
      </Text>
    </Box>
  )
}
