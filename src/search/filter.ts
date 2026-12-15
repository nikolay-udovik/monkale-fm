// Pure client-side filtering and stable multi-key sort. Every filter is strict.
import type { ParsedQuery, SortSpec, Station } from '../core/types'
import { genreKey } from './genres'

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

function hasLang(s: Station, set: Set<string>): boolean {
  const l = s.language
  if (!l) return false
  if (!l.includes(',')) return set.has(l.toLowerCase())
  return l.split(',').some((p) => set.has(p.trim().toLowerCase()))
}

/**
 * Build the predicate for every filter in q (`fav` is not applied here: the caller feeds Favorites in).
 * Precomputes lower-cased values once, so the per-Station work is O(tags).
 */
export function compileFilter(q: ParsedQuery): (s: Station) => boolean {
  const name = q.name.toLowerCase()
  // Genres: any of them (an OR list, like countries), whatever the spelling ("hiphop" = "hip hop" = "hip-hop").
  const genres = q.tags.length ? new Set(q.tags.map(genreKey)) : null
  const ccs = q.countrycodes.length ? new Set(q.countrycodes.map((c) => c.toUpperCase())) : null
  const country = q.country?.toLowerCase()
  const langs = q.languages.length ? new Set(q.languages.map((l) => l.toLowerCase())) : null
  const codecs = q.codecs.length ? new Set(q.codecs.map((c) => c.toLowerCase())) : null
  const { bitrateMin, bitrateMax, votesMin, clicksMin } = q
  const brActive = bitrateMin != null || bitrateMax != null

  return (s) => {
    if (name && !s.name.toLowerCase().includes(name)) return false
    if (genres && !s.tags.some((t) => genres.has(genreKey(t)))) return false
    if (ccs && !(s.countrycode && ccs.has(s.countrycode.toUpperCase()))) return false
    if (country && s.country?.toLowerCase() !== country) return false
    if (langs && !hasLang(s, langs)) return false
    if (codecs && !(s.codec && codecs.has(s.codec.toLowerCase()))) return false
    if (brActive) {
      const b = s.bitrate
      if (!b) return false // unknown bitrate never satisfies a bitrate constraint
      if (bitrateMin != null && b < bitrateMin) return false
      if (bitrateMax != null && b > bitrateMax) return false
    }
    if (votesMin != null && (s.votes ?? 0) < votesMin) return false
    if (clicksMin != null && (s.clickcount ?? 0) < clicksMin) return false
    if (q.httpsOnly && !s.https) return false
    if (q.geoOnly && !s.geo) return false
    if (q.hls === true && !s.hls) return false
    if (q.hls === false && s.hls) return false
    return true
  }
}

interface Row {
  s: Station
  i: number
  k: (number | string)[]
}

function sortKey(s: Station, key: SortSpec['key']): number | string {
  switch (key) {
    case 'votes':
      return s.votes ?? 0
    case 'clicks':
      return s.clickcount ?? 0
    case 'trend':
      return s.clicktrend ?? 0
    case 'bitrate':
      return s.bitrate ?? 0
    case 'name':
      return s.name
    case 'country':
      return s.country ?? ''
    case 'codec':
      return s.codec ?? ''
    case 'random':
      return Math.random()
  }
}

/** Stable multi-key sort. Keys are computed once per Station. Missing text values sort last. */
export function sortStations(stations: Station[], specs: SortSpec[]): Station[] {
  if (specs.length === 0 || stations.length < 2) return stations.slice()
  const rows: Row[] = stations.map((s, i) => ({ s, i, k: specs.map((sp) => sortKey(s, sp.key)) }))
  rows.sort((a, b) => {
    for (let j = 0; j < specs.length; j++) {
      const x = a.k[j]!
      const y = b.k[j]!
      let c: number
      if (typeof x === 'number') c = x - (y as number)
      else {
        const ys = y as string
        if (!x && !ys) c = 0
        else if (!x) return 1
        else if (!ys) return -1
        else c = collator.compare(x, ys)
      }
      if (c !== 0) return specs[j]!.dir === 'desc' ? -c : c
    }
    return a.i - b.i
  })
  return rows.map((r) => r.s)
}

/**
 * Pure: apply every filter in q, then the full multi-key sort (no sort keys keeps the input order).
 * Does not apply `limit` or `fav`.
 */
export function filterAndSort(stations: Station[], q: ParsedQuery): Station[] {
  const keep = compileFilter(q)
  const out: Station[] = []
  for (const s of stations) if (keep(s)) out.push(s)
  return q.sort.length ? sortStations(out, q.sort) : out
}
