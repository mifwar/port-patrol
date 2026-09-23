import { Box, Text } from "ink"

interface Props {
  hints: string
  message?: string | null
  messageType?: "info" | "success" | "error"
}

export function StatusBar({ hints, message, messageType = "info" }: Props) {
  const color =
    messageType === "success" ? "#22c55e" : messageType === "error" ? "#f87171" : "#60a5fa"

  return (
    <Box
      borderStyle="single"
      borderTop
      borderBottom={false}
      borderLeft={false}
      borderRight={false}
      borderColor="#27272a"
      paddingX={1}
    >
      {message ? (
        <Text color={color} wrap="truncate">
          {message}
        </Text>
      ) : (
        <Text color="#6b7280" wrap="truncate">
          {hints}
        </Text>
      )}
    </Box>
  )
}
