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

import { lastQuery, results } from '../core/store'
import type { Station } from '../core/types'
import { runSearch } from '../search'
import { buildPlaceIndex } from '../search/places'
import { decodePlaces, type Place } from './geobin'
import { buildCountryAnchors, cityFor, stationPoint } from './map/approx'
import { WORLD_VIEW, approxPoints, mapView, mapZoomed, onUserSearch, placeList, selectedUuid, setDiscoverView, setMapSize, setView } from './map/state'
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
  it('a search shows the whole world again; a near: search keeps its place', () => {
    setDiscoverView('search')
    setMapSize(800, 600)
    setView(CALIFORNIA)
    expect(mapZoomed.value).toBe(true)
    onUserSearch('mangoradio')
    expect(mapView.value.zoom).toBe(WORLD_VIEW.zoom)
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
