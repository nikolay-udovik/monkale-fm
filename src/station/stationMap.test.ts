import { afterEach, describe, expect, it } from 'vitest'
import { setPlacesForTest } from '../search/places'
import type { Place } from '../discover/geobin'
import { COUNTRY_MAP_ZOOM, STATION_MAP_ZOOM, hasSpot, mapTitle, stationSpot } from './StationMap'

const PLACES: Place[] = [
  { name: 'Berlin', lat: 52.5, lon: 13.4, pop: 3_500_000, country: 'Germany', capital: true },
  { name: 'Hamburg', lat: 53.55, lon: 10, pop: 1_800_000, country: 'Germany', capital: false },
  { name: 'Hamburg', lat: 42.7, lon: -78.8, pop: 50_000, country: 'United States of America', capital: false },
]

afterEach(() => setPlacesForTest(null))

describe('stationSpot: where a Station is, as well as can be told', () => {
  it('coordinates win', () => {
    expect(stationSpot({ geo: { lat: 1, lon: 2 }, country: 'Germany' }, null)).toEqual({ lat: 1, lon: 2, zoom: STATION_MAP_ZOOM, kind: 'exact' })
  })
  it('else its city (Radio Browser state) in its own country', () => {
    setPlacesForTest(PLACES)
    expect(stationSpot({ state: 'Hamburg', country: 'Germany', countrycode: 'DE' }, PLACES)).toMatchObject({ lat: 53.55, kind: 'city' })
  })
  it('else its country, at the capital, zoomed out', () => {
    setPlacesForTest(PLACES)
    expect(stationSpot({ state: 'Rheinland-Pfalz', country: 'Germany', countrycode: 'DE' }, PLACES)).toEqual({ lat: 52.5, lon: 13.4, zoom: COUNTRY_MAP_ZOOM, kind: 'country' })
  })
  it('nothing known: no map', () => {
    expect(stationSpot({}, PLACES)).toBeNull()
    expect(hasSpot({})).toBe(false)
    expect(hasSpot({ countrycode: 'DE' })).toBe(true)
  })
  it('the title says approx. unless the place is exact', () => {
    expect(mapTitle({ name: 'X', state: 'Rheinland-Pfalz', country: 'Germany' }, { lat: 0, lon: 0, zoom: 3, kind: 'country' })).toBe('Map · Rheinland-Pfalz, Germany · approx.')
    expect(mapTitle({ name: 'X', country: 'Germany' }, { lat: 0, lon: 0, zoom: 8, kind: 'exact' })).toBe('Map · Germany')
  })
})
