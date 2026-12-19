// Spec §26: zoom = list, j/k on the focused map, the optional map.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activeTab, cursors, results } from '../core/store'
import type { Station } from '../core/types'

const played = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../audio', async (orig) => ({ ...(await orig<object>()), playStation: played }))
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { flyMapTo } from '../search/geo'
import { dispatchKey } from '../ui/keymap'
import { searchFocus } from '../ui/state'
import { viewport } from '../ui/mobile'
import { nextRegion } from './logic'
import { discoverTab } from './index'
import {
  SETTLE_MS,
  WORLD_VIEW,
  discoverList,
  discoverRegion,
  discoverView,
  flyToStation,
  inViewList,
  listIsInView,
  leaveSearching,
  mapOpen,
  mapSize,
  mapView,
  nearStations,
  onUserSearch,
  resetView,
  selectedUuid,
  setSearching,
  setMapSize,
  searching,
  setRegion,
  setView,
  stepMapSelection,
} from './map/state'
import { listHeader } from './map/inview'
import { unproject } from './map/proj'

const st = (uuid: string, lat?: number, lon?: number): Station => ({ uuid, name: uuid, url: `https://${uuid}.example/s`, tags: [], ...(lat == null ? {} : { geo: { lat, lon: lon! } }) })
const key = (k: string, extra: object = {}) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1, ...extra })

const BERLIN = { zoom: 24, lat: 52.5, lon: 13.4 }
const settle = () => vi.advanceTimersByTime(SETTLE_MS + 10)

beforeEach(() => {
  vi.useFakeTimers()
  played.mockClear()
  setMapSize(800, 600)
  discoverView.value = 'search'
  leaveSearching()
  cursors.value = {}
  selectedUuid.value = null
  nearStations.value = []
  results.value = [st('far', 55.75, 37.6), st('b-near', 52.5, 13.45), st('b-mid', 52.52, 13.3), st('nogeo')]
  resetView()
  settle()
  viewport.value = { w: 1280, h: 800, coarse: false }
})
afterEach(() => {
  vi.useRealTimers()
  setRegion('list')
  activeTab.value = 'library'
})

describe('zoom = list', () => {
  it('world view: the list is the search results', () => {
    expect(listIsInView.value).toBe(false)
    expect(discoverList.value.map((s) => s.uuid)).toEqual(['far', 'b-near', 'b-mid', 'nogeo'])
  })

  it('zoomed in: the Stations in the rectangle (results plus near-fetched, deduped), nearest the centre first', () => {
    nearStations.value = [st('b-near', 52.5, 13.45), st('only-near', 52.51, 13.41)]
    setView(BERLIN)
    settle()
    expect(listIsInView.value).toBe(true)
    expect(discoverList.value.map((s) => s.uuid)).toEqual(['only-near', 'b-near', 'b-mid'])
    expect(discoverList.value).toBe(inViewList.value)
    expect(listHeader(true, mapView.value.zoom, discoverList.value.length)).toBe('in view · 24× · 3 Stations')
  })

  it('panning or zooming updates the list after about 150 ms, not before', () => {
    setView(BERLIN)
    vi.advanceTimersByTime(SETTLE_MS - 20)
    expect(listIsInView.value).toBe(false) // still the results
    vi.advanceTimersByTime(40)
    expect(listIsInView.value).toBe(true)
    setView({ ...BERLIN, lat: 55.75, lon: 37.6 }) // pan to Moscow
    vi.advanceTimersByTime(SETTLE_MS - 20)
    expect(discoverList.value.map((s) => s.uuid)).toEqual(['b-near', 'b-mid']) // still the Berlin list
    vi.advanceTimersByTime(40)
    expect(discoverList.value.map((s) => s.uuid)).toEqual(['far'])
  })

  it('back at world view, or after 0, the list shows the search results again', () => {
    setView(BERLIN)
    settle()
    expect(listIsInView.value).toBe(true)
    resetView()
    settle()
    expect(mapView.value.zoom).toBe(WORLD_VIEW.zoom)
    expect(listIsInView.value).toBe(false)
    expect(discoverList.value.map((s) => s.uuid)).toContain('far')
    // the 0 key, from the list and from the map
    setView(BERLIN)
    settle()
    searchFocus.value = 'list'
    activeTab.value = 'discover'
    expect(discoverTab.onKey!(key('0'))).toBe(true)
    settle()
    expect(listIsInView.value).toBe(false)
    setView(BERLIN)
    settle()
    searchFocus.value = 'map'
    expect(discoverTab.onKey!(key('0'))).toBe(true)
    settle()
    expect(listIsInView.value).toBe(false)
  })

  it('while typing (the filters in the map's place), the list keeps the map's area: a resize does not widen the search', () => {
    setView(BERLIN)
    settle()
    expect(listIsInView.value).toBe(true)
    setSearching(true)
    expect(listIsInView.value).toBe(true) // the area is the search's until [ × reset ]
    leaveSearching()
    expect(listIsInView.value).toBe(true)
  })
})

describe('j/k on the focused map', () => {
  beforeEach(() => {
    activeTab.value = 'discover'
    setView(BERLIN)
    settle()
    setRegion('map')
  })

  it('steps through the Stations in view, nearest first, and stops at the ends', () => {
    const view0 = mapView.value
    expect(discoverTab.onKey!(key('j'))).toBe(true)
    expect(selectedUuid.value).toBe('b-near')
    discoverTab.onKey!(key('j'))
    expect(selectedUuid.value).toBe('b-mid')
    discoverTab.onKey!(key('j'))
    expect(selectedUuid.value).toBe('b-mid')
    discoverTab.onKey!(key('k'))
    expect(selectedUuid.value).toBe('b-near')
    discoverTab.onKey!(key('k'))
    discoverTab.onKey!(key('k'))
    expect(selectedUuid.value).toBe('b-near') // the first (nearest) is the other end
    expect(mapView.value).toEqual(view0) // the map does not move
  })

  it('moves the list cursor along, so the list scrolls to the selection', () => {
    stepMapSelection(1)
    stepMapSelection(1)
    const i = discoverList.value.findIndex((s) => s.uuid === selectedUuid.value)
    expect(i).toBeGreaterThanOrEqual(0)
    expect(cursors.value['discover']).toBe(i)
  })

  it('arrows pan (no longer j/k), Enter plays the selected Station, 0 resets', () => {
    const lon0 = mapView.value.lon
    expect(discoverTab.onKey!(key('ArrowRight'))).toBe(true)
    expect(mapView.value.lon).toBeGreaterThan(lon0)
    stepMapSelection(1)
    expect(dispatchKey(key('Enter'))).toBe(true)
    expect(played).toHaveBeenCalledTimes(1)
    expect((played.mock.calls[0] as unknown as [Station])[0].uuid).toBe('b-near')
    expect(dispatchKey(key('0'))).toBe(true)
    expect(mapView.value.zoom).toBe(WORLD_VIEW.zoom)
  })

  it('0 resets and s focuses the Stations list, while the map has the keys', () => {
    setRegion('map')
    mapView.value = { zoom: 8, lat: 52, lon: 13 }
    expect(dispatchKey(key('0'))).toBe(true)
    expect(mapView.value.zoom).toBe(WORLD_VIEW.zoom)
    expect(discoverRegion.value).toBe('map') // reset keeps the map focused
    expect(dispatchKey(key('s'))).toBe(true)
    expect(discoverRegion.value).toBe('list')
  })

  it('Enter with nothing selected plays the Station nearest the crosshair', () => {
    selectedUuid.value = null
    dispatchKey(key('Enter'))
    expect((played.mock.calls[0] as unknown as [Station])[0].uuid).toBe('b-near')
  })

  it('an empty rectangle says so and selects nothing', () => {
    setView({ zoom: 24, lat: -40, lon: 100 })
    settle()
    selectedUuid.value = null
    stepMapSelection(1)
    expect(selectedUuid.value).toBeNull()
  })
})

describe('selecting a list row never changes the zoom', () => {
  it('world view: the map stays put; zoomed in: it only pans when the Station is outside', () => {
    const s = st('x', 10, 10)
    const w = mapView.value
    flyToStation(s)
    expect(mapView.value).toEqual(w)
    setView(BERLIN)
    flyToStation(st('inside', 52.5, 13.41))
    expect(mapView.value).toEqual(expect.objectContaining({ zoom: 24, lat: expect.closeTo(52.5, 3) }))
    flyToStation(st('outside', 55.75, 37.6))
    expect(mapView.value.zoom).toBe(24)
    expect(mapView.value.lat).toBeCloseTo(55.75, 1)
  })

  it('stepping to the last row of the in-view list (the furthest, near the edge) leaves the map and the list as they are', () => {
    setView(BERLIN)
    settle()
    const { w, h } = mapSize.value
    // a Station just inside the right edge: in the list, but in the outer 5 % band
    const edge = unproject(mapView.value, w, h, w * 0.98, h / 2)
    const before = { ...mapView.value }
    flyToStation(st('edge', edge.lat, edge.lon))
    expect(mapView.value).toEqual(before)
  })
})

describe('searching mode swaps the map for the filter column', () => {
  it('running a search no longer collapses the map, and keeps its area (phone too): the search is in the view', () => {
    onUserSearch('jazz #lounge')
    expect(searching.value).toBe(false)
    expect(mapOpen.value).toBe(true)
    viewport.value = { w: 390, h: 844, coarse: true }
    setView(BERLIN)
    onUserSearch('jazz')
    expect(mapView.value.zoom).toBe(24) // still Berlin: [ × reset ] searches the whole world
    setView(BERLIN)
    onUserSearch('near:Berlin r:50')
    expect(mapView.value.zoom).toBe(24) // near: keeps the map
  })

  it('searching is a desktop Search-view mode only', () => {
    discoverView.value = 'live'
    setSearching(true)
    expect(searching.value).toBe(false)
    discoverView.value = 'search'
    viewport.value = { w: 390, h: 844, coarse: true }
    setSearching(true)
    expect(searching.value).toBe(false)
  })

  it('zoom and pan are remembered while searching', () => {
    setView(BERLIN)
    setSearching(true)
    expect(mapOpen.value).toBe(false)
    expect(mapView.value).toEqual(expect.objectContaining({ zoom: 24, lat: expect.closeTo(52.5, 3) }))
    leaveSearching()
    expect(mapOpen.value).toBe(true)
    expect(mapView.value.zoom).toBe(24)
  })

  it('m brings the map back and gives it the keys; Tab goes list to the filter column while searching', () => {
    activeTab.value = 'discover'
    setSearching(true)
    expect(nextRegion('list', false, false, searching.value)).toBe('filters')
    expect(nextRegion('list', false, false, false)).toBe('map')
    expect(dispatchKey(key('m'))).toBe(true)
    expect(searching.value).toBe(false)
    expect(discoverRegion.value).toBe('map')
  })

  it('the filter column has the keys while it is focused, and Esc-like leaving hands them to the list', () => {
    setRegion('filters')
    expect(searching.value).toBe(true)
    expect(discoverRegion.value).toBe('filters')
    leaveSearching()
    expect(discoverRegion.value).toBe('list')
  })

  it('flyMapTo (a near: search) still moves the map', () => {
    flyMapTo(52.5, 13.4, 50, 'Berlin')
    expect(mapView.value.zoom).toBeGreaterThan(2)
  })
})
