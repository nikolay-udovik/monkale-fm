// Facets: counts per value within the current results, and the query-string toggle.
import type { FacetBucket, FacetKind, Facets, Station } from '../core/types'
import { parseQuery, tokenize, type Token } from './query'
import { genreKey } from './genres'

export const FACET_CAP = 30

/** Bitrate buckets: value (used in tokens) and label (shown). */
export const BITRATE_BUCKETS = [
  { value: '<64', label: '<64', min: 1, max: 63 },
  { value: '64-127', label: '64–127', min: 64, max: 127 },
  { value: '128-191', label: '128–191', min: 128, max: 191 },
  { value: '192-255', label: '192–255', min: 192, max: 255 },
  { value: '256+', label: '256+', min: 256, max: Infinity },
] as const

function top(counts: Map<string, { label: string; count: number }>): FacetBucket[] {
  const out: FacetBucket[] = []
  for (const [value, { label, count }] of counts) out.push({ value, label, count })
  out.sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))
  return out.length > FACET_CAP ? out.slice(0, FACET_CAP) : out
}

function bump(m: Map<string, { label: string; count: number }>, value: string, label: string): void {
  const e = m.get(value)
  if (e) e.count++
  else m.set(value, { label, count: 1 })
}

export function computeFacets(stations: Station[]): Facets {
  const countries = new Map<string, { label: string; count: number }>()
  const tags = new Map<string, { label: string; count: number }>()
  const codecs = new Map<string, { label: string; count: number }>()
  const languages = new Map<string, { label: string; count: number }>()
  const br = BITRATE_BUCKETS.map(() => 0)

  for (const s of stations) {
    if (s.countrycode) bump(countries, s.countrycode.toUpperCase(), s.country || s.countrycode.toUpperCase())
    for (const t of s.tags) bump(tags, t, t)
    if (s.codec) bump(codecs, s.codec.toLowerCase(), s.codec.toUpperCase())
    if (s.language) bump(languages, s.language.toLowerCase(), s.language.toLowerCase())
    const b = s.bitrate
    if (b && b > 0) {
      for (let i = 0; i < BITRATE_BUCKETS.length; i++) {
        if (b <= BITRATE_BUCKETS[i]!.max) {
          br[i]!++
          break
        }
      }
    }
  }

  const bitrates: FacetBucket[] = []
  BITRATE_BUCKETS.forEach((bk, i) => {
    if (br[i]! > 0) bitrates.push({ value: bk.value, label: bk.label, count: br[i]! })
  })
  bitrates.sort((a, b) => b.count - a.count) // stable: ties keep bucket order

  return { countries: top(countries), tags: top(tags), codecs: top(codecs), languages: top(languages), bitrates }
}

const quoteIfSpaced = (s: string) => (/\s/.test(s) ? `"${s}"` : s)

const LIST_KINDS = {
  countries: { prefixes: ['cc:'], canon: 'cc', norm: (s: string) => s.trim().toUpperCase() },
  languages: { prefixes: ['lang:', 'language:'], canon: 'lang', norm: (s: string) => s.trim().toLowerCase() },
  codecs: { prefixes: ['codec:'], canon: 'codec', norm: (s: string) => s.trim().toLowerCase() },
} as const

function parseBucket(value: string): { min?: number; max?: number } | null {
  const v = value.trim()
  let m = /^<\s*(\d+)$/.exec(v)
  if (m) return { max: Number(m[1]) - 1 }
  m = /^(\d+)\s*\+$/.exec(v)
  if (m) return { min: Number(m[1]) }
  m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(v)
  if (m) return { min: Number(m[1]), max: Number(m[2]) }
  return null
}

const isKeyed = (t: Token) => !t.raw.startsWith('"')

/**
 * Return the query string with the Facet token added, or removed when already present.
 * Works on tokens, so the Listener's own wording and order are kept. Countries, languages and
 * codecs share one list token (cc:DE,AT), which is an OR; a bitrate range replaces the old one.
 */
export function applyFacet(query: string, kind: FacetKind, value: string): string {
  const toks = tokenize(query)
  const join = (t: Token[]) => t.map((x) => x.raw).join(' ')

  if (kind === 'tags') {
    const tag = value.trim().toLowerCase()
    if (!tag) return join(toks)
    // The same genre in any spelling is the same token: picking "hiphop" removes a typed #"hip hop".
    const key = genreKey(tag)
    const has = (t: Token) => isKeyed(t) && t.text.startsWith('#') && genreKey(t.text.slice(1)) === key
    if (toks.some(has)) return join(toks.filter((t) => !has(t)))
    return join([...toks, { raw: `#${quoteIfSpaced(tag)}`, text: `#${tag}` }])
  }

  if (kind === 'bitrates') {
    const b = parseBucket(value)
    if (!b) return join(toks)
    const isBr = (t: Token) => isKeyed(t) && /^br(>=|<=|:)/i.test(t.text)
    const cur = parseQuery(query)
    const rest = toks.filter((t) => !isBr(t))
    if (cur.bitrateMin === b.min && cur.bitrateMax === b.max) return join(rest)
    const raw =
      b.min != null && b.max != null ? `br:${b.min}-${b.max}` : b.min != null ? `br>=${b.min}` : `br<=${b.max}`
    return join([...rest, { raw, text: raw }])
  }

  const spec = LIST_KINDS[kind]
  const v = spec.norm(value)
  if (!v) return join(toks)
  const isKey = (t: Token) => isKeyed(t) && spec.prefixes.some((p) => t.text.toLowerCase().startsWith(p))
  const existing: string[] = []
  let first = -1
  toks.forEach((t, i) => {
    if (!isKey(t)) return
    if (first < 0) first = i
    for (const part of t.text.slice(t.text.indexOf(':') + 1).split(',')) {
      const n = spec.norm(part)
      if (n && !existing.includes(n)) existing.push(n)
    }
  })
  const next = existing.includes(v) ? existing.filter((x) => x !== v) : [...existing, v]
  const out: Token[] = []
  toks.forEach((t, i) => {
    if (!isKey(t)) out.push(t)
    else if (i === first && next.length) {
      const raw = `${spec.canon}:${quoteIfSpaced(next.join(','))}`
      out.push({ raw, text: raw })
    }
  })
  if (first < 0 && next.length) {
    const raw = `${spec.canon}:${quoteIfSpaced(next.join(','))}`
    out.push({ raw, text: raw })
  }
  return join(out)
}
