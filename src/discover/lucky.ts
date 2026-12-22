// "I'm feeling lucky" in Discover: pick a random music Station with a map location and a high bitrate (with a search on screen,
// one of its results), play it and select it.
// The map never moves (user, 2026-12-20: a pick zoomed into Chile, and the next press was stuck there): at world view a pick
// comes from anywhere, zoomed in from the area in view. The Listener stays on Discover. Entry points: the `[ ⚄ lucky ]` button
// in the query bar, the `L` key, and `:lucky [query]`.
import { batch, signal } from '@preact/signals'
import { playStation, unlockAudio } from '../audio'
import { flagEmoji } from '../core/flags'
import { log } from '../core/log'
import { activeTab, lastQuery, nowPlaying, results, setCursor, setStatus } from '../core/store'
import type { Station } from '../core/types'
import { fetchLuckyPool, LUCKY_MIN_KBPS, LUCKY_RECENT, pickLucky } from '../search/lucky'
import { compileFilter } from '../search/filter'
import { parseQuery } from '../search/query'
import { haversineKm } from '../search/geo'
import { ensureVocab, vocab } from '../search/vocab'
import { kbps } from '../ui/format'
import { mobile } from '../ui/mobile'
import type { Place } from './geobin'
import { discoverList, discoverRegion, discoverView, inViewList, leaveSearching, listIsInView, mobilePane, placeList, searchActive, selectedUuid, setDiscoverView, setRegion } from './map/state'

/** Plays tried from one batch of random Stations after the first one fails (an error, or no audio). */
export const LUCKY_RETRIES = 3
/** Batches a press asks for before it gives up: an empty batch, an unreachable directory or a batch that never played asks again. */
export const LUCKY_ROUNDS = 3
/** Plays a press tries in all, over every batch. */
export const LUCKY_MAX_TRIES = 8
/** A play that has neither started nor failed after this long counts as failed (the ladder itself gives up at about 7 s). */
export const LUCKY_PLAY_TIMEOUT_MS = 10_000
/** A populated place this close to the Station names its city. */
const CITY_KM = 60

export const NO_LUCKY = 'no lucky Station found · try again'

/** Uuids of the last picks, newest last. Kept for the session only. */
const recent: string[] = []
export const luckyRecent = (): readonly string[] => recent

export function resetLucky(): void {
  recent.length = 0
  seq++
  luckyBusy.value = false
}

/** A press is running (fetching or trying to play). */
export const luckyBusy = signal(false)
let seq = 0

function remember(uuid: string): void {
  const i = recent.indexOf(uuid)
  if (i >= 0) recent.splice(i, 1)
  recent.push(uuid)
  while (recent.length > LUCKY_RECENT) recent.shift()
}

/** The nearest populated place within CITY_KM of the Station, by name. */
export function nearestCity(places: readonly Place[] | null, at: { lat: number; lon: number }): string {
  if (!places) return ''
  let best = ''
  let bestKm = CITY_KM
  for (const p of places) {
    if (Math.abs(p.lat - at.lat) > 1) continue
    const km = haversineKm(at, p)
    if (km < bestKm) {
      bestKm = km
      best = p.name
    }
  }
  return best
}

/** `⚄ feeling lucky · 🇩🇪 Name · Berlin · 256k`: the city, else the region or country; each part only when known. */
export function luckyLine(st: Station, places: readonly Place[] | null = placeList.peek()): string {
  const flag = flagEmoji(st.countrycode)
  const where = (st.geo ? nearestCity(places, st.geo) : '') || st.state || st.country || ''
  return ['⚄ feeling lucky', `${flag ? `${flag} ` : ''}${st.name.trim() || '(unnamed)'}`, where, kbps(st.bitrate)].filter(Boolean).join(' · ')
}

/** No Station to pick in the area the map shows. */
export const NO_LUCKY_IN_VIEW = 'no lucky Station in this area · zoom out or [ × reset ]'

/**
 * Zoomed in, a press picks from the Stations in view (the list on screen, already narrowed by the search), not from the
 * whole directory (user, 2026-12-20): `extra` narrows them further. High bitrates first, then any. Pure but for the signals.
 */
export function inViewPool(extra: string, avoid: ReadonlySet<string>): Station[] {
  const keep = extra.trim() ? compileFilter(parseQuery(extra)) : () => true
  const all = inViewList.peek().filter((s) => !avoid.has(s.uuid) && keep(s))
  const good = all.filter((s) => (s.bitrate ?? 0) >= LUCKY_MIN_KBPS)
  return good.length ? good : all
}

/** No Station to pick in the search on screen. */
export const NO_LUCKY_IN_RESULTS = 'no lucky Station in these results · [ × reset ] looks everywhere'

/**
 * A search on screen: a press picks from its results, the Listener's own filter, not from a random sample of the whole directory
 * (user, 2026-12-22: `br>=256 lang:russian` listed 234 Stations and lucky found none, as none of them had coordinates and 5
 * votes). `extra` narrows them further. Working, non-HLS Stations first, high bitrates first among them. Pure but for the signals.
 */
export function searchPool(extra: string, avoid: ReadonlySet<string>): Station[] {
  const keep = extra.trim() ? compileFilter(parseQuery(extra)) : () => true
  const all = results.peek().filter((s) => !avoid.has(s.uuid) && keep(s))
  const working = all.filter((s) => s.lastcheckok !== false && !s.hls)
  const pool = working.length ? working : all
  const good = pool.filter((s) => (s.bitrate ?? 0) >= LUCKY_MIN_KBPS)
  return good.length ? good : pool
}

/**
 * Bring a pick into sight without moving the map: the filter column closes (the phone shows the Map pane), its marker is
 * selected, and its row is selected: at the top of the list when it was not there.
 */
export function showLucky(st: Station): boolean {
  let inserted = false
  batch(() => {
    if (discoverView.peek() !== 'search') setDiscoverView('search')
    leaveSearching()
    if (discoverRegion.peek() === 'query') setRegion('list')
    if (mobile.peek()) mobilePane.value = 'map'
    if (!results.peek().some((s) => s.uuid === st.uuid)) {
      results.value = [st, ...results.peek()]
      inserted = true
    }
    selectedUuid.value = st.uuid
    const i = discoverList.peek().findIndex((s) => s.uuid === st.uuid)
    if (i >= 0) setCursor('discover', i)
  })
  return inserted
}

/** Play `st` and say whether it started. A newer press, or the Listener choosing another Station, ends this one (`null`). */
async function tryPlay(st: Station, mine: number): Promise<boolean | null> {
  const list = results.peek()
  const index = list.findIndex((s) => s.uuid === st.uuid)
  const queue = index >= 0 ? { source: 'search' as const, list: list.slice(0, 200), index: Math.min(index, 199) } : { source: 'search' as const, list: [st], index: 0 }
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((r) => (timer = setTimeout(r, LUCKY_PLAY_TIMEOUT_MS)))
  try {
    await Promise.race([playStation(st, queue), timeout])
  } catch {
    /* the engine reports its own errors through nowPlaying */
  } finally {
    clearTimeout(timer)
  }
  if (mine !== seq) return null
  const np = nowPlaying.peek()
  if (np.station?.uuid !== st.uuid) return null
  return np.state === 'playing' || np.state === 'reconnecting'
}

/**
 * One press. `extra` narrows the search on screen (`:lucky jazz`). Returns the Station that plays, or null when none was
 * found, none played after LUCKY_RETRIES more tries, or a newer press took over.
 */
export async function feelLucky(extra = '', opts: { stay?: boolean } = {}): Promise<Station | null> {
  const mine = ++seq
  luckyBusy.value = true
  const query = [lastQuery.peek(), extra].map((s) => s.trim()).filter(Boolean).join(' ')
  try {
    // From the Station page's "nothing playing" (stay), the pick plays right there; otherwise Discover shows it on the map.
    if (!opts.stay) activeTab.value = 'discover'
    unlockAudio() // inside the key press or click: the audio context may start
    setStatus('⚄ feeling lucky…')
    const avoid = new Set([...recent, ...(nowPlaying.peek().station ? [nowPlaying.peek().station!.uuid] : [])])
    // The country list (cached after the first time) lets the press draw a country first, so picks spread over the world.
    // It waits at most 1.5 s for it; without it the press picks from the whole directory.
    await Promise.race([ensureVocab(), new Promise((r) => setTimeout(r, 1500))])
    if (mine !== seq) return null
    // Retry on its own: a press asks for up to LUCKY_ROUNDS batches (each draws a country again) and plays up to
    // LUCKY_MAX_TRIES Stations in all, until one plays. A newer press or another Station picked ends it at once.
    let tried = 0
    let reached = false
    // Zoomed in: the Stations in view, one batch, the map stays put. A search on screen: its results.
    const where = listIsInView.peek() ? 'in view' : searchActive.peek() && results.peek().length > 0 ? 'in results' : null
    if (where) {
      let pool = where === 'in view' ? inViewPool(extra, avoid) : searchPool(extra, avoid)
      while (tried < LUCKY_MAX_TRIES) {
        const st = pickLucky(pool)
        if (!st) break
        tried++
        pool = pool.filter((s) => s !== st)
        remember(st.uuid)
        showLucky(st)
        setStatus(luckyLine(st))
        log('search', `try ${tried} (${where}): ${st.name} (${st.bitrate}k ${st.codec})`)
        const ok = await tryPlay(st, mine)
        if (ok === null) return null
        if (ok) {
          setStatus(luckyLine(st), 'ok')
          return st
        }
      }
      if (mine !== seq) return null
      const none = where === 'in view' ? NO_LUCKY_IN_VIEW : NO_LUCKY_IN_RESULTS
      const failed = where === 'in view' ? 'lucky: no Station in this area played · try again' : 'lucky: no Station in these results played · try again'
      setStatus(tried === 0 ? none : failed, tried === 0 ? 'warn' : 'error')
      return null
    }
    for (let round = 0; round < LUCKY_ROUNDS && tried < LUCKY_MAX_TRIES; round++) {
      if (round > 0) setStatus('⚄ feeling lucky… trying others')
      let pool: Station[]
      try {
        pool = (await fetchLuckyPool(query, avoid, undefined, { countries: vocab.peek().countries })).pool
        reached = true
      } catch (e) {
        if (mine !== seq) return null
        log('search', `request failed: ${e instanceof Error ? e.message : String(e)}`, 'warn')
        continue
      }
      if (mine !== seq) return null
      for (let n = 0; n < 1 + LUCKY_RETRIES && tried < LUCKY_MAX_TRIES; n++) {
        const st = pickLucky(pool)
        if (!st) break
        tried++
        pool = pool.filter((s) => s !== st)
        avoid.add(st.uuid)
        remember(st.uuid)
        const inserted = showLucky(st)
        setStatus(luckyLine(st))
        log('search', `try ${tried}: ${st.name} (${st.bitrate}k ${st.codec})`)
        const ok = await tryPlay(st, mine)
        if (ok === null) return null
        if (ok) {
          setStatus(luckyLine(st), 'ok')
          return st
        }
        if (inserted) results.value = results.peek().filter((s) => s.uuid !== st.uuid) // it did not play: leave the list as it was
      }
    }
    if (mine !== seq) return null
    if (!reached) setStatus('lucky: the directory is unreachable · try again', 'error')
    else if (tried === 0) setStatus(NO_LUCKY, 'warn')
    else setStatus('lucky: no Station played · try again', 'error')
    return null
  } finally {
    if (mine === seq) luckyBusy.value = false
  }
}
