import type { PortProcess } from "../types/index.ts"

/**
 * Case-insensitive subsequence score with boundary and consecutive bonuses.
 * Only used as a fallback when no row contains the query as a plain substring,
 * so the exact-match case lives in `visibleRows`, not here.
 */
function scoreField(value: string | undefined, needle: string): number | null {
  if (!value) return null
  const hay = value.toLowerCase()

  let matched = 0
  let score = 0
  let consecutive = 0
  let first = -1
  let last = -1

  for (let at = 0; at < hay.length && matched < needle.length; at++) {
    if (hay[at] !== needle[matched]) continue
    if (first < 0) first = at
    consecutive = last >= 0 && at === last + 1 ? consecutive + 1 : 0
    last = at
    score += 2 + consecutive * 3

    if (at === 0 || hay[at - 1] === " " || hay[at - 1] === "/" || hay[at - 1] === "-") {
      score += 10
    }
    matched++
  }

  if (matched < needle.length || first < 0) return null

  // Prefer matches that stay close together and shorter fields.
  score -= last - first + 1 - needle.length
  score -= Math.floor(hay.length / 8)
  return score
}

/** Rank rows for the fuzzy fallback, highest score first, then port order. */
export function fuzzySearch(rows: readonly PortProcess[], query: string): PortProcess[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...rows]

  const scored: Array<{ row: PortProcess; score: number }> = []
  for (const row of rows) {
    let best: number | null = null
    const fields = [String(row.port), row.processName, row.command, row.cwd, row.user]
    for (const field of fields) {
      const score = scoreField(field, needle)
      if (score !== null && (best === null || score > best)) best = score
    }
    if (best !== null) scored.push({ row, score: best })
  }

  scored.sort((a, b) => b.score - a.score || a.row.port - b.row.port)
  return scored.map((hit) => hit.row)
}
