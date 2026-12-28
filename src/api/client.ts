// Radio Browser HTTP client: mirror discovery, failover, timeouts, request logging.
// Plain GET (and one form POST) with no custom headers, so every call is a CORS simple request.
import type { Station } from '../core/types'
import { fetchWithTimeout, dayKey } from '../core/util'
import { log, logRequest } from '../core/log'
import { readJSON, writeJSON } from '../core/persist'
import { settings } from '../core/store'
import { normalizeStations } from './normalize'
import { apiLastRequest, apiServer, apiServerList, buildHostList, isMirrorHost } from './server'
import { effect, untracked } from '@preact/signals'

export interface RBSearchParams {
  name?: string
  tagList?: string[]
  /** Match tags exactly instead of by substring. */
  tagExact?: boolean
  countrycode?: string
  country?: string
  countryExact?: boolean
  language?: string
  /** Match the language as an exact element of the Station's list. */
  languageExact?: boolean
  codec?: string
  bitrateMin?: number
  bitrateMax?: number
  is_https?: boolean
  has_geo_info?: boolean
  /** Only Stations without coordinates (`has_geo_info=false`). */
  noGeo?: boolean
  /** Radio Browser's `state` (often the city), matched exactly with `stateExact`. */
  state?: string
  stateExact?: boolean
  /** Radius search: the three go together (geo_distance alone is an HTTP 500). geo_distance is in metres. */
  geo_lat?: number
  geo_long?: number
  geo_distance?: number
  order?: 'name' | 'votes' | 'clickcount' | 'clicktrend' | 'bitrate' | 'country' | 'codec' | 'random'
  reverse?: boolean
  limit?: number
  offset?: number
}

export const DISCOVERY_URL = 'https://all.api.radio-browser.info/json/servers'
// Checked 2026-12-11: all.api, de1 and de2 answered 503 while fi1 served, so fi1 stays in the built-in list.
export const FALLBACK_HOSTS = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info', 'fi1.api.radio-browser.info']
export const REQUEST_TIMEOUT_MS = 8000
const DISCOVERY_TIMEOUT_MS = 5000
const BENCH_MS = 10 * 60 * 1000
/** Hosts tried per request (the first plus two failovers): enough to reach the one built-in host still up when the others fail. */
const MAX_ATTEMPTS = 3
const BYUUID_CHUNK = 50
const CLICKS_KEY = 'mr:v1:clicks'

class HttpError extends Error {
  constructor(
    readonly status: number,
    message?: string,
  ) {
    super(message ?? `HTTP ${status}`)
  }
}

// ---------- hosts ----------

let hosts: string[] | null = null
let discovering: Promise<string[]> | null = null
/** Mirrors found by /json/servers (null until discovery has run). */
let found: string[] | null = null
let current = 0
const benched = new Map<string, number>()

function shuffle<T>(a: T[]): T[] {
  const out = a.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/** The host list for the chosen server and what discovery found so far. */
function compose(): string[] {
  return buildHostList(apiServer.peek(), found ?? [], FALLBACK_HOSTS, shuffle)
}

/** Ask /json/servers for the mirrors, once. Never rejects: on failure the list is empty and the built-ins serve. */
async function discoverMirrors(): Promise<string[]> {
  const t0 = performance.now()
  const list: string[] = []
  try {
    const res = await fetchWithTimeout(DISCOVERY_URL, { timeoutMs: DISCOVERY_TIMEOUT_MS })
    if (!res.ok) throw new HttpError(res.status)
    const data: unknown = await res.json()
    if (Array.isArray(data)) {
      for (const e of data) {
        const name = (e as { name?: unknown } | null)?.name
        if (isMirrorHost(name)) list.push(name.toLowerCase())
      }
    }
    logRequest('api', `GET all.api.radio-browser.info/json/servers: ${new Set(list).size} hosts`, performance.now() - t0, true)
  } catch (e) {
    logRequest('api', `GET all.api.radio-browser.info/json/servers failed (${errText(e)}), using built-in hosts`, performance.now() - t0, false)
  }
  found = [...new Set(list)]
  apiServerList.value = found
  return found
}

async function discover(): Promise<string[]> {
  await (found ? Promise.resolve(found) : discoverMirrors())
  const list = compose()
  hosts = list
  current = 0
  log('api', `API host: ${list[0]}`)
  return list
}

function getHosts(): Promise<string[]> {
  if (hosts) return Promise.resolve(hosts)
  if (apiServer.peek().mode === 'custom') {
    // No discovery needed: the Listener named the server.
    hosts = compose()
    current = 0
    log('api', `API host: ${hosts[0]} (custom)`)
    return Promise.resolve(hosts)
  }
  discovering ??= discover()
  return discovering
}

/** Load the mirror list for the Settings picker (runs discovery once, whatever server is chosen). */
export async function loadApiServers(): Promise<string[]> {
  return found ?? discoverMirrors()
}

// A new choice takes effect on the next request, without a reload.
let firstChoice = true
effect(() => {
  const c = apiServer.value
  current = 0
  benched.clear()
  discovering = null
  hosts = null
  if (firstChoice) firstChoice = false
  else untracked(() => log('api', `API server: ${c.mode === 'auto' ? 'auto' : `${c.mode} ${c.host}`}`))
})

/** Host chosen for this session, once known. */
export function apiHost(): string | null {
  return hosts ? (hosts[current] ?? null) : null
}

/** Test hook: forget discovery state. */
export function resetApiState(): void {
  hosts = null
  discovering = null
  found = null
  apiServerList.value = []
  current = 0
  benched.clear()
  apiLastRequest.value = null
}

function errText(e: unknown): string {
  if (e instanceof DOMException && e.name === 'TimeoutError') return 'timeout'
  return e instanceof Error ? e.message : String(e)
}

// ---------- requests ----------

interface ReqInit {
  method?: 'GET' | 'POST'
  body?: string
  headers?: Record<string, string>
  signal?: AbortSignal
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('aborted', 'AbortError')
}

/** Fetch JSON from the API with failover. `path` starts with /json/. */
async function rbJson(path: string, init: ReqInit = {}): Promise<unknown> {
  const list = await getHosts()
  if (init.signal?.aborted) throw abortError(init.signal)

  const now = Date.now()
  const order: string[] = []
  for (let i = 0; i < list.length; i++) {
    const h = list[(current + i) % list.length]!
    if ((benched.get(h) ?? 0) <= now) order.push(h)
  }
  if (order.length === 0) order.push(list[current % list.length]!)

  let lastErr: unknown = new Error('no API host')
  const label = path.replace(/([?&])_=\d+/, '').replace(/[?&]$/, '')
  for (const host of order.slice(0, MAX_ATTEMPTS)) {
    const t0 = performance.now()
    try {
      const res = await fetchWithTimeout(`https://${host}${path}`, {
        method: init.method,
        body: init.body,
        headers: init.headers,
        signal: init.signal,
        timeoutMs: REQUEST_TIMEOUT_MS,
      })
      if (res.status >= 400 && res.status < 500) {
        logRequest('api', `${init.method ?? 'GET'} ${host}${label}: HTTP ${res.status}`, performance.now() - t0, false)
        throw new HttpError(res.status)
      }
      if (res.status >= 500) throw new HttpError(res.status)
      const data: unknown = await res.json()
      logRequest(
        'api',
        `${init.method ?? 'GET'} ${host}${label}${Array.isArray(data) ? `: ${data.length} rows` : ''}`.slice(0, 200),
        performance.now() - t0,
        true,
      )
      current = list.indexOf(host)
      apiLastRequest.value = { host, ms: Math.round(performance.now() - t0) }
      return data
    } catch (e) {
      if (init.signal?.aborted) throw abortError(init.signal)
      if (e instanceof HttpError && e.status >= 400 && e.status < 500) throw e
      logRequest('api', `${init.method ?? 'GET'} ${host}${label}: ${errText(e)}`.slice(0, 200), performance.now() - t0, false)
      benched.set(host, Date.now() + BENCH_MS)
      lastErr = e
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(errText(lastErr))
}

function buildSearchQuery(p: RBSearchParams): string {
  const u = new URLSearchParams()
  u.set('hidebroken', 'true')
  if (p.name) u.set('name', p.name)
  if (p.tagList?.length) {
    u.set('tagList', p.tagList.join(','))
    if (p.tagExact) u.set('tagExact', 'true')
  }
  if (p.countrycode) u.set('countrycode', p.countrycode)
  if (p.country) {
    u.set('country', p.country)
    if (p.countryExact) u.set('countryExact', 'true')
  }
  if (p.language) {
    u.set('language', p.language)
    if (p.languageExact) u.set('languageExact', 'true')
  }
  if (p.codec) u.set('codec', p.codec)
  if (p.bitrateMin != null) u.set('bitrateMin', String(p.bitrateMin))
  if (p.bitrateMax != null) u.set('bitrateMax', String(p.bitrateMax))
  if (p.is_https) u.set('is_https', 'true')
  if (p.has_geo_info) u.set('has_geo_info', 'true')
  else if (p.noGeo) u.set('has_geo_info', 'false')
  if (p.state) {
    u.set('state', p.state)
    if (p.stateExact) u.set('stateExact', 'true')
  }
  if (p.geo_lat != null && p.geo_long != null) {
    u.set('geo_lat', p.geo_lat.toFixed(5))
    u.set('geo_long', p.geo_long.toFixed(5))
    if (p.geo_distance != null) u.set('geo_distance', String(Math.round(p.geo_distance)))
  }
  if (p.order) u.set('order', p.order)
  if (p.reverse) u.set('reverse', 'true')
  if (p.limit != null) u.set('limit', String(p.limit))
  if (p.offset) u.set('offset', String(p.offset))
  // The server caches every exact URL for 600 s, so `random` needs a nonce to differ between calls.
  if (p.order === 'random') u.set('_', String(Date.now()))
  return u.toString()
}

/** Search stations (hidebroken=true always). Normalised, deduped by uuid. */
export async function searchStations(p: RBSearchParams, signal?: AbortSignal): Promise<Station[]> {
  const data = await rbJson(`/json/stations/search?${buildSearchQuery(p)}`, { signal })
  return normalizeStations(data)
}

/**
 * Stations within `radiusM` metres of a point, most voted first. Only Stations with coordinates come back.
 * Always sends lat and long with the distance, because the API answers HTTP 500 otherwise.
 */
export async function stationsNear(
  lat: number,
  lon: number,
  radiusM: number,
  limit: number,
  signal?: AbortSignal,
): Promise<Station[]> {
  return searchStations(
    { has_geo_info: true, geo_lat: lat, geo_long: lon, geo_distance: radiusM, order: 'votes', reverse: true, limit },
    signal,
  )
}

/**
 * The Stations without coordinates whose `state` is exactly `state` in country `cc`, most voted first: the ones the map puts
 * at that city (src/discover/map/regions.ts). The near search cannot find them: it asks for coordinates.
 */
export async function stationsInRegion(cc: string, state: string, limit: number, signal?: AbortSignal): Promise<Station[]> {
  return searchStations({ countrycode: cc, state, stateExact: true, noGeo: true, order: 'votes', reverse: true, limit }, signal)
}

export async function topVoted(limit: number, signal?: AbortSignal): Promise<Station[]> {
  return searchStations({ order: 'votes', reverse: true, limit }, signal)
}

/** Look up Stations by uuid in batches. Unknown uuids are left out; order follows `uuids`. */
export async function stationsByUuid(uuids: string[], signal?: AbortSignal): Promise<Station[]> {
  const unique = [...new Set(uuids.filter(Boolean))]
  const chunks: string[][] = []
  for (let i = 0; i < unique.length; i += BYUUID_CHUNK) chunks.push(unique.slice(i, i + BYUUID_CHUNK))
  const found = new Map<string, Station>()
  for (const chunk of chunks) {
    const data = await rbJson('/json/stations/byuuid', {
      method: 'POST',
      // x-www-form-urlencoded is a CORS-safelisted type: no preflight.
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ uuids: chunk.join(',') }).toString(),
      signal,
    })
    for (const s of normalizeStations(data)) found.set(s.uuid, s)
  }
  const out: Station[] = []
  for (const u of unique) {
    const s = found.get(u)
    if (s) out.push(s)
  }
  return out
}

interface ClickLog {
  day: string
  uuids: string[]
}

function readClicks(today: string): ClickLog {
  const c = readJSON<Partial<ClickLog> | null>(CLICKS_KEY, null)
  if (!c || c.day !== today || !Array.isArray(c.uuids)) return { day: today, uuids: [] }
  return { day: today, uuids: c.uuids.filter((u): u is string => typeof u === 'string') }
}

/** Count a click once per Station per local day (fire-and-forget). Does nothing when "Count plays at Radio Browser" is off. */
export function countClick(uuid: string): void {
  if (!uuid || !settings.peek().countPlays) return
  const today = dayKey()
  const c = readClicks(today)
  if (c.uuids.includes(uuid)) return
  c.uuids.push(uuid)
  writeJSON(CLICKS_KEY, c)
  rbJson(`/json/url/${encodeURIComponent(uuid)}`).catch(() => {
    // Not counted: allow a retry on the next play.
    const again = readClicks(today)
    again.uuids = again.uuids.filter((u) => u !== uuid)
    writeJSON(CLICKS_KEY, again)
  })
}

/** Vote for a Station. Resolves true when accepted. */
export async function vote(uuid: string): Promise<boolean> {
  try {
    const data = (await rbJson(`/json/vote/${encodeURIComponent(uuid)}`)) as { ok?: unknown; message?: unknown } | null
    const ok = data?.ok === true
    if (!ok) log('api', `vote refused: ${typeof data?.message === 'string' ? data.message : 'no reason given'}`, 'warn')
    return ok
  } catch (e) {
    log('api', `vote failed: ${errText(e)}`, 'warn')
    return false
  }
}

// ---------- vocabulary for search autocomplete ----------

export interface TagCount {
  name: string
  count: number
}
export interface CountryCount {
  code: string
  name: string
  count: number
}

const countOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
const nameOf = (v: unknown, max = 60): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const rows = (data: unknown): Record<string, unknown>[] => (Array.isArray(data) ? data.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object') : [])

function namedCounts(data: unknown, lower: boolean): TagCount[] {
  const out: TagCount[] = []
  const seen = new Set<string>()
  for (const r of rows(data)) {
    const n = nameOf(r.name)
    const name = lower ? n.toLowerCase() : n
    const count = countOf(r.stationcount)
    if (!name || !count || seen.has(name)) continue
    seen.add(name)
    out.push({ name, count })
  }
  return out
}

const LIST_QS = 'order=stationcount&reverse=true&hidebroken=true'

/** The most used tags, most Stations first. `/json/tags`. */
export async function listTags(limit = 500, signal?: AbortSignal): Promise<TagCount[]> {
  return namedCounts(await rbJson(`/json/tags?${LIST_QS}&limit=${limit}`, { signal }), true)
}

/** Countries with their ISO 3166-1 code and Station count. `/json/countries`. */
export async function listCountries(signal?: AbortSignal): Promise<CountryCount[]> {
  const out: CountryCount[] = []
  for (const r of rows(await rbJson(`/json/countries?${LIST_QS}`, { signal }))) {
    const code = nameOf(r.iso_3166_1, 2).toUpperCase()
    const name = nameOf(r.name)
    const count = countOf(r.stationcount)
    if (/^[A-Z]{2}$/.test(code) && name && count) out.push({ code, name, count })
  }
  return out
}

/** Languages with their Station count. `/json/languages`. */
export async function listLanguages(signal?: AbortSignal): Promise<TagCount[]> {
  return namedCounts(await rbJson(`/json/languages?${LIST_QS}`, { signal }), true)
}

/** Codecs with their Station count. `/json/codecs`. */
export async function listCodecs(signal?: AbortSignal): Promise<TagCount[]> {
  return namedCounts(await rbJson(`/json/codecs?${LIST_QS}`, { signal }), true)
}

/** Ping the API server in use. Resolves the round trip in ms, or null when it did not answer. */
export async function pingApiServer(): Promise<number | null> {
  try {
    await rbJson('/json/stats')
    return apiLastRequest.value?.ms ?? null
  } catch {
    return null
  }
}
