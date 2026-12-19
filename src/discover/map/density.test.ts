// The map's Station counts (data/density.bin): every Station of the directory in a 0.5° cell, so a zoomed-out map shows
// how much is where, Japan and Honolulu included (user, 2026-12-19). Built at release by scripts/gen-density.ts.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Station } from '../../core/types'
import { THEMES } from '../../ui/themes'
import { decodePlaces, type Place } from '../geobin'
import { buildPlaceIndex } from '../../search/placeIndex'
import { buildCountryAnchors } from './approx'
import { binStations, decodeDensity, densityPoints, encodeDensity } from './density'
import { clusterPoints } from './cluster'
import { type DrawArgs, type Layers, draw } from './render'

let places: Place[]
beforeAll(() => {
  places = decodePlaces(new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/places.bin'))))
})

describe('binStations', () => {
  it('counts by coordinates, else city, else country; a Station with no place is left out', () => {
    const cells = binStations(
      [
        { geo: { lat: 35.68, lon: 139.69 } }, // Tokyo, exact
        { geo: { lat: 35.7, lon: 139.7 } }, // the same cell
        { state: 'Osaka', country: 'Japan', countrycode: 'JP' }, // its city
        { country: 'Japan', countrycode: 'JP' }, // the capital: Tokyo's cell
        {}, // nowhere
      ],
      buildCountryAnchors(places),
      buildPlaceIndex(places).byName,
    )
    const total = cells.reduce((n, c) => n + c.exact + c.approx, 0)
    expect(total).toBe(4)
    const tokyo = cells.find((c) => Math.abs(c.lat - 35.75) < 0.01 && Math.abs(c.lon - 139.75) < 0.01)!
    expect(tokyo).toMatchObject({ exact: 2, approx: 1 })
    expect(cells.some((c) => c.approx === 1 && Math.abs(c.lat - 34.75) < 0.6)).toBe(true) // Osaka
  })
})

describe('the file', () => {
  it('round-trips; anything else decodes to nothing', () => {
    const cells = [
      { lat: 35.75, lon: 139.75, exact: 2, approx: 117 },
      { lat: 21.25, lon: -157.75, exact: 9, approx: 0 },
    ]
    expect(decodeDensity(encodeDensity(cells))).toEqual(cells)
    expect(decodeDensity(new Uint8Array([1, 2, 3]))).toEqual([])
    expect(decodeDensity(new TextEncoder().encode('<!doctype html><html>'))).toEqual([])
  })
  it('densityPoints: each cell less the Stations already drawn there; a fully drawn cell draws no count', () => {
    const cells = [
      { lat: 1.25, lon: 1.25, exact: 2, approx: 3 },
      { lat: 2.25, lon: 2.25, exact: 2, approx: 0 },
    ]
    expect(densityPoints(cells, []).map((p) => p.n)).toEqual([5, 2])
    const loaded = [{ lat: 1.3, lon: 1.2 }, { lat: 2.3, lon: 2.3 }, { lat: 2.4, lon: 2.4 }]
    expect(densityPoints(cells, loaded).map((p) => p.n)).toEqual([4])
  })
})

describe('on the map', () => {
  const st = (uuid: string): Station => ({ uuid, name: uuid, url: 'https://x/', tags: [] })
  it('a count is a cluster weighted by it, even a single cell, even when nothing else clusters', () => {
    const { clusters } = clusterPoints([{ x: 10, y: 10, st: st('d'), w: 139 }], 0)
    expect(clusters).toEqual([expect.objectContaining({ count: 139 })])
    const mixed = clusterPoints([{ x: 10, y: 10, st: st('a') }, { x: 12, y: 11, st: st('d'), w: 40 }], 34)
    expect(mixed.clusters[0]!.count).toBe(41)
  })
  it('drawn as [n] / [1.2k]; a click on one is a cluster hit (it zooms, it never selects)', () => {
    const calls: string[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, k: string) => (k === 'measureText' ? (s: string) => ({ width: s.length * 8 }) : (...a: unknown[]) => void (k === 'fillText' && calls.push(String(a[0])))),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D
    const layers: Layers = { results: [], near: [], favorites: [], playing: null, listeners: [], selected: null, hover: null, density: [{ lat: 35.75, lon: 139.75, n: 1200 }, { lat: 21.25, lon: -157.75, n: 9 }] }
    const args: DrawArgs = { ctx, w: 800, h: 600, dpr: 1, view: { zoom: 1, lat: 25, lon: 15 }, pal: THEMES.magenta, sun: { lat: 0, lon: 0 }, paths: null, places: null, layers }
    const hits = draw(args)
    expect(calls).toEqual(expect.arrayContaining(['[1.2k]', '[9]']))
    expect(hits.every((h) => h.cluster)).toBe(true)
  })
})
