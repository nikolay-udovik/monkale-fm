// Search and the map together (user, 2026-12-19): zoomed into California, a search for MANGORADIO showed neither the
// Station in the list nor on the map, `m` went back to California, and nothing said how to start over.
// - a new search shows the whole world again (a `near:` search keeps its place);
// - `[ × reset ]` (and Esc Esc) clears the query and the zoom, and shows while either is set;
// - a selected Station without coordinates is on the map before it plays, at its city when known, else its country.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'

vi.mock('../search', async (orig) => ({ ...(await orig<typeof import('../search')>()), runSearch: vi.fn(async () => undefined) }))

import { IDLE_NOW_PLAYING, lastQuery, nowPlaying, results, status } from '../core/store'
import type { Station } from '../core/types'
import { runSearch } from '../search'
import { buildPlaceIndex } from '../search/places'
import { decodePlaces, type Place } from './geobin'
import { buildCountryAnchors, cityFor, stationPoint } from './map/approx'
import { PLAYING_COUNTRY_ZOOM, PLAYING_ZOOM, WORLD_VIEW, approxPoints, discoverRegion, inViewNow, mapView, mapZoomed, nearStations, onUserSearch, placeList, resultApprox, selectedUuid, setDiscoverView, setMapSize, setView, showPlayingOnMap, viewPlace, settledView, searchActive, inViewList } from './map/state'
import { clearSearch } from './searches'
import { SearchBar } from './SearchBar'

let places: Place[]
beforeAll(() => {
  places = decodePlaces(new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/places.bin'))))
})
afterEach(() => {
  setView(WORLD_VIEW)
  placeList.value = null
  results.value = []
  selectedUuid.value = null
  lastQuery.value = ''
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  vi.mocked(runSearch).mockClear()
})

const MANGO: Station = { uuid: 'mango', name: 'MANGORADIO', url: 'https://m.example/', tags: [], state: 'Hamburg', country: 'Germany', countrycode: 'DE' }
const CALIFORNIA = { zoom: 24, lat: 36.7, lon: -119.4 }

describe('a Station without coordinates: its city, else its country', () => {
  it('the state as a city of its own country', () => {
    const at = stationPoint(buildCountryAnchors(places), MANGO, buildPlaceIndex(places).byName)!
    expect(at.approx).toBe(true)
    expect(at.lat).toBeCloseTo(53.55, 0)
    expect(at.lon).toBeCloseTo(10.0, 0)
    expect(at.place).toBe('Hamburg, Germany')
  })
  it('a state that is no city of that country falls back to the capital', () => {
    const byName = buildPlaceIndex(places).byName
    expect(cityFor(byName, { ...MANGO, state: 'Rheinland-Pfalz' })).toBeNull()
    expect(cityFor(byName, { ...MANGO, state: 'Hamburg', country: 'France', countrycode: 'FR' })).toBeNull()
    const at = stationPoint(buildCountryAnchors(places), { ...MANGO, state: 'Rheinland-Pfalz' }, byName)!
    expect(at.lat).toBeCloseTo(52.5, 0) // Berlin
    expect(at.place).toBeUndefined()
  })
  it('the selected search result is on the map before it plays', () => {
    setDiscoverView('search')
    placeList.value = places
    results.value = [MANGO]
    selectedUuid.value = 'mango'
    expect(approxPoints.value.get('mango')).toMatchObject({ place: 'Hamburg, Germany' })
  })
})

describe('search and zoom', () => {
  it('a search keeps the area the map is zoomed into (the bar says where; [ × reset ] looks everywhere)', () => {
    setDiscoverView('search')
    setMapSize(800, 600)
    setView(CALIFORNIA)
    expect(mapZoomed.value).toBe(true)
    onUserSearch('rock')
    expect(mapView.value.zoom).toBe(CALIFORNIA.zoom)
    setView(CALIFORNIA)
    onUserSearch('near:Paris jazz')
    expect(mapView.value.zoom).toBe(CALIFORNIA.zoom)
  })
  it('reset with only a zoom: the world comes back, the query stays empty; with nothing set it does nothing', () => {
    setView(CALIFORNIA)
    expect(clearSearch()).toBe(true)
    expect(mapView.value.zoom).toBe(WORLD_VIEW.zoom)
    expect(runSearch).not.toHaveBeenCalled()
    expect(clearSearch()).toBe(false)
  })
  it('reset with a query and a zoom: both go', () => {
    setView(CALIFORNIA)
    lastQuery.value = 'jazz'
    expect(clearSearch()).toBe(true)
    expect(runSearch).toHaveBeenCalledWith('')
    expect(mapView.value.zoom).toBe(WORLD_VIEW.zoom)
  })
  it('[ × reset ] shows while the map is zoomed, even with no query', () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<SearchBar />, root))
    expect(root.querySelector('.dc-query__clear')).toBeNull()
    act(() => setView(CALIFORNIA))
    expect(root.querySelector('.dc-query__clear')?.textContent).toBe('[ × reset ]')
    act(() => (root.querySelector('.dc-query__clear') as HTMLButtonElement).click())
    expect(mapView.value.zoom).toBe(WORLD_VIEW.zoom)
    expect(root.querySelector('.dc-query__clear')).toBeNull()
    act(() => render(null, root))
    root.remove()
  })
})

describe('P: the Station that plays, on the map', () => {
  const play = (st: Station) => (nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st, state: 'playing', access: 'cors' })
  it('at its coordinates, zoomed in, selected, and the map has the keys', () => {
    setDiscoverView('search')
    play({ ...MANGO, uuid: 'geo', geo: { lat: 34.05, lon: -118.24 } })
    expect(showPlayingOnMap()).toBe(true)
    expect(mapView.value).toMatchObject({ zoom: PLAYING_ZOOM })
    expect(mapView.value.lat).toBeCloseTo(34.05, 2)
    expect(selectedUuid.value).toBe('geo')
    expect(discoverRegion.value).toBe('map')
  })
  it('no coordinates: at its city; only a country: the country, less zoomed', () => {
    placeList.value = places
    play(MANGO)
    showPlayingOnMap()
    expect(mapView.value.lat).toBeCloseTo(53.55, 0)
    expect(mapView.value.zoom).toBe(PLAYING_ZOOM)
    setView(WORLD_VIEW)
    play({ ...MANGO, state: undefined })
    showPlayingOnMap()
    expect(mapView.value.lat).toBeCloseTo(52.5, 0) // Berlin
    expect(mapView.value.zoom).toBe(PLAYING_COUNTRY_ZOOM)
  })
  it('nothing playing, or no place at all: the map stays and the status says why', () => {
    expect(showPlayingOnMap()).toBe(false)
    expect(status.value?.text).toBe('Nothing playing')
    play({ uuid: 'x', name: 'Nowhere FM', url: 'https://x.example/', tags: [] })
    expect(showPlayingOnMap()).toBe(false)
    expect(mapView.value.zoom).toBe(WORLD_VIEW.zoom)
  })
})

describe('a search shows only its results on the map', () => {
  afterEach(() => {
    nearStations.value = []
  })
  it('results without coordinates are placed (city, else country); the Stations near the view are left out', () => {
    placeList.value = places
    setMapSize(800, 600)
    const near: Station = { uuid: 'near', name: 'Not a match', url: 'https://n.example/', tags: [], geo: { lat: 53.5, lon: 10 } }
    nearStations.value = [near]
    results.value = [MANGO]
    setView({ zoom: 64, lat: 53.55, lon: 10.0 }) // Hamburg
    lastQuery.value = ''
    expect(inViewNow().map((s) => s.uuid)).toEqual(['near']) // no search: what is around, MANGO has no coordinates
    lastQuery.value = 'mango'
    expect(resultApprox.value.get('mango')).toMatchObject({ place: 'Hamburg, Germany' })
    expect(inViewNow().map((s) => s.uuid)).toEqual(['mango'])
  })
})

describe('the search bar names where the zoomed-in map is', () => {
  it('the country of the nearest place; the place itself close in; nothing at world view', () => {
    placeList.value = places
    settledView.value = WORLD_VIEW
    expect(viewPlace.value).toBeNull()
    settledView.value = { zoom: 16, lat: 35.0, lon: 33.2 }
    expect(viewPlace.value).toBe('Cyprus')
    settledView.value = { zoom: 64, lat: 34.68, lon: 33.04 }
    expect(viewPlace.value).toMatch(/^\S.*, Cyprus$/) // Natural Earth names Limassol "Lemosos"
    settledView.value = WORLD_VIEW
  })
})

describe('zoomed in, a sort reorders what is in view; it takes nothing away', () => {
  afterEach(() => {
    nearStations.value = []
    lastQuery.value = ''
  })
  const st = (uuid: string, lat: number, clicks: number, tags: string[] = []): Station => ({ uuid, name: uuid, url: `https://${uuid}.example/`, tags, geo: { lat, lon: 33.3 }, clickcount: clicks })
  it('sort:clicks keeps every Station of the area and orders them by plays; a filter keeps the matching ones', () => {
    setMapSize(800, 600)
    setView({ zoom: 64, lat: 35.1, lon: 33.3 })
    results.value = []
    nearStations.value = [st('near', 35.1, 5, ['rock']), st('mid', 35.15, 50), st('far', 35.2, 500, ['rock'])]
    lastQuery.value = ''
    expect(inViewNow().map((s) => s.uuid)).toEqual(['near', 'mid', 'far']) // nearest the centre first
    lastQuery.value = 'sort:clicks'
    expect(searchActive.value).toBe(false) // a sort is no search
    expect(inViewNow().map((s) => s.uuid)).toHaveLength(3)
    settledView.value = mapView.value
    expect(inViewList.value.map((s) => s.uuid)).toEqual(['far', 'mid', 'near'])
    lastQuery.value = '#rock sort:clicks'
    expect(searchActive.value).toBe(true)
    expect(inViewList.value.map((s) => s.uuid)).toEqual(['far', 'near']) // the area's rock Stations, by plays
  })
})

describe('the map header names a :goto place only while it is in view (user, 2026-12-20)', () => {
  it('goes at world view', async () => {
    const { mapLabel } = await import('./map/state')
    const { flyMapTo } = await import('../search/geo')
    setMapSize(800, 600)
    flyMapTo(55.75, 37.61, 100, 'Moscow, Russia')
    settledView.value = mapView.value
    expect(mapLabel.value).toBe('Moscow, Russia')
    settledView.value = WORLD_VIEW
    expect(mapLabel.value).toBe('')
  })
})
