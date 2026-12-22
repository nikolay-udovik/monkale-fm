// "I'm feeling lucky" in Discover: the play, the map fly-to and selection, retries on a failed play, the status line.
// Audio is mocked and `fetch` is stubbed (Radio Browser): nothing here touches the network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDLE_NOW_PLAYING, activeTab, cursors, lastQuery, nowPlaying, results, status } from '../core/store'
import type { Station } from '../core/types'

const played = vi.hoisted(() => vi.fn<(s: Station, q?: unknown) => Promise<void>>())
vi.mock('../audio', async (orig) => ({ ...(await orig<object>()), playStation: played, unlockAudio: () => {} }))

import { resetApiState } from '../api/client'
import { LUCKY_RECENT } from '../search/lucky'
import { LUCKY_MAX_TRIES, LUCKY_PLAY_TIMEOUT_MS, LUCKY_ROUNDS, NO_LUCKY, feelLucky, luckyBusy, luckyLine, luckyRecent, nearestCity, resetLucky } from './lucky'
import { discoverList, discoverRegion, discoverView, leaveSearching, mapView, nearStations, placeList, resetView, searching, selectedUuid, setMapSize, setRegion, settledView } from './map/state'
import { viewport } from '../ui/mobile'

const raw = (uuid: string, extra: Record<string, unknown> = {}) => ({
  stationuuid: uuid,
  name: `Station ${uuid}`,
  url_resolved: `https://${uuid}.example/s`,
  codec: 'MP3',
  bitrate: 256,
  votes: 40,
  lastcheckok: 1,
  geo_lat: 48.85,
  geo_long: 2.35,
  tags: 'jazz,lounge',
  countrycode: 'FR',
  country: 'France',
  ...extra,
})

const urls: string[] = []
let batches: unknown[][] = []
const nth = (i: number) => new URL(urls[i]!)

/** Every search answers with the next batch (the last one repeats). */
function serve(...b: unknown[][]): void {
  batches = b
  urls.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/json/servers')) return new Response('[]')
      // The autocomplete vocabulary (country list for the country draw): empty here, so presses stay global.
      if (/\/json\/(tags|countries|languages|codecs)\b/.test(url)) return new Response('[]')
      urls.push(url)
      return new Response(JSON.stringify(batches[Math.min(urls.length - 1, batches.length - 1)]))
    }),
  )
}

/** The engine's end state for a Station: it plays, or fails with an error. */
const plays = (ok: boolean) => async (s: Station) => {
  nowPlaying.value = ok ? { ...IDLE_NOW_PLAYING, station: s, state: 'playing' } : { ...IDLE_NOW_PLAYING, station: s, state: 'error', error: 'Could not play' }
}

beforeEach(() => {
  resetApiState()
  resetLucky()
  played.mockReset()
  played.mockImplementation(plays(true))
  setMapSize(800, 600)
  discoverView.value = 'search'
  leaveSearching()
  setRegion('list')
  cursors.value = {}
  selectedUuid.value = null
  nearStations.value = []
  results.value = []
  lastQuery.value = ''
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  status.value = null
  activeTab.value = 'discover'
  viewport.value = { w: 1280, h: 800, coarse: false }
  resetView()
  settledView.value = mapView.value
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  activeTab.value = 'library'
})

describe('feelLucky: a pick', () => {
  it('from the Station page (stay) it plays the pick without leaving the page', async () => {
    serve([raw('a')])
    activeTab.value = 'station'
    const st = await feelLucky('', { stay: true })
    expect(st?.uuid).toBe('a')
    expect(played).toHaveBeenCalledTimes(1)
    expect(activeTab.value).toBe('station')
  })

  it('plays it and stays on Discover', async () => {
    serve([raw('a')])
    const st = await feelLucky()
    expect(st?.uuid).toBe('a')
    expect(played).toHaveBeenCalledTimes(1)
    expect(played.mock.calls[0]![0].uuid).toBe('a')
    expect(activeTab.value).toBe('discover')
    expect(discoverView.value).toBe('search')
    expect(luckyBusy.value).toBe(false)
  })

  it('never moves the map: it selects the Station\'s marker where the map is (user, 2026-12-20)', async () => {
    serve([raw('a', { geo_lat: 35.68, geo_long: 139.69 })])
    const before = { ...mapView.value }
    await feelLucky()
    expect(mapView.value).toEqual(before)
    expect(selectedUuid.value).toBe('a')
  })

  it('puts a Station that was not in the list at the top, selected', async () => {
    results.value = [{ uuid: 'old1', name: 'Old 1', url: 'https://o1/s', tags: [] }, { uuid: 'old2', name: 'Old 2', url: 'https://o2/s', tags: [] }]
    serve([raw('a')])
    await feelLucky()
    expect(results.value.map((s) => s.uuid)).toEqual(['a', 'old1', 'old2'])
    expect(discoverList.value[0]!.uuid).toBe('a')
    expect(cursors.value['discover']).toBe(0)
    expect(selectedUuid.value).toBe('a')
  })

  it('scrolls to a Station that is already there, without a second copy', async () => {
    const mk = (u: string) => ({ uuid: u, name: u, url: `https://${u}/s`, tags: ['jazz'], geo: { lat: 48.85, lon: 2.35 }, codec: 'MP3', bitrate: 256 })
    results.value = [mk('x'), mk('y'), mk('a')]
    serve([raw('a')])
    await feelLucky()
    expect(results.value.map((s) => s.uuid)).toEqual(['x', 'y', 'a'])
    expect(selectedUuid.value).toBe('a')
    const i = discoverList.value.findIndex((s) => s.uuid === 'a')
    expect(i).toBeGreaterThanOrEqual(0)
    expect(cursors.value['discover']).toBe(i)
  })

  it('closes the filter column so the map shows, and gives the list the keys', async () => {
    serve([raw('a')])
    setRegion('query')
    expect(searching.value).toBe(true)
    await feelLucky()
    expect(searching.value).toBe(false)
    expect(discoverRegion.value).toBe('list')
  })

  it('comes back from the Live view to Search', async () => {
    serve([raw('a')])
    discoverView.value = 'live'
    await feelLucky()
    expect(discoverView.value).toBe('search')
  })

  it('on a phone shows the Map pane', async () => {
    const { mobilePane } = await import('./map/state')
    viewport.value = { w: 390, h: 844, coarse: true }
    mobilePane.value = 'list'
    serve([raw('a')])
    await feelLucky()
    expect(mobilePane.value).toBe('map')
  })

  it('says what it picked: flag, Station, place, bitrate', async () => {
    serve([raw('a', { name: 'Radio Jazz', state: 'Île-de-France', bitrate: 320 })])
    await feelLucky()
    expect(status.value?.text).toBe('⚄ feeling lucky · 🇫🇷 Radio Jazz · Île-de-France · 320k')
    expect(status.value?.level).toBe('ok')
  })
})

describe('feelLucky: the query', () => {
  it('is global with an empty query', async () => {
    serve([raw('a')])
    await feelLucky()
    const q = nth(0).searchParams
    expect(q.get('order')).toBe('random')
    expect(q.get('has_geo_info')).toBe('true')
    expect(q.get('bitrateMin')).toBe('192')
    expect(q.has('tagList')).toBe(false)
  })

  it('follows the search on screen', async () => {
    lastQuery.value = '#jazz cc:DE lang:german'
    serve([raw('a')])
    await feelLucky()
    const q = nth(0).searchParams
    expect(q.get('tagList')).toBe('jazz')
    expect(q.get('countrycode')).toBe('DE')
    expect(q.get('language')).toBe('german')
  })

  it('with results on screen it picks one of them, coordinates and votes or not (no random directory sample)', async () => {
    serve([raw('far')])
    lastQuery.value = 'br>=256 lang:russian sort:random'
    const mine = (uuid: string): Station => ({ uuid, name: `R ${uuid}`, url: `https://${uuid}.example/s`, tags: [], codec: 'AAC', bitrate: 320, votes: 0, lastcheckok: true, language: 'russian' })
    results.value = [mine('r1'), mine('r2'), { ...mine('dead'), lastcheckok: false }]
    const st = await feelLucky()
    expect(['r1', 'r2']).toContain(st?.uuid) // a working one of the results
    expect(urls.filter((u) => u.includes('/stations/search'))).toHaveLength(0)
  })

  it(':lucky jazz narrows it (free words are a genre)', async () => {
    lastQuery.value = 'cc:FR'
    serve([raw('a')])
    await feelLucky('jazz')
    const q = nth(0).searchParams
    expect(q.get('countrycode')).toBe('FR')
    expect(q.get('tagList')).toBe('jazz')
  })
})

describe('feelLucky: avoids repeats', () => {
  it('not the Station that plays now', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: { uuid: 'now', name: 'Now', url: 'https://n/s', tags: [] }, state: 'playing' }
    serve([raw('now'), raw('b')])
    const st = await feelLucky()
    expect(st?.uuid).toBe('b')
  })

  it('not the last picks, 10 of them', async () => {
    const all = Array.from({ length: 14 }, (_, i) => raw(`s${i}`))
    serve(all)
    const picked: string[] = []
    for (let i = 0; i < 12; i++) {
      nowPlaying.value = { ...IDLE_NOW_PLAYING }
      const st = await feelLucky()
      picked.push(st!.uuid)
    }
    // No pick repeats while the last 10 are remembered.
    for (let i = 0; i < picked.length; i++) expect(picked.slice(Math.max(0, i - LUCKY_RECENT), i)).not.toContain(picked[i])
    expect(luckyRecent()).toHaveLength(LUCKY_RECENT)
  })
})

describe('feelLucky: a play that fails', () => {
  it('tries the next candidate, and leaves the failed one out of the list', async () => {
    played.mockReset()
    played.mockImplementationOnce(plays(false)).mockImplementation(plays(true))
    serve([raw('a'), raw('b')])
    const st = await feelLucky()
    expect(played).toHaveBeenCalledTimes(2)
    const [first, second] = played.mock.calls.map((c) => c[0].uuid)
    expect(first).not.toBe(second)
    expect(st?.uuid).toBe(second)
    expect(results.value.map((s) => s.uuid)).toEqual([second])
    expect(selectedUuid.value).toBe(second)
  })

  it(`retries with fresh batches, gives up after ${LUCKY_MAX_TRIES} Stations in all, and says so`, async () => {
    played.mockReset()
    played.mockImplementation(plays(false))
    serve(Array.from({ length: 12 }, (_, i) => raw(`s${i}`)))
    const st = await feelLucky()
    expect(st).toBeNull()
    expect(played).toHaveBeenCalledTimes(LUCKY_MAX_TRIES)
    expect(new Set(played.mock.calls.map((c) => c[0].uuid)).size).toBe(LUCKY_MAX_TRIES) // never the same Station twice
    expect(urls.length).toBeGreaterThan(1) // more than one batch was asked for
    expect(status.value?.level).toBe('error')
    expect(status.value?.text).toContain('no Station played')
    expect(results.value).toEqual([])
    expect(luckyBusy.value).toBe(false)
  })

  it('counts a play that never starts as failed, after a few seconds', async () => {
    vi.useFakeTimers()
    played.mockReset()
    played.mockImplementationOnce((s) => {
      nowPlaying.value = { ...IDLE_NOW_PLAYING, station: s, state: 'loading' }
      return new Promise<void>(() => {})
    })
    played.mockImplementation(plays(true))
    serve([raw('a'), raw('b')])
    const p = feelLucky()
    await vi.advanceTimersByTimeAsync(LUCKY_PLAY_TIMEOUT_MS + 10)
    const st = await p
    expect(played).toHaveBeenCalledTimes(2)
    expect(st).not.toBeNull()
  })

  it('stops quietly when the Listener plays something else meanwhile', async () => {
    played.mockReset()
    played.mockImplementation(async () => {
      nowPlaying.value = { ...IDLE_NOW_PLAYING, station: { uuid: 'other', name: 'Other', url: 'https://o/s', tags: [] }, state: 'playing' }
    })
    serve([raw('a'), raw('b')])
    expect(await feelLucky()).toBeNull()
    expect(played).toHaveBeenCalledTimes(1)
  })
})

describe('feelLucky: nothing found', () => {
  it('asks again at 128 kbps, then says so', async () => {
    serve([raw('low', { bitrate: 96 })], [raw('low', { bitrate: 96 })])
    const st = await feelLucky()
    expect(st).toBeNull()
    expect(urls).toHaveLength(2 * LUCKY_ROUNDS) // each batch asks at 192, then at 128
    expect([nth(0).searchParams.get('bitrateMin'), nth(1).searchParams.get('bitrateMin')]).toEqual(['192', '128'])
    expect(played).not.toHaveBeenCalled()
    expect(status.value?.text).toBe(NO_LUCKY)
    expect(NO_LUCKY).toBe('no lucky Station found · try again')
    expect(status.value?.level).toBe('warn')
  })

  it('a batch that fails to load is asked for again; it plays from the next one', async () => {
    let n = 0
    urls.length = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/json/servers') || /\/json\/(tags|countries|languages|codecs)\b/.test(url)) return new Response('[]')
        urls.push(url)
        return n++ < 2 ? new Response('', { status: 503 }) : new Response(JSON.stringify([raw('ok')]))
      }),
    )
    const st = await feelLucky()
    expect(st?.uuid).toBe('ok')
  })

  it('plays a 128 kbps Station found on the retry', async () => {
    serve([], [raw('mid', { bitrate: 130 })])
    const st = await feelLucky()
    expect(st?.uuid).toBe('mid')
    expect(status.value?.text).toContain('130k')
  })

  it('says the directory is unreachable when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    expect(await feelLucky()).toBeNull()
    expect(status.value?.level).toBe('error')
    expect(luckyBusy.value).toBe(false)
  })

  it('does not pick a Station with talk tags', async () => {
    serve([raw('t', { tags: 'talk,news' })], [raw('t', { tags: 'talk,news' })])
    expect(await feelLucky()).toBeNull()
    expect(played).not.toHaveBeenCalled()
  })
})

describe('the status text', () => {
  const place = (name: string, lat: number, lon: number) => ({ name, lat, lon, pop: 1, country: 'X', capital: false })

  it('uses the nearest city, else the region, else the country', () => {
    const base: Station = { uuid: 'u', name: ' Radio X ', url: 'https://x/s', tags: [], countrycode: 'DE', country: 'Germany', state: 'Berlin', bitrate: 256, geo: { lat: 52.5, lon: 13.4 } }
    expect(luckyLine(base, [place('Berlin', 52.52, 13.4), place('Potsdam', 52.4, 13.06)])).toBe('⚄ feeling lucky · 🇩🇪 Radio X · Berlin · 256k')
    expect(luckyLine(base, [place('Munich', 48.1, 11.6)])).toBe('⚄ feeling lucky · 🇩🇪 Radio X · Berlin · 256k')
    expect(luckyLine({ ...base, state: undefined }, null)).toBe('⚄ feeling lucky · 🇩🇪 Radio X · Germany · 256k')
    expect(luckyLine({ ...base, state: undefined, country: undefined, countrycode: undefined, bitrate: undefined }, null)).toBe('⚄ feeling lucky · Radio X')
  })

  it('finds a city only within 60 km', () => {
    expect(nearestCity([place('Far', 53.5, 13.4)], { lat: 52.5, lon: 13.4 })).toBe('')
    expect(nearestCity(null, { lat: 0, lon: 0 })).toBe('')
    expect(nearestCity([place('Near', 52.6, 13.4)], { lat: 52.5, lon: 13.4 })).toBe('Near')
  })

  it('reads the loaded places when none are passed', async () => {
    placeList.value = [place('Paris', 48.86, 2.35)]
    serve([raw('a')])
    await feelLucky()
    expect(status.value?.text).toBe('⚄ feeling lucky · 🇫🇷 Station a · Paris · 256k')
    placeList.value = null
  })
})

describe('feelLucky: zoomed in, the area in view (user, 2026-12-20)', () => {
  const st = (uuid: string, lat: number, lon: number, bitrate = 256): Station => ({ uuid, name: `S ${uuid}`, url: `https://${uuid}/s`, tags: [], geo: { lat, lon }, bitrate, codec: 'MP3' })
  it('picks a Station in view, asks the directory nothing, and leaves the map where it is', async () => {
    serve([raw('far', { geo_lat: -33.9, geo_long: 151.2 })])
    results.value = [st('paris', 48.85, 2.35), st('lyon', 45.76, 4.84), st('sydney', -33.9, 151.2)]
    mapView.value = { zoom: 8, lat: 48.85, lon: 2.35 }
    settledView.value = mapView.value
    const before = { ...mapView.value }
    const got = await feelLucky()
    expect(['paris', 'lyon']).toContain(got?.uuid) // both in view; never Sydney
    expect(urls).toEqual([])
    expect(mapView.value).toEqual(before)
    expect(selectedUuid.value).toBe(got?.uuid)
  })
  it('at world view a press after a press is worldwide again (nothing zoomed in)', async () => {
    serve([raw('a', { geo_lat: 35.68, geo_long: 139.69 })], [raw('b', { geo_lat: -33.9, geo_long: 151.2 })])
    await feelLucky()
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    expect((await feelLucky())?.uuid).toBe('b')
    expect(urls.length).toBe(2)
  })

  it('nothing in view: says so, and stays in the area', async () => {
    serve([raw('far')])
    results.value = [st('sydney', -33.9, 151.2)]
    mapView.value = { zoom: 8, lat: 48.85, lon: 2.35 }
    settledView.value = mapView.value
    expect(await feelLucky()).toBeNull()
    expect(urls).toEqual([])
    expect(status.value?.text).toContain('no lucky Station in this area')
  })
})
