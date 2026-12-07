import type { PortProcess } from "../types/index.ts"

interface FieldScore {
  score: number
  span: number
}

/**
 * Case-insensitive subsequence score with boundary and consecutive bonuses.
 * Mirrors the shape of the old Fuse fallback: it only runs when no row matches
 * the query as a plain substring. Zero dependencies so `scriptc` compiles it.
 */
function scoreField(value: string | undefined, needle: string): FieldScore | null {
  if (!value) return null
  const hay = value.toLowerCase()
  const exact = hay.indexOf(needle)
  if (exact >= 0) {
    const boundary = exact === 0 || hay[exact - 1] === " " || hay[exact - 1] === "/"
    return {
      score: 120 + (boundary ? 20 : 0) - Math.min(40, hay.length - needle.length),
      span: needle.length
    }
  }

  let qi = 0
  let score = 0
  let consecutive = 0
  let first = -1
  let last = -1

  for (let hi = 0; hi < hay.length && qi < needle.length; hi++) {
    if (hay[hi] !== needle[qi]) continue
    if (first < 0) first = hi
    const prev = last
    last = hi
    consecutive = prev >= 0 && hi === prev + 1 ? consecutive + 1 : 0
    score += 2 + consecutive * 3

    if (hi === 0 || hay[hi - 1] === " " || hay[hi - 1] === "/" || hay[hi - 1] === "-") {
      score += 10
    }
    qi++
  }

  if (qi < needle.length || first < 0) return null

  const span = last - first + 1
  score -= Math.max(0, span - needle.length)
  score -= Math.floor(hay.length / 8)
  return { score, span }
}

/** Best field score for a row, or null when the query is not a subsequence. */
export function fuzzyScore(row: PortProcess, query: string): number | null {
  const needle = query.trim().toLowerCase()
  if (!needle) return 0

  const fields = [String(row.port), row.processName, row.command, row.cwd, row.user]
  let best: FieldScore | null = null
  for (const field of fields) {
    const hit = scoreField(field, needle)
    if (!hit) continue
    if (!best || hit.score > best.score || (hit.score === best.score && hit.span < best.span)) {
      best = hit
    }
  }
  return best ? best.score : null
}

/** Rank rows for the fuzzy fallback, highest score first, then port order. */
export function fuzzySearch(rows: readonly PortProcess[], query: string): PortProcess[] {
  const scored: Array<{ row: PortProcess; score: number }> = []
  for (const row of rows) {
    const score = fuzzyScore(row, query)
    if (score !== null) scored.push({ row, score })
  }
  scored.sort((a, b) => b.score - a.score || a.row.port - b.row.port)
  return scored.map((hit) => hit.row)
}
