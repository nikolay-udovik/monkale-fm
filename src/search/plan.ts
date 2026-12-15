// Plan the API requests for a ParsedQuery, and decide when a cached set can be narrowed locally.
import type { SortKey, SortSpec } from '../core/types'
import type { RBSearchParams } from '../api'
import { DEFAULT_RADIUS_KM, type GeoQuery } from './query'
import type { LatLon } from './geo'
import { genreKey, guessSpellings } from './genres'

/** Upper bound on requests one search may fan out to (concurrency is capped separately). */
export const MAX_REQUESTS = 12
export const MAX_PARALLEL = 6

/** What the API returns when no sort is given and what the client uses for network results. */
export const DEFAULT_SORT: SortSpec[] = [{ key: 'votes', dir: 'desc' }]

const API_ORDER: Record<SortKey, NonNullable<RBSearchParams['order']>> = {
  votes: 'votes',
  clicks: 'clickcount',
  trend: 'clicktrend',
  bitrate: 'bitrate',
  name: 'name',
  country: 'country',
  codec: 'codec',
  random: 'random',
}

export type Plan = { kind: 'top'; limit: number } | { kind: 'search'; requests: RBSearchParams[] }

/**
 * The tag spellings to ask for: each picked genre's spellings (`spell`), taken round-robin so every genre's main spelling comes
 * first, at most MAX_REQUESTS. Pure.
 */
export function tagRequestValues(tags: readonly string[], spell: (t: string) => string[]): string[] {
  const lists = tags.map((t) => spell(t))
  const out: string[] = []
  const seen = new Set<string>()
  for (let i = 0; out.length < MAX_REQUESTS && lists.some((l) => i < l.length); i++) {
    for (const l of lists) {
      const v = l[i]
      if (v == null || seen.has(v.toLowerCase())) continue
      seen.add(v.toLowerCase())
      out.push(v)
      if (out.length >= MAX_REQUESTS) break
    }
  }
  return out
}

/**
 * OR lists (genres, cc, lang, codec) become one request per value. A genre asks for each of its spellings (`spell`: the
 * directory's, else guessed), and several genres mean any of them, like several countries. The product is capped at
 * MAX_REQUESTS: a country, language or codec list that would exceed it is left to the strict client filter instead (genres
 * never are: the client filter cannot add Stations a request did not fetch).
 */
export function planRequests(q: GeoQuery, origin?: LatLon, spell: (t: string) => string[] = guessSpellings): Plan {
  const geo = !!q.near && !!origin
  const hasFilters =
    geo ||
    !!q.name ||
    q.tags.length > 0 ||
    q.countrycodes.length > 0 ||
    !!q.country ||
    q.languages.length > 0 ||
    q.codecs.length > 0 ||
    q.bitrateMin != null ||
    q.bitrateMax != null ||
    q.httpsOnly ||
    q.geoOnly
  if (!hasFilters && q.sort.length === 0) return { kind: 'top', limit: q.limit }

  const first = q.sort[0] ?? DEFAULT_SORT[0]!
  const base: RBSearchParams = { order: API_ORDER[first.key], reverse: first.dir === 'desc', limit: q.limit }
  if (q.name) base.name = q.name
  if (q.country) {
    base.country = q.country
    base.countryExact = true
  }
  if (q.bitrateMin != null) base.bitrateMin = q.bitrateMin
  if (q.bitrateMax != null) base.bitrateMax = q.bitrateMax
  if (q.httpsOnly) base.is_https = true
  if (q.geoOnly || geo) base.has_geo_info = true
  if (geo) {
    base.geo_lat = origin!.lat
    base.geo_long = origin!.lon
    base.geo_distance = Math.round((q.radiusKm ?? DEFAULT_RADIUS_KM) * 1000)
  }

  let combos: RBSearchParams[] = [base]
  const dims: Array<[values: string[], apply: (p: RBSearchParams, v: string) => void]> = [
    [
      tagRequestValues(q.tags, spell),
      (p, v) => {
        p.tagList = [v]
        p.tagExact = true
      },
    ],
    [q.countrycodes, (p, v) => void (p.countrycode = v)],
    [
      q.languages,
      (p, v) => {
        p.language = v
        p.languageExact = true
      },
    ],
    [q.codecs, (p, v) => void (p.codec = v)],
  ]
  for (const [values, apply] of dims) {
    if (values.length === 0) continue
    if (values.length > 1 && combos.length * values.length > MAX_REQUESTS) continue
    combos = combos.flatMap((c) =>
      values.map((v) => {
        const p = { ...c }
        apply(p, v)
        return p
      }),
    )
  }
  return { kind: 'search', requests: combos }
}

const lc = (s: string) => s.toLowerCase()

function nearKey(q: GeoQuery): string {
  const n = q.near!
  return n.kind === 'point' ? `${n.lat},${n.lon}` : lc(n.name)
}

function subset(a: string[], b: string[]): boolean {
  return a.every((x) => b.includes(x))
}

/**
 * True when every Station matching `nw` also matches `old` (nw only adds constraints that the client
 * can apply). Then a complete fetch for `old` contains everything `nw` needs. Sort and limit are
 * client-side and may differ.
 */
export function isNarrowing(old: GeoQuery, nw: GeoQuery): boolean {
  if (old.near || nw.near) {
    // A near search only narrows to the same point with an equal or smaller radius.
    if (!old.near || !nw.near || nearKey(old) !== nearKey(nw)) return false
    if ((nw.radiusKm ?? DEFAULT_RADIUS_KM) > (old.radiusKm ?? DEFAULT_RADIUS_KM)) return false
  }
  if (!lc(nw.name).includes(lc(old.name))) return false
  // Genres are an OR list too (spelling aside): fewer genres narrow, more widen.
  if (old.tags.length && !(nw.tags.length && subset(nw.tags.map(genreKey), old.tags.map(genreKey)))) return false
  if (old.countrycodes.length && !(nw.countrycodes.length && subset(nw.countrycodes, old.countrycodes))) return false
  if (old.country && lc(old.country) !== lc(nw.country ?? '')) return false
  if (old.languages.length && !(nw.languages.length && subset(nw.languages, old.languages))) return false
  if (old.codecs.length && !(nw.codecs.length && subset(nw.codecs, old.codecs))) return false
  if (old.bitrateMin != null && !(nw.bitrateMin != null && nw.bitrateMin >= old.bitrateMin)) return false
  if (old.bitrateMax != null && !(nw.bitrateMax != null && nw.bitrateMax <= old.bitrateMax)) return false
  if (old.votesMin != null && !(nw.votesMin != null && nw.votesMin >= old.votesMin)) return false
  if (old.clicksMin != null && !(nw.clicksMin != null && nw.clicksMin >= old.clicksMin)) return false
  if (old.httpsOnly && !nw.httpsOnly) return false
  if (old.geoOnly && !nw.geoOnly) return false
  if (old.hls != null && nw.hls !== old.hls) return false
  return true
}
