// Genres: Radio Browser's tags are free text, so one genre comes in several spellings ("hiphop", "hip hop", "hip-hop").
// A genre is every tag with the same key: lower case, letters and digits only. The lists show one row per genre (its most
// used spelling, the counts summed); a search for it asks for every spelling and merges the answers. Pure, memoised.
import type { VocabEntry } from './suggest'

/** The genre a tag belongs to: lower case, letters and digits only ("Hip-Hop" and "hip hop" are both "hiphop"). */
export function genreKey(tag: string): string {
  return tag.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

export interface Genres {
  /**
   * One entry per genre, the counts of every spelling summed, biggest first. Its value and label are the easiest spelling to read:
   * one with spaces when there is one ("hip hop", not "hiphop"), else the most used.
   */
  entries: VocabEntry[]
  /** Every spelling of a genre, by key, the most used first. */
  spellings: ReadonlyMap<string, readonly string[]>
}

let memoSrc: readonly VocabEntry[] | null = null
let memo: Genres = { entries: [], spellings: new Map() }

/** Group the directory's tags into genres. Memoised on the list. */
export function genresOf(tags: readonly VocabEntry[]): Genres {
  if (tags === memoSrc) return memo
  const groups = new Map<string, VocabEntry[]>()
  for (const t of tags) {
    const k = genreKey(t.value)
    if (!k) continue
    const g = groups.get(k)
    if (g) g.push(t)
    else groups.set(k, [t])
  }
  const entries: VocabEntry[] = []
  const spellings = new Map<string, string[]>()
  for (const [k, g] of groups) {
    g.sort((a, b) => b.count - a.count)
    const shown = g.find((t) => /\s/.test(t.value)) ?? g[0]!
    entries.push({ value: shown.value, label: shown.label, count: g.reduce((n, t) => n + t.count, 0) })
    spellings.set(k, g.map((t) => t.value))
  }
  entries.sort((a, b) => b.count - a.count)
  memoSrc = tags
  memo = { entries, spellings }
  return memo
}

/** The usual spellings of a tag without the directory: as typed, and with its spaces and dashes swapped or dropped. */
export function guessSpellings(tag: string): string[] {
  const t = tag.trim().toLowerCase()
  if (!t) return []
  const out = new Set<string>([t])
  if (/[\s-]/.test(t)) {
    out.add(t.replace(/[\s-]+/g, ' '))
    out.add(t.replace(/[\s-]+/g, '-'))
    out.add(t.replace(/[\s-]+/g, ''))
  }
  return [...out]
}

/**
 * Every spelling to ask the directory for, for one picked genre: the directory's own (most used first) when it lists the
 * genre, else the guessed ones (the vocabulary may not be loaded yet, or the tag is rare). At most `cap`.
 */
export function spellingsFor(tag: string, g: Genres, cap = 4): string[] {
  const known = g.spellings.get(genreKey(tag))
  return (known && known.length > 0 ? [...known] : guessSpellings(tag)).slice(0, cap)
}
