// Search execution: plan, fetch, merge, filter, sort, cache. Updates the store.
import { signal } from '@preact/signals'
import type { Station } from '../core/types'
import { favorites, lastQuery, results, search, setStatus, settings } from '../core/store'
import { log } from '../core/log'
import { searchStations, topVoted } from '../api'
import { parseQuery, formatQuery, DEFAULT_LIMIT, DEFAULT_RADIUS_KM, type GeoQuery } from './query'
import { flyMapTo, haversineKm, type LatLon } from './geo'
import { parseLatLon, resolvePlace } from './places'
import { filterAndSort } from './filter'
import { DEFAULT_SORT, MAX_PARALLEL, isNarrowing, planRequests } from './plan'
import { fuzzyRank, fuzzyRequests } from './fuzzy'
import { genresOf, spellingsFor } from './genres'
import { vocab } from './vocab'
import type { RBSearchParams } from '../api'

/** A picked genre's spellings: the directory's own once the vocabulary is loaded, guessed before. */
const spell = (t: string): string[] => spellingsFor(t, genresOf(vocab.peek().tags))

export const CACHE_TTL_MS = 10 * 60 * 1000
const CACHE_MAX = 12

interface CacheEntry {
  key: string
  pq: GeoQuery
  /** Merged API results, before client filtering. */
  stations: Station[]
  /** Some request returned its full limit, so more Stations may exist upstream. */
  truncated: boolean
  at: number
  /** Pages fetched so far (loadMore adds one: the same requests at the next offset). Absent means 1. */
  pages?: number
  /** The resolved near: point the requests used, so a next page asks the same thing. */
  origin?: LatLon
}

/** True while loadMore fetches the next page. */
export const loadingMore = signal(false)
/** The showing search can fetch more Stations: its last page came back full. */
export const canLoadMore = signal(false)

const cache = new Map<string, CacheEntry>()
let inflight: AbortController | null = null
let seq = 0

export function clearSearchCache(): void {
  cache.clear()
}

/** Normalised cache key: canonical query text with the name lower-cased. */
/** A search's parsed query with its page size: its own `limit:`, else Settings' "Stations per page" (user, 2026-12-22). */
export function searchQueryOf(text: string): GeoQuery {
  const pq = parseQuery(text)
  if (!/(?:^|\s)limit:/i.test(text)) pq.limit = settings.peek().pageSize ?? DEFAULT_LIMIT
  return pq
}

export function cacheKey(pq: GeoQuery): string {
  return formatQuery({ ...pq, name: pq.name.toLowerCase() })
}

function findCached(pq: GeoQuery, key: string): { entry: CacheEntry; narrowed: boolean } | null {
  const now = Date.now()
  let best: CacheEntry | null = null
  for (const [k, e] of cache) {
    if (now - e.at > CACHE_TTL_MS) {
      cache.delete(k)
      continue
    }
    if (k === key) {
      cache.delete(k) // refresh LRU position
      cache.set(k, e)
      return { entry: e, narrowed: false }
    }
    if (!e.truncated && isNarrowing(e.pq, pq) && (!best || e.stations.length < best.stations.length)) best = e
  }
  return best ? { entry: best, narrowed: true } : null
}

/** Exact-key lookup, no narrowing: fuzzy entries are never a superset of anything. */
function peek(key: string): CacheEntry | null {
  const e = cache.get(key)
  if (!e) return null
  if (Date.now() - e.at > CACHE_TTL_MS) {
    cache.delete(key)
    return null
  }
  cache.delete(key)
  cache.set(key, e)
  return e
}

/** Own key for the fuzzy fallback of a query; the NUL prefix cannot collide with a typed query. */
const fuzzyKey = (key: string) => `\u0000fuzzy ${key}`

function remember(entry: CacheEntry): void {
  cache.delete(entry.key)
  cache.set(entry.key, entry)
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string)
}

async function pool<T>(tasks: Array<() => Promise<T>>, width: number): Promise<PromiseSettledResult<T>[]> {
  const out: PromiseSettledResult<T>[] = new Array(tasks.length)
  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++
      try {
        out[i] = { status: 'fulfilled', value: await tasks[i]!() }
      } catch (reason) {
        out[i] = { status: 'rejected', reason }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, tasks.length) }, worker))
  return out
}

function describeError(e: unknown): string {
  if (e instanceof DOMException && e.name === 'TimeoutError') return 'request timed out'
  if (e instanceof TypeError) return 'network unreachable'
  return e instanceof Error ? e.message : String(e)
}

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

interface Fetched {
  stations: Station[]
  truncated: boolean
  partial: boolean
}

/** Run the requests through the pool, merge and dedupe by uuid. Throws when every request failed. */
async function fetchRequests(requests: RBSearchParams[], signal: AbortSignal): Promise<Fetched> {
  const settled = await pool(
    requests.map((p) => () => searchStations(p, signal)),
    MAX_PARALLEL,
  )
  if (signal.aborted) throw signal.reason ?? new DOMException('aborted', 'AbortError')
  const seen = new Set<string>()
  const merged: Station[] = []
  let truncated = false
  let failed = 0
  let firstError: unknown
  settled.forEach((r, i) => {
    if (r.status === 'rejected') {
      failed++
      firstError ??= r.reason
      return
    }
    if (r.value.length >= (requests[i]!.limit ?? Infinity)) truncated = true
    for (const s of r.value) {
      if (!seen.has(s.uuid)) {
        seen.add(s.uuid)
        merged.push(s)
      }
    }
  })
  if (failed === settled.length) throw firstError
  return { stations: merged, truncated, partial: failed > 0 }
}

async function fetchNetwork(pq: GeoQuery, signal: AbortSignal, origin?: LatLon): Promise<Fetched> {
  const plan = planRequests(pq, origin, spell)
  if (plan.kind === 'top') {
    const stations = await topVoted(plan.limit, signal)
    return { stations, truncated: stations.length >= plan.limit, partial: false }
  }
  return fetchRequests(plan.requests, signal)
}

/**
 * The next page of the showing search: the same requests at the next offset, merged into its cache entry, then filtered and sorted
 * again. Radio Browser holds tens of thousands of Stations; a search shows a page of `limit` at a time and the list asks for more
 * as it nears its end. No-op while a page is loading, for close matches, Favorites, or once the last page came back short.
 */
export async function loadMore(): Promise<void> {
  const s = search.value
  if (s.status !== 'done' || s.fuzzy || loadingMore.peek()) return
  const pq = searchQueryOf(s.query)
  const key = cacheKey(pq)
  const e = peek(key)
  if (!e || !e.truncated || pq.favOnly) return
  const mine = seq
  const pages = e.pages ?? 1
  loadingMore.value = true
  const t0 = performance.now()
  try {
    const reqs = planList(pq, e.origin).map((r) => ({ ...r, offset: (r.limit ?? pq.limit) * pages }))
    const ctrl = new AbortController()
    const r = await fetchRequests(reqs, ctrl.signal)
    if (mine !== seq) return // a new search started meanwhile
    const seen = new Set(e.stations.map((x) => x.uuid))
    const added = r.stations.filter((x) => !seen.has(x.uuid))
    const merged = e.stations.concat(added)
    remember({ ...e, stations: merged, truncated: r.truncated && added.length > 0, pages: pages + 1, at: Date.now() })
    const rows = exactRowsOf(merged, pq, e.origin)
    const cap = pq.limit * (pages + 1)
    const before = results.peek()
    const next = rows.length > cap ? rows.slice(0, cap) : rows
    // A lucky pick put on top of the list (not one of the search's Stations) stays there.
    const top = before[0]
    const keepTop = top && !merged.some((x) => x.uuid === top.uuid) ? [top] : []
    results.value = keepTop.length ? [...keepTop, ...next] : next
    search.value = { ...search.peek(), total: rows.length }
    // More only while the last page was full and added Stations the list shows: else "more as you scroll" would never end.
    canLoadMore.value = r.truncated && added.length > 0 && next.length > before.length - keepTop.length
    log('search', `"${s.query}": page ${pages + 1}, +${added.length} Stations in ${Math.round(performance.now() - t0)} ms`)
  } catch (err) {
    if (mine === seq) setStatus(`More Stations unavailable: ${describeError(err)}`, 'warn')
  } finally {
    loadingMore.value = false
  }
}

/** Candidate pool for the fuzzy fallback: the query's other filters stay, the name becomes words and fragments of it. */
async function fetchFuzzy(pq: GeoQuery, signal: AbortSignal, origin?: LatLon): Promise<Fetched | null> {
  const plan = planRequests({ ...pq, name: '' }, origin, spell)
  const bases: RBSearchParams[] = plan.kind === 'top' ? [{}] : plan.requests
  const requests = fuzzyRequests(pq.name, bases)
  if (requests.length === 0) return null
  return fetchRequests(requests, signal)
}

// No timings in these lines: the Log keeps them (Settings → Diagnostics).
function fuzzySummary(query: string, shown: number, total: number): string {
  const count = total > shown ? `${shown} of ${total}` : `${shown}`
  return `No exact match for "${query}" · ${count} close ${total === 1 ? 'match' : 'matches'}`
}

function summary(shown: number, total: number, note: string): string {
  if (total === 0) return 'No Stations found'
  const count = total > shown ? `${shown} of ${total} Stations` : `${shown} ${shown === 1 ? 'Station' : 'Stations'}`
  return `${count}${note ? ` · ${note}` : ''}`
}

/** Coordinates a `near:` token points at, or null when the place is unknown. */
async function resolveOrigin(pq: GeoQuery): Promise<(LatLon & { label: string }) | null> {
  const n = pq.near!
  if (n.kind === 'point') return { lat: n.lat, lon: n.lon, label: `${n.lat.toFixed(2)}, ${n.lon.toFixed(2)}` }
  const pt = parseLatLon(n.name)
  return pt ? { ...pt, label: n.name } : resolvePlace(n.name)
}

/** Exact matches: every filter, the name as a substring, then near: distance and sort. */
function exactRowsOf(stations: Station[], pq: GeoQuery, origin: LatLon | null | undefined): Station[] {
  if (origin) {
    // near: strict distance filter, then nearest first unless sort: was given.
    const o = origin
    const km = pq.radiusKm ?? DEFAULT_RADIUS_KM
    const dist = new Map<Station, number>()
    for (const s of filterAndSort(stations, pq)) {
      if (!s.geo) continue
      const d = haversineKm(o, s.geo)
      if (d <= km) dist.set(s, d)
    }
    const rows = [...dist.keys()]
    if (!pq.sort.length) rows.sort((a, b) => dist.get(a)! - dist.get(b)!)
    return rows
  }
  return filterAndSort(stations, pq.sort.length || pq.favOnly ? pq : { ...pq, sort: DEFAULT_SORT })
}

/** The requests of a plan; the top-voted list is one request like any other, so it pages the same way. */
function planList(pq: GeoQuery, origin?: LatLon): RBSearchParams[] {
  const plan = planRequests(pq, origin, spell)
  return plan.kind === 'top' ? [{ order: 'votes', reverse: true, limit: plan.limit }] : plan.requests
}

async function execute(input: string, bypassCache: boolean): Promise<void> {
  const query = input.trim()
  const pq = searchQueryOf(query)
  const key = cacheKey(pq)
  inflight?.abort()
  const ctrl = new AbortController()
  inflight = ctrl
  const mine = ++seq
  const t0 = performance.now()

  lastQuery.value = query
  search.value = { query, status: 'loading' }
  canLoadMore.value = false

  let origin: (LatLon & { label: string }) | null = null

  const exactRows = (stations: Station[]): Station[] => exactRowsOf(stations, pq, origin)

  /** Close matches by name, best first; near: still limits the distance. */
  const fuzzyRows = (stations: Station[]): Station[] => {
    const ranked = fuzzyRank(stations, pq)
    if (!origin) return ranked
    const o = origin
    const km = pq.radiusKm ?? DEFAULT_RADIUS_KM
    return ranked.filter((s) => s.geo && haversineKm(o, s.geo) <= km)
  }

  const finish = (sorted: Station[], how: string, partial = false, fuzzy = false, pages = 1) => {
    const ms = performance.now() - t0
    const cap = pq.limit * pages
    results.value = sorted.length > cap ? sorted.slice(0, cap) : sorted
    const entry = fuzzy || pq.favOnly ? null : peek(key)
    canLoadMore.value = !!entry?.truncated
    search.value = { query, status: 'done', tookMs: Math.round(ms), total: sorted.length, ...(fuzzy ? { fuzzy: true } : {}) }
    let text = fuzzy ? fuzzySummary(query, results.value.length, sorted.length) : summary(results.value.length, sorted.length, how === 'network' ? '' : how)
    let level: 'info' | 'warn' = 'info'
    if (partial) {
      text += ' · partial'
      level = 'warn'
    }
    if (pq.unknown.length) {
      text = `Ignored unknown: ${pq.unknown.join(' ')} · ${text}`
      level = 'warn'
    }
    // A plain count is not announced: the list header shows it once. Close matches, nothing found, partial results and unknown
    // words still reach the status line; the phone toast skips the info ones, which the search line shows already.
    const plain = level === 'info' && !fuzzy && sorted.length > 0
    if (!plain) setStatus(text, level, { quiet: level === 'info' })
    log('search', `"${query}": ${sorted.length} ${fuzzy ? 'close matches' : 'Stations'} (${how}) in ${Math.round(ms)} ms`)
  }

  /** Show the exact matches. With none and a free-text name, try the fuzzy fallback (cached under its own key). */
  const resolve = async (stations: Station[], how: string, partial: boolean, pages = 1): Promise<void> => {
    const rows = exactRows(stations)
    if (rows.length > 0 || !pq.name) return finish(rows, how, partial, false, pages)
    const fkey = fuzzyKey(key)
    const hit = bypassCache ? null : peek(fkey)
    let candidates: Station[]
    let fuzzyHow = 'cached'
    let fuzzyPartial = false
    if (hit) candidates = hit.stations
    else {
      const r = await fetchFuzzy(pq, ctrl.signal, origin ?? undefined)
      if (mine !== seq || ctrl.signal.aborted) return
      if (!r) return finish(rows, how, partial)
      // truncated: a pool of candidates is never a complete superset, so it must not seed later narrowing.
      if (!r.partial) remember({ key: fkey, pq, stations: r.stations, truncated: true, at: Date.now() })
      candidates = r.stations
      fuzzyHow = 'network'
      fuzzyPartial = r.partial
    }
    const close = fuzzyRows(candidates)
    if (close.length === 0) return finish(rows, how, partial || fuzzyPartial)
    finish(close, fuzzyHow, partial || fuzzyPartial, true)
  }

  try {
    if (pq.near) {
      origin = await resolveOrigin(pq)
      if (mine !== seq || ctrl.signal.aborted) return
      if (!origin) {
        const name = pq.near.kind === 'place' ? pq.near.name : ''
        search.value = { query, status: 'error', error: `unknown place: ${name}`, tookMs: Math.round(performance.now() - t0) }
        setStatus(`Unknown place "${name}": try near:<city> or near:<lat>,<lon>`, 'warn')
        return
      }
      flyMapTo(origin.lat, origin.lon, pq.radiusKm ?? DEFAULT_RADIUS_KM, origin.label)
    }
    if (pq.favOnly) {
      finish(exactRows(favorites.value.map((f) => f.station)), 'favorites')
      return
    }
    if (!bypassCache) {
      const hit = findCached(pq, key)
      if (hit) {
        await resolve(hit.entry.stations, hit.narrowed ? 'narrowed from cache' : 'cached', false, hit.narrowed ? 1 : (hit.entry.pages ?? 1))
        return
      }
    }
    const r = await fetchNetwork(pq, ctrl.signal, origin ?? undefined)
    if (mine !== seq || ctrl.signal.aborted) return
    if (!r.partial) remember({ key, pq, stations: r.stations, truncated: r.truncated, at: Date.now(), ...(origin ? { origin: { lat: origin.lat, lon: origin.lon } } : {}) })
    await resolve(r.stations, 'network', r.partial)
  } catch (e) {
    if (mine !== seq || ctrl.signal.aborted || isAbort(e)) return
    const msg = describeError(e)
    search.value = { query, status: 'error', error: msg, tookMs: Math.round(performance.now() - t0) }
    setStatus(`Directory unavailable: ${msg}`, 'error')
    log('search', `"${query}" failed: ${msg}`, 'error')
  } finally {
    if (inflight === ctrl) inflight = null
  }
}

/** Run a search for the query string: updates store `search`, `results`, `lastQuery`. */
export function runSearch(input: string): Promise<void> {
  return execute(input, false)
}

/** Re-run the last query, bypassing the cache. */
export function refreshSearch(): Promise<void> {
  return execute(search.value.query || lastQuery.value, true)
}
