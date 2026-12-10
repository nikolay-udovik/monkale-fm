import { describe, expect, it } from 'vitest'
import { formatQuery, parseQuery } from './query'
import { isNarrowing, planRequests } from './plan'
import { haversineKm } from './geo'

describe('near: and r:', () => {
  it('parses a place, a quoted place, coordinates and a radius', () => {
    expect(parseQuery('jazz near:Makhachkala r:50').near).toEqual({ kind: 'place', name: 'Makhachkala' })
    expect(parseQuery('jazz near:Makhachkala r:50').radiusKm).toBe(50)
    expect(parseQuery('jazz near:Makhachkala r:50').name).toBe('jazz')
    expect(parseQuery('near:"new york"').near).toEqual({ kind: 'place', name: 'new york' })
    expect(parseQuery('near:new_york').near).toEqual({ kind: 'place', name: 'new york' })
    expect(parseQuery('near:42.98,47.5').near).toEqual({ kind: 'point', lat: 42.98, lon: 47.5 })
    expect(parseQuery('near:-33.9,151.2').near).toEqual({ kind: 'point', lat: -33.9, lon: 151.2 })
  })

  it('has no default radius in the parse (the default applies at use)', () => {
    expect(parseQuery('near:oslo').radiusKm).toBeUndefined()
  })

  it('flags bad values as unknown', () => {
    expect(parseQuery('near:95,10').unknown).toEqual(['near:95,10'])
    expect(parseQuery('r:abc').unknown).toEqual(['r:abc'])
    expect(parseQuery('r:0').unknown).toEqual(['r:0'])
    expect(parseQuery('near:').unknown).toEqual(['near:'])
  })

  it('round-trips through formatQuery', () => {
    for (const q of ['near:Makhachkala r:100', 'jazz #lounge near:"new york" r:25.5 sort:name', 'near:42.98,47.5 cc:RU']) {
      const p = parseQuery(q)
      expect(parseQuery(formatQuery(p))).toEqual(p)
    }
  })
})

describe('plan with near', () => {
  const origin = { lat: 42.98, lon: 47.5 }
  it('sends the geo radius params in metres', () => {
    const plan = planRequests(parseQuery('near:makhachkala r:150'), origin)
    expect(plan.kind).toBe('search')
    if (plan.kind !== 'search') return
    expect(plan.requests).toHaveLength(1)
    expect(plan.requests[0]).toMatchObject({ geo_lat: 42.98, geo_long: 47.5, geo_distance: 150000, has_geo_info: true })
  })
  it('uses 100 km by default and keeps other filters', () => {
    const plan = planRequests(parseQuery('jazz near:oslo'), origin)
    if (plan.kind !== 'search') throw new Error('expected search')
    expect(plan.requests[0]).toMatchObject({ geo_distance: 100000, name: 'jazz' })
  })
  it('narrows only to the same place with an equal or smaller radius', () => {
    const base = parseQuery('near:oslo r:100')
    expect(isNarrowing(base, parseQuery('near:Oslo r:50 jazz'))).toBe(true)
    expect(isNarrowing(base, parseQuery('near:oslo r:200'))).toBe(false)
    expect(isNarrowing(base, parseQuery('near:bergen r:50'))).toBe(false)
    expect(isNarrowing(base, parseQuery('jazz'))).toBe(false)
    expect(isNarrowing(parseQuery('jazz'), parseQuery('jazz near:oslo'))).toBe(false)
  })
})

describe('haversineKm', () => {
  it('measures a known distance', () => {
    // Makhachkala to Baku is about 300 km.
    const d = haversineKm({ lat: 42.98, lon: 47.5 }, { lat: 40.41, lon: 49.87 })
    expect(d).toBeGreaterThan(280)
    expect(d).toBeLessThan(380)
    expect(haversineKm({ lat: 1, lon: 1 }, { lat: 1, lon: 1 })).toBe(0)
  })
})
