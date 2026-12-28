// Stations without coordinates by region (user, 2026-12-28: the map counted [116] near Tokyo, the list showed 3).
import { describe, expect, it } from 'vitest'
import type { Place } from '../geobin'
import { buildCountryAnchors } from './approx'
import { buildPlaceIndex } from '../../search/placeIndex'
import { buildRegions, countryOnlyInView, regionsInView, regionKey } from './regions'

const places: Place[] = [
  { name: 'Tokyo', lat: 35.69, lon: 139.69, pop: 37_000_000, country: 'Japan', capital: true },
  { name: 'Osaka', lat: 34.69, lon: 135.5, pop: 19_000_000, country: 'Japan', capital: false },
  { name: 'Berlin', lat: 52.52, lon: 13.4, pop: 3_600_000, country: 'Germany', capital: true },
]
const anchors = buildCountryAnchors(places)
const cities = buildPlaceIndex(places).byName
const st = (state: string | undefined, countrycode: string, geo?: { lat: number; lon: number }) => ({ state, countrycode, country: '', geo })

describe('buildRegions', () => {
  const regions = buildRegions(
    [st('Tokyo', 'JP'), st('Tokyo', 'JP'), st('Osaka', 'JP'), st(undefined, 'JP'), st(undefined, 'JP'), st(undefined, 'JP'), st('Bayern', 'DE'), st('Tokyo', 'JP', { lat: 35, lon: 139 })],
    anchors,
    cities,
  )
  it('groups by known city, the rest by country; a Station with coordinates is left out', () => {
    expect(regions.map((r) => [regionKey(r), r[4]])).toEqual([
      ['JP|', 3],
      ['JP|Tokyo', 2],
      ['JP|Osaka', 1],
      ['DE|', 1], // "Bayern" is no known place: by country
    ])
  })
  it('puts a city group at the city and a country group at the capital', () => {
    const tokyo = regions.find((r) => r[1] === 'Tokyo')!
    expect([tokyo[2], tokyo[3], tokyo[5]]).toEqual([35.69, 139.69, 'Japan'])
    const de = regions.find((r) => r[0] === 'DE')!
    expect([de[2], de[3]]).toEqual([52.52, 13.4])
  })

  const W = 800
  const H = 600
  const overTokyo = { zoom: 150, lat: 35.69, lon: 139.69 }
  it('a view over Tokyo asks for Tokyo only (city groups in view, biggest first, at most max)', () => {
    expect(regionsInView(regions, overTokyo, W, H).map(regionKey)).toEqual(['JP|Tokyo'])
    expect(regionsInView(regions, { zoom: 4, lat: 35, lon: 137 }, W, H).map(regionKey)).toEqual(['JP|Tokyo', 'JP|Osaka'])
    expect(regionsInView(regions, { zoom: 4, lat: 35, lon: 137 }, W, H, 1).map(regionKey)).toEqual(['JP|Tokyo'])
  })
  it('the country-only Stations at the capital in view become the "+3 in Japan" row', () => {
    expect(countryOnlyInView(regions, overTokyo, W, H)).toEqual([{ cc: 'JP', country: 'Japan', n: 3 }])
    expect(countryOnlyInView(regions, { zoom: 150, lat: 34.69, lon: 135.5 }, W, H)).toEqual([])
  })
})
