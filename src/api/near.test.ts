import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetApiState, stationsInRegion, stationsNear } from './client'

beforeEach(() => {
  resetApiState()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/json/servers')) return new Response(JSON.stringify([{ name: 'x1.api.radio-browser.info' }]))
      return new Response(JSON.stringify([{ stationuuid: 'a', name: 'A', url_resolved: 'https://a', geo_lat: 42.9, geo_long: 47.5 }]))
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('stationsNear', () => {
  it('sends lat, long and the distance in metres together', async () => {
    const out = await stationsNear(42.98, 47.5, 150000, 300)
    expect(out[0]!.geo).toEqual({ lat: 42.9, lon: 47.5 })
    const calls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]))
    const url = new URL(calls.find((u) => u.includes('stations/search'))!)
    expect(url.searchParams.get('geo_lat')).toBe('42.98000')
    expect(url.searchParams.get('geo_long')).toBe('47.50000')
    expect(url.searchParams.get('geo_distance')).toBe('150000')
    expect(url.searchParams.get('has_geo_info')).toBe('true')
    expect(url.searchParams.get('limit')).toBe('300')
  })
})

describe('stationsInRegion (user, 2026-12-28)', () => {
  it('asks for the exact state in the country, Stations without coordinates only', async () => {
    await stationsInRegion('JP', 'Tokyo', 600)
    const calls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]))
    const url = new URL(calls.find((u) => u.includes('stations/search'))!)
    expect(url.searchParams.get('countrycode')).toBe('JP')
    expect(url.searchParams.get('state')).toBe('Tokyo')
    expect(url.searchParams.get('stateExact')).toBe('true')
    expect(url.searchParams.get('has_geo_info')).toBe('false')
    expect(url.searchParams.get('limit')).toBe('600')
  })
})
