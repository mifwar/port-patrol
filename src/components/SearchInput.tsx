import { Box, Text, useInput } from "ink"

interface Props {
  value: string
  matches: number
  width: number
  isActive: boolean
  onAppend: (input: string) => void
  onBackspace: () => void
  onClear: () => void
  onClose: () => void
}

export function SearchInput({
  value,
  matches,
  width,
  isActive,
  onAppend,
  onBackspace,
  onClear,
  onClose
}: Props) {
  useInput(
    (input, key) => {
      if (key.escape) {
        if (value) onClear()
        else onClose()
        return
      }
      if (key.return) {
        onClose()
        return
      }
      if (key.backspace || key.delete) {
        onBackspace()
        return
      }
      if (input && !key.ctrl && !key.meta) onAppend(input)
    },
    { isActive }
  )

  const hint = value
    ? matches === 0
      ? "no matches · esc clears"
      : `${matches} match${matches === 1 ? "" : "es"}`
    : "esc closes"
  const room = Math.max(8, width - 2 - hint.length - 3)
  const shown = value.length > room ? `${value.slice(0, room - 1)}…` : value

  return (
    <Box paddingX={1} justifyContent="space-between">
      <Text wrap="truncate">
        <Text color="#60a5fa" bold>
          /
        </Text>
        <Text color="#e5e7eb">{shown}</Text>
        <Text color="#60a5fa">▌</Text>
        {!value && room >= 34 && <Text color="#6b7280"> port, process, command or path…</Text>}
      </Text>
      <Text color="#6b7280">{hint}</Text>
    </Box>
  )
}
