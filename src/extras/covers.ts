// Album cover lookup: iTunes Search, then MusicBrainz + Cover Art Archive. Spec §10, research/05.
// Pure helpers (clean-up, scoring, ranking, cache policy) are exported for tests; the network parts are thin.
import { effect } from '@preact/signals'
import { cover, nowPlaying, settings } from '../core/store'
import type { Station } from '../core/types'
import { log, logRequest } from '../core/log'
import { readJSON, writeJSON } from '../core/persist'
import { fetchWithTimeout, parseArtistTitle } from '../core/util'
import { safeHttpsUrl } from '../core/sanitize'

/**
 * Apple's artwork terms are still undecided. With false, the chain skips iTunes and goes straight to
 * MusicBrainz + Cover Art Archive; nothing in the UI then says "via Apple Music".
 */
export const USE_ITUNES = true

/** Fall back to Wikipedia (keyless, CORS-open) after iTunes and MusicBrainz. */
export const USE_WIKI = true

export type CoverHit = { url: string; source: 'itunes' | 'caa' | 'wiki'; link?: string }

export const CACHE_KEY = 'mr:v1:covers'
export const CACHE_MAX = 500
export const HIT_TTL_MS = 30 * 24 * 3600 * 1000
export const MISS_TTL_MS = 24 * 3600 * 1000
const DEBOUNCE_MS = 1500
const MB_GAP_MS = 1100
const MB_DEADLINE_MS = 10_000
const ITUNES_BUDGET = 2

// ---------------------------------------------------------------------------
// Title clean-up
// ---------------------------------------------------------------------------

export interface CleanQuery {
  artist: string
  /** Artist used for verification: the part before `&`, `,`, ` x `, ` vs `. */
  primary: string
  title: string
  /** Alternate titles taken from bracket text, e.g. the romanisation in `뚜두뚜두 (DDU-DU DDU-DU)`. */
  alts: string[]
  /** Lower-cased raw artist and track, to see which words the Listener's title already has (remix, live...). */
  raw: string
}

const BRACKETS = /\(([^()]*)\)|\[([^\[\]]*)\]|\{([^{}]*)\}/g
const NOISE_WORD =
  /\b(radio|edit|remaster(?:ed)?|version|mix|official|audio|video|lyrics?|live|explicit|clean|mono|stereo|feat|ft|featuring|with|hd|hq|bonus|single|album|extended|original|remix|deluxe|edition|instrumental|acoustic|demo|session|club|dub|vip|\d{4})\b/i
const EDITION_TAIL = /\b(remaster(?:ed)?|version|edit|mix|live|mono|stereo|single|deluxe|bonus|(?:19|20)\d\d)\b/i
const FEAT = /\s+(?:feat\.?|ft\.?|featuring|with)\s+.*$/i
const SKIP =
  /\b(news|advert|advertisement|commercial|jingle|ident|traffic|weather|promo|station id)\b|https?:\/\/|www\.|\+?\d[\d\s().-]{8,}\d/i

function collapse(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim()
}

export function cleanArtist(raw: string): string {
  return collapse(collapse(raw).replace(BRACKETS, ' ').replace(FEAT, ''))
}

export function primaryArtist(clean: string): string {
  return clean.split(/\s+&\s+|,\s*|\s+x\s+|\s+vs\.?\s+|\s+and\s+/i)[0]?.trim() || clean
}

/** Clean a track title; also returns bracket texts that are not noise as alternate titles. */
export function cleanTitle(raw: string): { title: string; alts: string[] } {
  let s = collapse(raw)
  const alts: string[] = []
  s = s.replace(BRACKETS, (_m, a?: string, b?: string, c?: string) => {
    const inner = collapse(a ?? b ?? c ?? '')
    if (inner && !NOISE_WORD.test(inner)) alts.push(inner)
    return ' '
  })
  // trailing " - 2001 Remaster" style edition parts
  const parts = s.split(/\s+[-–—]\s+/)
  if (parts.length > 1) {
    const kept = [parts[0]]
    for (const p of parts.slice(1)) if (!EDITION_TAIL.test(p)) kept.push(p)
    s = kept.join(' - ')
  }
  s = collapse(s.replace(FEAT, ''))
  return { title: s, alts }
}

/** Null when the pair cannot be looked up (empty, ident, news, advert). */
export function cleanQuery(artistRaw: string, trackRaw: string): CleanQuery | null {
  if (!artistRaw.trim() || !trackRaw.trim()) return null
  if (SKIP.test(artistRaw) || SKIP.test(trackRaw)) return null
  const artist = cleanArtist(artistRaw)
  const { title, alts } = cleanTitle(trackRaw)
  if (!artist || !title) return null
  return { artist, primary: primaryArtist(artist), title, alts, raw: `${artistRaw} ${trackRaw}`.toLowerCase() }
}

// ---------------------------------------------------------------------------
// Normalisation, verification, scoring
// ---------------------------------------------------------------------------

/** NFKD, no accents, casefolded, only letters and digits, single spaces. */
export function norm(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function tokens(s: string): string[] {
  const n = norm(s)
  return n ? n.split(' ') : []
}

export function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0
  const sa = new Set(a)
  const sb = new Set(b)
  let inter = 0
  for (const t of sa) if (sb.has(t)) inter++
  return inter / (sa.size + sb.size - inter)
}

type Script = 'latin' | 'cyrillic' | 'hangul' | 'cjk' | 'other' | 'none'

/** Dominant script. Han, Hiragana and Katakana count as one script (cjk). */
export function scriptOf(s: string): Script {
  const counts: Record<string, number> = {}
  for (const ch of s) {
    let k: Script | null = null
    if (/\p{Script=Latin}/u.test(ch)) k = 'latin'
    else if (/\p{Script=Cyrillic}/u.test(ch)) k = 'cyrillic'
    else if (/\p{Script=Hangul}/u.test(ch)) k = 'hangul'
    else if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ch)) k = 'cjk'
    else if (/\p{L}/u.test(ch)) k = 'other'
    if (k) counts[k] = (counts[k] ?? 0) + 1
  }
  let best: Script = 'none'
  let n = 0
  for (const [k, v] of Object.entries(counts)) if (v > n) ((best = k as Script), (n = v))
  return best
}

const BAD_TITLE_WORDS = ['remix', 'live', 'instrumental', 'karaoke', 'cover', 'acoustic', 'lullaby', 'tribute', 'piano']
const COMPILATION = /\b(hits|best of|vol\.?|volume|karaoke|tribute|renditions?|collection|compilation|greatest)\b/i

export interface Candidate {
  artist: string
  title: string
  album?: string
}

/**
 * Verify a candidate against the query and score it. Null means rejected.
 * Rules: title equal after normalisation or token Jaccard >= 0.75 (the title or any alternate);
 * at least half the primary-artist tokens in the candidate artist, unless the artist scripts differ
 * (then accept on title alone, only within the top 3). Remix/live/karaoke/etc. and compilation
 * albums subtract points unless the query itself carries those words.
 */
export function scoreCandidate(q: CleanQuery, c: Candidate, rank = 0): number | null {
  const candTitle = cleanTitle(c.title).title || c.title
  const candTokens = tokens(candTitle)
  let titleScore = 0
  for (const t of [q.title, ...q.alts]) {
    const qt = tokens(t)
    if (!qt.length) continue
    const s = norm(t) === norm(candTitle) ? 100 : jaccard(qt, candTokens) >= 0.75 ? 100 * jaccard(qt, candTokens) : 0
    if (s > titleScore) titleScore = s
  }
  if (titleScore === 0) return null

  const qa = tokens(q.primary)
  const ca = new Set(tokens(c.artist))
  const sa = scriptOf(q.artist)
  const sc = scriptOf(c.artist)
  const crossScript = sa !== 'none' && sc !== 'none' && sa !== sc
  if (crossScript) {
    if (rank >= 3) return null
  } else {
    if (!qa.length) return null
    let hit = 0
    for (const t of qa) if (ca.has(t)) hit++
    if (hit / qa.length < 0.5) return null
  }

  let score = titleScore
  const candWords = new Set(tokens(c.title))
  for (const w of BAD_TITLE_WORDS) if (candWords.has(w) && !q.raw.includes(w)) score -= 40
  if (c.album && COMPILATION.test(c.album) && !COMPILATION.test(q.raw)) score -= 25
  return score - rank
}

export function pickBest<T extends Candidate>(q: CleanQuery, items: T[]): T | null {
  let best: T | null = null
  let bestScore = -Infinity
  items.forEach((it, i) => {
    const s = scoreCandidate(q, it, i)
    if (s !== null && s > bestScore) {
      bestScore = s
      best = it
    }
  })
  return best
}

// ---------------------------------------------------------------------------
// iTunes
// ---------------------------------------------------------------------------

export interface ItunesResult {
  artistName?: string
  trackName?: string
  collectionName?: string
  artworkUrl100?: string
  trackViewUrl?: string
  collectionViewUrl?: string
}

/** Pick the best verified iTunes result as a cover hit. */
export function pickItunes(q: CleanQuery, results: ItunesResult[]): CoverHit | null {
  const items = results
    .filter((r) => r.artworkUrl100 && r.artistName && r.trackName)
    .map((r) => ({ ...r, artist: r.artistName!, title: r.trackName!, album: r.collectionName }))
  const best = pickBest(q, items)
  if (!best) return null
  return {
    url: best.artworkUrl100!.replace(/\d+x\d+bb/, '300x300bb').replace(/^http:/, 'https:'),
    source: 'itunes',
    link: safeHttpsUrl(best.trackViewUrl) ?? safeHttpsUrl(best.collectionViewUrl),
  }
}

// ---------------------------------------------------------------------------
// MusicBrainz
// ---------------------------------------------------------------------------

export interface MbRecording {
  title?: string
  'artist-credit'?: { name?: string; artist?: { name?: string } }[]
  releases?: {
    status?: string
    date?: string
    title?: string
    'release-group'?: { id: string; title?: string; 'primary-type'?: string; 'secondary-types'?: string[] }
  }[]
}

function mbArtist(r: MbRecording): string {
  return (r['artist-credit'] ?? []).map((a) => a.name ?? a.artist?.name ?? '').join(' ')
}

/**
 * Release-group ids to try, best first: Official, primary type Album/Single/EP, no secondary types,
 * no compilation-like title, earliest date. Only recordings that pass verification are used.
 */
export function rankReleaseGroups(q: CleanQuery, recordings: MbRecording[], max = 3): string[] {
  const verified = recordings
    .map((r, i) => ({ r, s: scoreCandidate(q, { artist: mbArtist(r), title: r.title ?? '' }, i) }))
    .filter((x): x is { r: MbRecording; s: number } => x.s !== null)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3)
  const seen = new Map<string, number[]>()
  for (const { r } of verified) {
    for (const rel of r.releases ?? []) {
      const rg = rel['release-group']
      if (!rg?.id || seen.has(rg.id)) continue
      const title = `${rg.title ?? ''} ${rel.title ?? ''}`
      seen.set(rg.id, [
        rel.status === 'Official' ? 0 : 1,
        ['Album', 'Single', 'EP'].includes(rg['primary-type'] ?? '') ? 0 : 1,
        (rg['secondary-types'] ?? []).length ? 1 : 0,
        COMPILATION.test(title) ? 1 : 0,
        rel.date ? Number(rel.date.slice(0, 4)) || 9999 : 9999,
      ])
    }
  }
  return [...seen.entries()]
    .sort((a, b) => {
      for (let i = 0; i < 5; i++) if (a[1][i] !== b[1][i]) return a[1][i] - b[1][i]
      return 0
    })
    .slice(0, max)
    .map(([id]) => id)
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(t)
      reject(signal?.reason ?? new DOMException('aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

let mbTail: Promise<unknown> = Promise.resolve()
let mbNext = 0

/** One global MusicBrainz queue, at least MB_GAP_MS between request starts. */
function mbSchedule<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const run = mbTail.then(async () => {
    const wait = mbNext - Date.now()
    if (wait > 0) await sleep(wait, signal)
    if (signal?.aborted) throw signal.reason ?? new DOMException('aborted', 'AbortError')
    mbNext = Date.now() + MB_GAP_MS
    return task()
  })
  mbTail = run.catch(() => undefined)
  return run
}

type MbResult = { ok: true; json: unknown } | { ok: false; transient: boolean }

/** GET with the queue; on 503 wait `Retry-After` x attempt (for the whole queue), up to 3 tries / ~10 s. */
async function mbGet(url: string, signal?: AbortSignal): Promise<MbResult> {
  const started = Date.now()
  for (let attempt = 1; attempt <= 3; attempt++) {
    const t0 = performance.now()
    let res: Response
    try {
      res = await mbSchedule(() => fetchWithTimeout(url, { signal, timeoutMs: 8000 }), signal)
    } catch (e) {
      if (signal?.aborted) throw e
      logRequest('covers', `musicbrainz error ${String(e)}`, performance.now() - t0, false)
      return { ok: false, transient: true }
    }
    logRequest('covers', `musicbrainz ${res.status}`, performance.now() - t0, res.ok)
    if (res.status === 503) {
      const ra = Math.max(1, Number(res.headers.get('retry-after')) || 1)
      const wait = ra * 1000 * attempt
      if (attempt === 3 || Date.now() - started + wait > MB_DEADLINE_MS) return { ok: false, transient: true }
      mbNext = Math.max(mbNext, Date.now() + wait)
      continue
    }
    if (!res.ok) return { ok: false, transient: res.status >= 500 || res.status === 429 }
    try {
      return { ok: true, json: await res.json() }
    } catch {
      return { ok: false, transient: true }
    }
  }
  return { ok: false, transient: true }
}

/** Resolves true when the image loads with CORS (so the canvas stays clean). Skips the probe without DOM images. */
function probeImage(url: string, signal?: AbortSignal, timeoutMs = 15000): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(true)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'
    const done = (ok: boolean) => {
      clearTimeout(t)
      signal?.removeEventListener('abort', onAbort)
      img.onload = img.onerror = null
      resolve(ok)
    }
    const onAbort = () => done(false)
    const t = setTimeout(() => done(false), timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })
    img.onload = () => done(true)
    img.onerror = () => done(false)
    img.src = url
  })
}

function lucene(s: string): string {
  return s.replace(/[\\"]/g, ' ')
}

// ---------------------------------------------------------------------------
// Wikipedia (Action API search + REST page summary; both send CORS, as does upload.wikimedia.org)
// ---------------------------------------------------------------------------

export interface WikiPage {
  title: string
  description?: string
  fullurl?: string
  /** Search rank, 1 = best. */
  index?: number
}

const WIKI_KIND = /\b(single|song|album|ep|mixtape|soundtrack)\b/i

/**
 * Pick the article for the song or its release: the title (without a "(song)" style suffix) matches the
 * query title, and the short description is a music release by the artist ("1997 single by Radiohead").
 */
export function pickWiki(q: CleanQuery, pages: WikiPage[]): WikiPage | null {
  const qa = tokens(q.primary)
  if (!qa.length) return null
  const sorted = [...pages].sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
  for (const pg of sorted) {
    if (!pg.description || !WIKI_KIND.test(pg.description)) continue
    const desc = new Set(tokens(pg.description))
    let hit = 0
    for (const t of qa) if (desc.has(t)) hit++
    if (hit / qa.length < 0.5) continue
    const title = pg.title.replace(/\s*\([^)]*\)\s*$/, '')
    const tt = tokens(title)
    const ok = [q.title, ...q.alts].some((t) => norm(t) === norm(title) || jaccard(tokens(t), tt) >= 0.75)
    if (ok) return pg
  }
  return null
}

/** The image and article link from a REST page summary, or null when the page has no image. */
export function wikiHitFromSummary(sum: unknown): CoverHit | null {
  const s = sum as {
    thumbnail?: { source?: string }
    originalimage?: { source?: string }
    content_urls?: { desktop?: { page?: string } }
  }
  const src = s?.thumbnail?.source ?? s?.originalimage?.source
  if (!src || !/^https:\/\/upload\.wikimedia\.org\//.test(src)) return null
  return { url: src.replace(/\?.*$/, ''), source: 'wiki', link: safeHttpsUrl(s.content_urls?.desktop?.page) }
}

async function wikiJson(url: string, label: string, signal?: AbortSignal): Promise<{ json: unknown } | { transient: boolean }> {
  const t0 = performance.now()
  try {
    const res = await fetchWithTimeout(url, { signal, timeoutMs: 6000 })
    logRequest('covers', `wikipedia ${label} ${res.status}`, performance.now() - t0, res.ok)
    if (!res.ok) return { transient: res.status >= 500 || res.status === 429 }
    return { json: await res.json() }
  } catch (e) {
    if (signal?.aborted) throw e
    logRequest('covers', `wikipedia ${label} error ${String(e)}`, performance.now() - t0, false)
    return { transient: true }
  }
}

async function viaWikipedia(q: CleanQuery, signal?: AbortSignal): Promise<{ hit: CoverHit | null; transient: boolean }> {
  const search =
    'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=4' +
    `&gsrsearch=${encodeURIComponent(`${q.artist} ${q.title} song`)}&prop=description|info&inprop=url`
  const r = await wikiJson(search, 'search', signal)
  if (!('json' in r)) return { hit: null, transient: r.transient }
  const pages = Object.values(((r.json as { query?: { pages?: Record<string, WikiPage> } }).query?.pages ?? {}) as Record<string, WikiPage>)
  const pg = pickWiki(q, pages)
  if (!pg) return { hit: null, transient: false }
  const sum = await wikiJson(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pg.title.replace(/ /g, '_'))}`,
    'summary',
    signal,
  )
  if (!('json' in sum)) return { hit: null, transient: sum.transient }
  const hit = wikiHitFromSummary(sum.json)
  if (hit && !hit.link && pg.fullurl) hit.link = safeHttpsUrl(pg.fullurl)
  return { hit, transient: false }
}

// ---------------------------------------------------------------------------
// Cache: normalised artist|track, hits 30 d, misses 1 d, never 503s, max 500 entries (LRU)
// ---------------------------------------------------------------------------

export interface CacheEntry {
  /** Fetched at, ms. */
  t: number
  /** Last access, ms (LRU). */
  a: number
  /** Absent for a confirmed miss. */
  url?: string
  src?: 'itunes' | 'caa' | 'wiki'
  link?: string
}

export function cacheKey(artist: string, title: string): string {
  return `${norm(artist)}|${norm(title)}`
}

export function entryFresh(e: CacheEntry, now: number): boolean {
  return now - e.t < (e.url ? HIT_TTL_MS : MISS_TTL_MS)
}

/** Drop the least recently used entries beyond `max`. Mutates and returns `cache`. */
export function evictLru(cache: Record<string, CacheEntry>, max = CACHE_MAX): Record<string, CacheEntry> {
  const keys = Object.keys(cache)
  if (keys.length <= max) return cache
  keys.sort((x, y) => cache[x].a - cache[y].a)
  for (const k of keys.slice(0, keys.length - max)) delete cache[k]
  return cache
}

let memCache: Record<string, CacheEntry> | null = null

function loadCache(): Record<string, CacheEntry> {
  if (!memCache) {
    const raw = readJSON<unknown>(CACHE_KEY, {})
    memCache = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, CacheEntry>) : {}
  }
  return memCache
}

function cacheGet(key: string): { hit: CoverHit | null } | null {
  const c = loadCache()
  const e = c[key]
  if (!e) return null
  const now = Date.now()
  if (!entryFresh(e, now)) {
    delete c[key]
    return null
  }
  if (e.url && e.src === 'itunes' && !USE_ITUNES) return null
  e.a = now
  return { hit: e.url ? { url: e.url, source: e.src ?? 'caa', link: safeHttpsUrl(e.link) } : null }
}

function cachePut(key: string, hit: CoverHit | null): void {
  const c = loadCache()
  const now = Date.now()
  c[key] = hit ? { t: now, a: now, url: hit.url, src: hit.source, link: hit.link } : { t: now, a: now }
  evictLru(c)
  writeJSON(CACHE_KEY, c)
}

// ---------------------------------------------------------------------------
// Lookup
// ---------------------------------------------------------------------------

const inflight = new Map<string, Promise<{ hit: CoverHit | null; transient: boolean }>>()

async function viaItunes(q: CleanQuery, country: string, signal?: AbortSignal): Promise<{ hit: CoverHit | null; transient: boolean }> {
  let budget = ITUNES_BUDGET
  let transient = false
  const attempt = async (title: string, cc: string): Promise<CoverHit | null | 'retry-us'> => {
    budget--
    const url =
      `https://itunes.apple.com/search?term=${encodeURIComponent(`${q.artist} ${title}`)}` +
      `&media=music&entity=song&limit=10&country=${encodeURIComponent(cc)}`
    const t0 = performance.now()
    try {
      const res = await fetchWithTimeout(url, { signal, timeoutMs: 6000 })
      logRequest('covers', `itunes ${res.status} ${cc}`, performance.now() - t0, res.ok)
      if (res.status === 400 && cc !== 'US') return 'retry-us'
      if (!res.ok) {
        transient = true
        return null
      }
      const json = (await res.json()) as { results?: ItunesResult[] }
      return pickItunes(q, json.results ?? [])
    } catch (e) {
      if (signal?.aborted) throw e
      logRequest('covers', `itunes error ${String(e)}`, performance.now() - t0, false)
      transient = true
      return null
    }
  }
  const cc = /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : 'US'
  const titles = [q.title, ...q.alts.slice(0, 1)]
  for (const title of titles) {
    if (budget <= 0) break
    let r = await attempt(title, cc)
    if (r === 'retry-us' && budget > 0) r = await attempt(title, 'US')
    if (r && r !== 'retry-us') return { hit: r, transient: false }
  }
  return { hit: null, transient }
}

async function viaMusicBrainz(q: CleanQuery, signal?: AbortSignal): Promise<{ hit: CoverHit | null; transient: boolean }> {
  const query = `recording:"${lucene(q.title)}" AND artist:"${lucene(q.artist)}"`
  const res = await mbGet(`https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(query)}&fmt=json&limit=10`, signal)
  if (!res.ok) return { hit: null, transient: res.transient }
  const recs = ((res.json as { recordings?: MbRecording[] }).recordings ?? []) as MbRecording[]
  const groups = rankReleaseGroups(q, recs)
  for (const id of groups) {
    const url = `https://coverartarchive.org/release-group/${id}/front-250`
    if (await probeImage(url, signal)) return { hit: { url, source: 'caa' }, transient: false }
    if (signal?.aborted) throw signal.reason ?? new DOMException('aborted', 'AbortError')
  }
  return { hit: null, transient: false }
}

async function lookupDetailed(
  artist: string,
  track: string,
  country: string | undefined,
  signal?: AbortSignal,
): Promise<{ hit: CoverHit | null; transient: boolean; cached: boolean }> {
  const q = cleanQuery(artist, track)
  if (!q) return { hit: null, transient: false, cached: false }
  const key = cacheKey(q.artist, q.title)
  const cached = cacheGet(key)
  if (cached) return { ...cached, transient: false, cached: true }

  let p = inflight.get(key)
  if (!p) {
    p = (async () => {
      let transient = false
      if (USE_ITUNES) {
        const r = await viaItunes(q, country ?? 'US', signal)
        if (r.hit) return r
        transient ||= r.transient
      }
      const r = await viaMusicBrainz(q, signal)
      transient ||= r.transient
      if (r.hit) return { hit: r.hit, transient }
      if (USE_WIKI) {
        const w = await viaWikipedia(q, signal)
        return { hit: w.hit, transient: transient || w.transient }
      }
      return { hit: null, transient }
    })().finally(() => inflight.delete(key))
    inflight.set(key, p)
  }
  const r = await p
  if (!r.transient && !signal?.aborted) cachePut(key, r.hit)
  return { ...r, cached: false }
}

/**
 * Find a cover for `artist - track`. Null when nothing verified was found (or on failure).
 * Optional `signal` aborts the lookup (the result is then null and nothing is cached).
 */
export async function lookupCover(
  artist: string,
  track: string,
  country?: string,
  signal?: AbortSignal,
): Promise<CoverHit | null> {
  try {
    const r = await lookupDetailed(artist, track, country, signal)
    return r.hit
  } catch (e) {
    if (signal?.aborted) return null
    log('covers', `lookup failed: ${String(e)}`, 'warn')
    return null
  }
}

// ---------------------------------------------------------------------------
// Boot hook
// ---------------------------------------------------------------------------

export function faviconFor(st: Station | null): string | null {
  const f = st?.favicon?.trim()
  if (!f) return null
  return f.replace(/^http:/i, 'https:')
}

function setFavicon(st: Station | null): void {
  const f = faviconFor(st)
  cover.value = f ? { url: f, source: 'favicon' } : null
}

/** Boot hook: watch nowPlaying artist/track and keep the `cover` signal current. */
export function initCovers(): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let ctrl: AbortController | undefined
  let lastKey = ''
  let lastUuid: string | undefined

  effect(() => {
    const np = nowPlaying.value
    const on = settings.value.covers
    const st = np.station
    let artist = np.artist
    let track = np.track
    if ((!artist || !track) && np.title) {
      const p = parseArtistTitle(np.title)
      if (p) ({ artist, track } = p)
    }
    // A picture the stream host sent with the track (its now-playing API). Same switch as the lookups: with covers off
    // nothing is fetched, and CoverArt draws it by `coverStyle` (pixelated by default, seeded art if it cannot be read).
    const thumb = on ? safeHttpsUrl(np.thumb) : undefined
    const key = `${st?.uuid ?? ''}|${on}|${artist ?? ''}|${track ?? ''}|${thumb ?? ''}`
    if (key === lastKey) return
    lastKey = key
    clearTimeout(timer)
    ctrl?.abort()
    ctrl = undefined

    if (st?.uuid !== lastUuid) {
      lastUuid = st?.uuid
      cover.value = null
    }
    if (!st) return
    // Show the Station favicon at once; a song cover replaces it when found.
    setFavicon(st)
    if (thumb && np.title) {
      cover.value = { url: thumb, source: 'provider' }
      log('covers', `provider picture for ${np.title}`, 'debug')
      return
    }
    if (!on || !artist || !track) return
    // An artist with the Station's name is still an artist: "Slipknot - XIX" on the Station "Slipknot" had no cover (user,
    // 2026-12-20). The lookup checks the artist and the title of every match, so a "Kiss FM - Live" slogan finds nothing.
    // A web address is the Station talking ("Tracklist: https://…"), never a song.
    if (/\bhttps?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]{2,}/i.test(`${artist} ${track}`)) return
    const q = cleanQuery(artist, track)
    if (!q) return

    const cached = cacheGet(cacheKey(q.artist, q.title))
    if (cached) {
      if (cached.hit) {
        cover.value = cached.hit
        log('covers', `cache hit ${artist} - ${track}`, 'debug')
      }
      return
    }

    const mine = new AbortController()
    ctrl = mine
    const country = st.countrycode
    timer = setTimeout(async () => {
      const t0 = performance.now()
      const hit = await lookupCover(artist!, track!, country, mine.signal)
      if (mine.signal.aborted) return
      const ms = Math.round(performance.now() - t0)
      if (hit) {
        cover.value = hit
        log('covers', `${hit.source} cover for ${artist} - ${track}`, 'info', ms)
      } else {
        log('covers', `no cover for ${artist} - ${track}, using favicon`, 'debug', ms)
      }
    }, DEBOUNCE_MS)
  })
}
