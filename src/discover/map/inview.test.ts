import { describe, expect, it } from 'vitest'
import type { Station } from '../../core/types'
import { IN_VIEW_CAP, ZOOMED_IN, isZoomedIn, listHeader, stationsInView, stepStation, zoomLabel } from './inview'
import { haversineKm } from '../../search/geo'

const st = (uuid: string, lat?: number, lon?: number): Station => ({ uuid, name: uuid, url: `https://${uuid}`, tags: [], ...(lat == null ? {} : { geo: { lat, lon: lon! } }) })
const W = 800
const H = 600

describe('Stations in the map rectangle', () => {
  const centre = { zoom: 16, lat: 52.5, lon: 13.4 }
  it('keeps only Stations inside the rectangle, drops those without coordinates', () => {
    const inside = st('in', 52.52, 13.45)
    const far = st('far', 55.75, 37.6) // Moscow
    const none = st('none')
    expect(stationsInView([[inside, far, none]], centre, W, H).map((s) => s.uuid)).toEqual(['in'])
  })
  it('sorts by distance from the centre, nearest first', () => {
    const a = st('a', 52.9, 13.4)
    const b = st('b', 52.5, 13.45)
    const c = st('c', 52.2, 13.0)
    const out = stationsInView([[a, b, c]], centre, W, H)
    expect(out.map((s) => s.uuid)).toEqual(['b', 'c', 'a'])
    const d = out.map((s) => haversineKm({ lat: centre.lat, lon: centre.lon }, s.geo!))
    expect([...d].sort((x, y) => x - y)).toEqual(d)
  })
  it('merges the sources (results, then near) and dedupes by uuid', () => {
    const r1 = st('x', 52.5, 13.4)
    const r2 = st('x', 52.5, 13.4)
    const n1 = st('y', 52.51, 13.41)
    expect(stationsInView([[r1], [r2, n1]], centre, W, H).map((s) => s.uuid)).toEqual(['x', 'y'])
  })
  it('wraps around the antimeridian', () => {
    const v = { zoom: 8, lat: 0, lon: 179.9 }
    expect(stationsInView([[st('e', 0, -179.9)]], v, W, H)).toHaveLength(1)
  })
  it('is capped', () => {
    const many = Array.from({ length: IN_VIEW_CAP + 50 }, (_, i) => st(`s${i}`, 52.5 + i * 1e-5, 13.4))
    expect(stationsInView([many], centre, W, H)).toHaveLength(IN_VIEW_CAP)
  })
})

describe('zoomed in = the list follows the map', () => {
  it('world view and just above it show the results; above ZOOMED_IN the map rules', () => {
    expect(isZoomedIn({ zoom: 1, lat: 0, lon: 0 })).toBe(false)
    expect(isZoomedIn({ zoom: ZOOMED_IN, lat: 0, lon: 0 })).toBe(false)
    expect(isZoomedIn({ zoom: 2, lat: 0, lon: 0 })).toBe(true)
  })
  it('header: in view · 8× · 37 Stations', () => {
    expect(listHeader(true, 8, 37)).toBe('in view · 8× · 37 Stations')
    expect(listHeader(true, 1.6, 1)).toBe('in view · 1.6× · 1 Station')
    expect(listHeader(true, 128.4, 0)).toBe('in view · 128× · 0 Stations')
    expect(listHeader(false, 1, 120)).toBe('results · 120 Stations')
    expect(listHeader(false, 1, 500, 'top')).toBe('top 500 by votes')
    expect(listHeader(false, 1, 500, 'top', true)).toBe('top 500+ by votes')
    expect(listHeader(false, 1, 1000, 'capped')).toBe('1000+ matches')
    expect(listHeader(true, 8, 37, 'top')).toBe('in view · 8× · 37 Stations')
    expect(zoomLabel(2.04)).toBe('2×')
  })
})

describe('j/k step through the Stations in view', () => {
  const list = [st('a', 1, 1), st('b', 1, 1), st('c', 1, 1)]
  it('starts at the nearest when nothing is selected, then moves one at a time', () => {
    expect(stepStation(list, null, 1)!.uuid).toBe('a')
    expect(stepStation(list, null, -1)!.uuid).toBe('a')
    expect(stepStation(list, 'a', 1)!.uuid).toBe('b')
    expect(stepStation(list, 'b', 1)!.uuid).toBe('c')
    expect(stepStation(list, 'c', -1)!.uuid).toBe('b')
  })
  it('stops at both ends', () => {
    expect(stepStation(list, 'c', 1)!.uuid).toBe('c')
    expect(stepStation(list, 'a', -1)!.uuid).toBe('a')
  })
  it('a selection that left the view starts over; an empty list gives null', () => {
    expect(stepStation(list, 'gone', 1)!.uuid).toBe('a')
    expect(stepStation([], null, 1)).toBeNull()
  })
})
