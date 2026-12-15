// "I'm feeling lucky": pick a random music Station with a map location and a high bitrate. The pick is pure (a filter plus
// a random choice); only `fetchLuckyPool` touches the network, through the same Radio Browser client as every search.
import type { Station } from '../core/types'
import { searchStations, type RBSearchParams } from '../api'
import { emptyQuery, parseQuery, type GeoQuery } from './query'
import { planRequests } from './plan'

/** Bitrate asked for first, and the floor tried once when nothing survives. */
export const LUCKY_MIN_KBPS = 192
export const LUCKY_FALLBACK_KBPS = 128
/** Stations asked of the API per request: a random sample, then filtered on the client. */
export const LUCKY_LIMIT = 60
export const LUCKY_MIN_VOTES = 5
/** The last picks kept for the session, so a press never repeats one. */
export const LUCKY_RECENT = 10
/** Codecs that play in the browsers this app targets (HLS is left out). Upper case. */
export const LUCKY_CODECS: readonly string[] = ['MP3', 'AAC', 'AAC+', 'OGG', 'OPUS', 'OGG/OPUS']

/**
 * Words that mark a Station as not music: talk, news, sport, faith, traffic and service channels. A Station is dropped when its
 * name or any tag starts a word with one of these (`christian` also catches `christian rock`, `news` catches `newsradio`).
 */
export const LUCKY_NOT_MUSIC: readonly string[] = [
  'talk',
  'news',
  'sport',
  'sports',
  'religion',
  'religious',
  'christian',
  'islam',
  'quran',
  'bible',
  'sermon',
  'podcast',
  'politics',
  'comedy',
  'education',
  'weather',
  'traffic',
  'emergency',
  'police',
  'scanner',
  'audiobook',
]

const NOT_MUSIC = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${LUCKY_NOT_MUSIC.join('|')})`, 'iu')

/** True when neither the name nor a tag looks like talk, news, sport, religion or a service channel. */
export function isMusic(st: Pick<Station, 'name' | 'tags'>): boolean {
  if (NOT_MUSIC.test(st.name)) return false
  return !st.tags.some((t) => NOT_MUSIC.test(t))
}

/** Does the Station qualify, ignoring the Stations to avoid? Geo, health, bitrate, codec, votes, music. */
export function isLuckyCandidate(st: Station, minKbps: number): boolean {
  if (!st.geo || !Number.isFinite(st.geo.lat) || !Number.isFinite(st.geo.lon)) return false
  if (st.lastcheckok !== true) return false
  if ((st.bitrate ?? 0) < minKbps) return false
  if (st.hls) return false
  if (!LUCKY_CODECS.includes((st.codec ?? '').trim().toUpperCase())) return false
  if ((st.votes ?? 0) < LUCKY_MIN_VOTES) return false
  return isMusic(st)
}

/** The Stations a press may pick from: candidates only, minus the ones to avoid (playing now, picked lately). Deduped by uuid. */
export function luckyPool(stations: readonly Station[], minKbps: number, avoid: ReadonlySet<string> = new Set()): Station[] {
  const seen = new Set<string>()
  const out: Station[] = []
  for (const s of stations) {
    if (avoid.has(s.uuid) || seen.has(s.uuid) || !isLuckyCandidate(s, minKbps)) continue
    seen.add(s.uuid)
    out.push(s)
  }
  return out
}

/** One at random (`rand` returns [0, 1)), or null for an empty pool. */
export function pickLucky(pool: readonly Station[], rand: () => number = Math.random): Station | null {
  if (pool.length === 0) return null
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))] ?? null
}

const choose = <T>(list: readonly T[], rand: () => number): T | undefined => list[Math.min(list.length - 1, Math.floor(rand() * list.length))]

/**
 * The API request for a press. Always: random order, working Stations, with coordinates, `minKbps` or more. From the query
 * (the search on screen, plus what `:lucky` was given): tags, a country or country code, a language, a bitrate floor above
 * ours and https only. Free words with no `#tag` are taken as a genre tag (`:lucky jazz`), matching tags that contain them.
 * A list (`cc:DE,AT`, `#jazz #blues`) gives one value at random. Tokens that do not narrow a random pick (`near:`, sort, limit) are ignored.
 */
export function luckyParams(query: string, minKbps = LUCKY_MIN_KBPS, rand: () => number = Math.random): RBSearchParams {
  const pq: GeoQuery = parseQuery(query)
  const q = emptyQuery()
  const wordsAreTag = pq.tags.length === 0 && pq.name.trim() !== ''
  // Several genres mean any of them: one is drawn, like one country of a list.
  const genre = choose(pq.tags, rand)
  q.tags = wordsAreTag ? [pq.name.trim().toLowerCase()] : genre ? [genre] : []
  q.name = wordsAreTag ? '' : pq.name
  q.country = pq.country
  const cc = choose(pq.countrycodes, rand)
  q.countrycodes = cc ? [cc] : []
  const lang = choose(pq.languages, rand)
  q.languages = lang ? [lang] : []
  q.httpsOnly = pq.httpsOnly
  q.geoOnly = true
  q.bitrateMin = Math.max(minKbps, pq.bitrateMin ?? 0)
  if (pq.bitrateMax != null) q.bitrateMax = pq.bitrateMax
  q.sort = [{ key: 'random', dir: 'asc' }]
  q.limit = LUCKY_LIMIT
  const plan = planRequests(q)
  const req = plan.kind === 'search' ? plan.requests[0]! : { order: 'random' as const, has_geo_info: true, bitrateMin: q.bitrateMin, limit: LUCKY_LIMIT }
  if (wordsAreTag) req.tagExact = false
  return req
}

export interface LuckyPool {
  pool: Station[]
  /** The bitrate floor that gave the pool: 192, or 128 after the retry. */
  minKbps: number
}

/** Countries with fewer Stations than this are skipped by the country draw (too few qualify at 192 kbps). */
export const LUCKY_MIN_COUNTRY_STATIONS = 20

/**
 * The country a press starts in, drawn with weight √(Stations in it): big countries still come up more often, but the few
 * countries that hold most of the directory (most of them in Europe and North America) no longer fill almost every pick.
 * Null when the list is empty.
 */
export function pickLuckyCountry(countries: readonly { value: string; count?: number }[], rand: () => number = Math.random): string | null {
  let total = 0
  for (const c of countries) if ((c.count ?? 0) >= LUCKY_MIN_COUNTRY_STATIONS) total += Math.sqrt(c.count!)
  if (total <= 0) return null
  let r = rand() * total
  for (const c of countries) {
    if ((c.count ?? 0) < LUCKY_MIN_COUNTRY_STATIONS) continue
    r -= Math.sqrt(c.count!)
    if (r < 0) return c.value.toUpperCase()
  }
  return null
}

async function ladder(
  query: string,
  avoid: ReadonlySet<string>,
  signal: AbortSignal | undefined,
  search: (p: RBSearchParams, signal?: AbortSignal) => Promise<Station[]>,
  rand: (() => number) | undefined,
): Promise<LuckyPool> {
  const floor = Math.max(0, parseQuery(query).bitrateMin ?? 0)
  let minKbps = Math.max(LUCKY_MIN_KBPS, floor)
  let pool = luckyPool(await search(luckyParams(query, minKbps, rand), signal), minKbps, avoid)
  const retry = Math.max(LUCKY_FALLBACK_KBPS, floor)
  if (pool.length === 0 && retry < minKbps) {
    minKbps = retry
    pool = luckyPool(await search(luckyParams(query, minKbps, rand), signal), minKbps, avoid)
  }
  return { pool, minKbps }
}

/**
 * Ask for random Stations and keep the ones that qualify. Nothing left at 192 kbps: ask once more at 128. An empty `pool`
 * means no lucky Station. The request throws when the directory is unreachable.
 * With `countries` (the directory's list with counts) and no country in the query, the press first draws a country
 * (pickLuckyCountry) and looks there; an empty country falls back to the whole directory.
 */
export async function fetchLuckyPool(
  query: string,
  avoid: ReadonlySet<string> = new Set(),
  signal?: AbortSignal,
  opts: {
    search?: (p: RBSearchParams, signal?: AbortSignal) => Promise<Station[]>
    rand?: () => number
    countries?: readonly { value: string; count?: number }[]
  } = {},
): Promise<LuckyPool> {
  const search = opts.search ?? searchStations
  const pq = parseQuery(query)
  const cc = !pq.country && pq.countrycodes.length === 0 && opts.countries?.length ? pickLuckyCountry(opts.countries, opts.rand) : null
  if (cc) {
    const there = await ladder(`${query} cc:${cc}`.trim(), avoid, signal, search, opts.rand)
    if (there.pool.length > 0) return there
  }
  return ladder(query, avoid, signal, search, opts.rand)
}
