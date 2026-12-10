// Typo-tolerant name matching, used when an exact name search finds nothing. Pure: no network, no store.
// The Radio Browser `name=` filter is a substring match, so one wrong letter returns 0 Stations. The fallback fetches a bounded
// pool of candidates (whole words and 4-letter fragments of the query), then scores each Station name word by word.
import type { ParsedQuery, Station } from '../core/types'
import type { RBSearchParams } from '../api'
import { DEFAULT_SORT } from './plan'
import { filterAndSort } from './filter'

/** At most this many fallback requests per search. */
export const FUZZY_MAX_REQUESTS = 8
/** Stations asked for per fallback request (most voted first). */
export const FUZZY_LIMIT = 150
/** Share of the non-stop query words that must match. */
export const FUZZY_COVERAGE = 0.6
const FRAGMENT = 4

/** Words that say little about a name. They never need to match, but they score when they do. */
export const STOP_WORDS: ReadonlySet<string> = new Set([
  'radio', 'radios', 'fm', 'am', 'the', 'de', 'la', 'le', 'el', 'les', 'and', 'of', 'y',
  'online', 'music', 'musica', 'web', 'internet', 'live', 'stream', 'station',
])

/** Lower-case and strip diacritics (NFD, drop combining marks). */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
}

/** Split text into lower-case letter/digit words (diacritics kept). */
export function wordsOf(s: string): string[] {
  return s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

/**
 * Damerau-Levenshtein distance (optimal string alignment: insert, delete, substitute, and swap of two
 * neighbouring letters each cost 1).
 */
export function damerauLevenshtein(a: string, b: string): number {
  if (a === b) return 0
  const n = a.length
  const m = b.length
  if (n === 0) return m
  if (m === 0) return n
  let prev2: number[] = []
  let prev: number[] = Array.from({ length: m + 1 }, (_, j) => j)
  for (let i = 1; i <= n; i++) {
    const cur: number[] = [i]
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let d = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2]! + 1)
      cur[j] = d
    }
    prev2 = prev
    prev = cur
  }
  return prev[m]!
}

export interface FuzzyQuery {
  /** The name's words as typed (lower-case, diacritics kept): what goes into API requests. */
  raw: string[]
  /** Normalised words that must match (stop words dropped, unless they are all there is). */
  core: string[]
  /** Normalised stop words: they add to the score when they match. */
  stop: string[]
}

export function parseFuzzy(name: string): FuzzyQuery {
  const raw = wordsOf(name)
  const norm = raw.map(normalize)
  const core = norm.filter((w) => !STOP_WORDS.has(w))
  if (core.length === 0) return { raw, core: norm, stop: [] }
  return { raw, core, stop: norm.filter((w) => STOP_WORDS.has(w)) }
}

/** Points for one query word against one Station word. */
function pointsFor(q: string, w: string): number {
  if (q === w) return 1
  if (q.length >= 3 && w.length > q.length && w.startsWith(q)) return 0.9
  const max = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0
  if (max && Math.abs(q.length - w.length) <= max && damerauLevenshtein(q, w) <= max) return 0.75
  return 0
}

function bestPoints(q: string, words: string[]): number {
  let best = 0
  for (const w of words) {
    const p = pointsFor(q, w)
    if (p > best) {
      best = p
      if (p === 1) break
    }
  }
  return best
}

/** Score of a Station name for the query, or 0 when too few non-stop words match. */
export function scoreName(fq: FuzzyQuery, stationName: string): number {
  const words = wordsOf(normalize(stationName))
  let matched = 0
  let score = 0
  for (const q of fq.core) {
    const p = bestPoints(q, words)
    if (p > 0) {
      matched++
      score += p
    }
  }
  if (fq.core.length === 0 || matched / fq.core.length < FUZZY_COVERAGE - 1e-9) return 0
  for (const q of fq.stop) score += bestPoints(q, words)
  return score
}

/**
 * Search terms for the candidate requests, most useful first: each non-stop word, then overlapping 4-letter fragments of words
 * with 5 or more letters (so `gitty` still finds "gritty" through `itty`). Terms under 3 letters are dropped, and so is a term
 * equal to the whole name, which the exact search already tried. A query of stop words only yields no fragments.
 */
export function candidateTerms(name: string): string[] {
  const fq = parseFuzzy(name)
  const whole = wordsOf(name).join(' ')
  const stopOnly = fq.stop.length === 0 && fq.core.length > 0 && fq.core.every((w) => STOP_WORDS.has(w))
  const words = stopOnly ? fq.raw : fq.raw.filter((w) => !STOP_WORDS.has(normalize(w)))
  const out: string[] = []
  const add = (t: string) => {
    if (t.length >= 3 && t !== whole && !out.includes(t)) out.push(t)
  }
  for (const w of words) add(w)
  if (!stopOnly) {
    const frags = words.filter((w) => w.length > FRAGMENT).map((w) => Array.from({ length: w.length - FRAGMENT + 1 }, (_, i) => w.slice(i, i + FRAGMENT)))
    // Interleave so every long word gets fragments before any word gets all of its own.
    for (let i = 0; frags.some((f) => i < f.length); i++) for (const f of frags) if (i < f.length && !STOP_WORDS.has(normalize(f[i]!))) add(f[i]!)
  }
  return out
}

/**
 * The bounded fallback requests: one per (term, base request). `bases` carry the query's other API filters (tags, country,
 * codec, geo...) and are made to order by votes with a fixed limit.
 */
export function fuzzyRequests(name: string, bases: RBSearchParams[]): RBSearchParams[] {
  const out: RBSearchParams[] = []
  for (const term of candidateTerms(name)) {
    for (const b of bases) out.push({ ...b, name: term, order: 'votes', reverse: true, limit: FUZZY_LIMIT })
  }
  return out.slice(0, FUZZY_MAX_REQUESTS)
}

/**
 * Close matches among `stations`: every other filter of `q` applies, the name substring filter does not. Best score first,
 * ties in the query's sort (default: votes).
 */
export function fuzzyRank(stations: Station[], q: ParsedQuery): Station[] {
  const fq = parseFuzzy(q.name)
  const rows = filterAndSort(stations, { ...q, name: '', sort: q.sort.length ? q.sort : DEFAULT_SORT })
  const scored: Array<{ s: Station; score: number }> = []
  for (const s of rows) {
    const score = scoreName(fq, s.name)
    if (score > 0) scored.push({ s, score })
  }
  scored.sort((a, b) => b.score - a.score) // stable: the sort order above breaks ties
  return scored.map((x) => x.s)
}
