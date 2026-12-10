// Discover → Live: a Station without coordinates but with a country gets an approximate point (spec §29).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, account, cursors, favorites, history, listeners, mutes, nowPlaying, results, settings, socialState } from '../core/store'
import type { ListenerPresence, Station } from '../core/types'

vi.mock('../social/engine', async (orig) => ({ ...(await orig<object>()), refreshPresence: vi.fn(() => true) }))
vi.mock('../api', async (orig) => ({ ...(await orig<object>()), stationsByUuid: vi.fn(async () => []) }))
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { DiscoverView } from './DiscoverView'
import { approxPoints, approxShown, discoverView, mapView, placeList, selectedLiveApprox, selectedLiveUnknown, setDiscoverView, setRegion, WORLD_VIEW } from './map/state'
import { presenceSyncedAt } from '../social/engine'
import { viewport } from '../ui/mobile'
import { setCursor } from '../core/store'

const PINGUIN = '074f6537-b3c4-11e9-acb2-52543be04c81'
const OTHER = '22222222-2222-2222-2222-222222222222'
const pinguin: Station = { uuid: PINGUIN, name: 'Pinguin Blues', url: 'https://p.example/s', tags: [], country: 'The Netherlands', countrycode: 'NL' }
const nowhere: Station = { uuid: OTHER, name: 'Nowhere FM', url: 'https://n.example/s', tags: [] }
const pres = (pubkey: string, stationUuid: string, stationName: string, at = 5): ListenerPresence => ({
  pubkey,
  label: `Name${pubkey}`,
  stationUuid,
  stationName,
  stationUrl: `https://${stationUuid}.example/s`,
  at,
  expiresAt: 9e9,
})
const PLACES = [
  { name: 'Rotterdam', lat: 51.92, lon: 4.48, pop: 1005000, country: 'Netherlands', capital: false },
  { name: 'Amsterdam', lat: 52.35, lon: 4.91, pop: 1031000, country: 'Netherlands', capital: true },
  { name: 'Berlin', lat: 52.52, lon: 13.4, pop: 3400000, country: 'Germany', capital: true },
]

describe('Discover Live: approximate location', () => {
  let root: HTMLElement
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    cursors.value = {}
    results.value = []
    listeners.value = []
    favorites.value = []
    history.value = []
    mutes.value = []
    account.value = { pubkey: 'e'.repeat(64), label: 'Me' }
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    settings.value = { ...settings.value, socialEnabled: true }
    socialState.value = { conn: 'online', connected: 4, total: 6 }
    presenceSyncedAt.value = Date.now() - 12_000
    viewport.value = { w: 1280, h: 800, coarse: false }
    mapView.value = WORLD_VIEW
    discoverView.value = 'search'
    setRegion('list')
    placeList.value = PLACES
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<DiscoverView />, root))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    discoverView.value = 'search'
    placeList.value = null
  })
  const title = () => root.querySelector('.dc-mapbox .mr-box__title')!.textContent
  const legend = () => root.querySelector('.dc-map__bl')!.textContent!.replace(/\s+/g, ' ')
  const live = (...s: Station[]) => {
    results.value = s
    listeners.value = s.map((x, i) => pres(`p${i}`, x.uuid, x.name, 100 - i)) // the first Station is the newest: the first row
    act(() => setDiscoverView('live'))
  }

  it('a Station with no geo but country NL: the map flies to Amsterdam, says approx., no `location unknown`', () => {
    live(pinguin)
    expect(approxPoints.value.get(PINGUIN)).toMatchObject({ lat: 52.35, lon: 4.91, country: 'Netherlands' })
    expect(selectedLiveUnknown.value).toBe(false)
    expect(selectedLiveApprox.value).toBe(true)
    expect(mapView.value.lat).toBeCloseTo(52.35, 1)
    expect(mapView.value.lon).toBeCloseTo(4.91, 1)
    expect(mapView.value.zoom).toBeGreaterThanOrEqual(6)
    expect(title()).toContain('approx.')
    expect(title()).not.toContain('location unknown')
  })

  it('the legend names `approx.` only while an approximate marker is shown', () => {
    expect(legend()).not.toContain('approx.')
    live(pinguin)
    expect(approxShown.value).toBe(true)
    expect(legend()).toContain('◇ approx.')
    act(() => void (results.value = [{ ...pinguin, geo: { lat: 52.1, lon: 4.3 } }]))
    expect(approxShown.value).toBe(false)
    expect(legend()).not.toContain('approx.')
  })

  it('no country: `location unknown` stays, and the map does not move', () => {
    live(nowhere)
    expect(selectedLiveUnknown.value).toBe(true)
    expect(selectedLiveApprox.value).toBe(false)
    expect(title()).toContain('location unknown')
    expect(title()).not.toContain('approx.')
    expect(mapView.value.lat).toBeCloseTo(WORLD_VIEW.lat, 0)
  })

  it('a country the places do not hold, or places not loaded yet: location unknown, then approx. once they load', () => {
    placeList.value = null
    live(pinguin)
    expect(selectedLiveUnknown.value).toBe(true)
    act(() => void (placeList.value = PLACES))
    expect(selectedLiveApprox.value).toBe(true)
    expect(mapView.value.lat).toBeCloseTo(52.35, 1)
  })

  it('exact coordinates are always preferred: no approximate point, and the map goes to the exact one', () => {
    live({ ...pinguin, geo: { lat: 51.92, lon: 4.48 } })
    expect(approxPoints.value.size).toBe(0)
    expect(selectedLiveApprox.value).toBe(false)
    expect(mapView.value.lat).toBeCloseTo(51.92, 1)
    expect(mapView.value.lon).toBeCloseTo(4.48, 1)
    expect(title()).not.toContain('approx.')
  })

  it('moving the selection between an approximate and an unknown Station updates the title', () => {
    live(pinguin, nowhere)
    expect(title()).toContain('approx.')
    act(() => setCursor('discover', 1))
    expect(title()).toContain('location unknown')
    act(() => setCursor('discover', 0))
    expect(title()).toContain('approx.')
  })
})
