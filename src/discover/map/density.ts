// Where the Stations are: how many sit in each 0.5° cell of the world (data/density.bin, made by `task density` at each
// release from the whole Radio Browser directory). The map has a page of search results and the Stations near a zoomed-in
// view; it never has all ~70,000. Without a search, zoomed out, these counts are its clusters, so every region shows how
// much is there, Japan and Honolulu included (user, 2026-12-19). A Station without coordinates counts at its city, else its
// country (stationPoint). The Stations the map has loaded are drawn as markers and taken off their cell's count, so nothing
// counts twice and the numbers shrink into markers as the near search fills a zoomed-in view. Pure: no DOM, no fetch.
import type { Station } from '../../core/types'
import type { ApproxPoint } from './approx'
import { stationPoint } from './approx'
import type { Place } from '../geobin'

/** Cell size, degrees. */
export const DENSITY_CELL_DEG = 0.5
const COLS = 360 / DENSITY_CELL_DEG
const ROWS = 180 / DENSITY_CELL_DEG
export const MAGIC_DENSITY = 0x4d464431 // "MFD1"

/** One cell: its centre and how many Stations sit there, with coordinates (`exact`) and placed by city or country (`approx`). */
export interface DensityCell {
  lat: number
  lon: number
  exact: number
  approx: number
}

/** The cell index of a point. Pure. */
export function cellOf(lat: number, lon: number): number {
  const r = Math.min(ROWS - 1, Math.max(0, Math.floor((lat + 90) / DENSITY_CELL_DEG)))
  const c = (((Math.floor((lon + 180) / DENSITY_CELL_DEG) % COLS) + COLS) % COLS)
  return r * COLS + c
}

/** Count the Stations per cell: coordinates first, else their city, else their country; a Station with none is left out. Pure. */
export function binStations(
  stations: readonly Pick<Station, 'geo' | 'state' | 'country' | 'countrycode'>[],
  anchors: ReadonlyMap<string, ApproxPoint>,
  cities: ReadonlyMap<string, readonly Place[]>,
): DensityCell[] {
  const exact = new Map<number, number>()
  const approx = new Map<number, number>()
  for (const st of stations) {
    const at = stationPoint(anchors, st, cities)
    if (!at) continue
    const k = cellOf(at.lat, at.lon)
    const m = at.approx ? approx : exact
    m.set(k, (m.get(k) ?? 0) + 1)
  }
  const keys = [...new Set([...exact.keys(), ...approx.keys()])].sort((a, b) => a - b)
  return keys.map((k) => ({
    lat: Math.floor(k / COLS) * DENSITY_CELL_DEG - 90 + DENSITY_CELL_DEG / 2,
    lon: (k % COLS) * DENSITY_CELL_DEG - 180 + DENSITY_CELL_DEG / 2,
    exact: exact.get(k) ?? 0,
    approx: approx.get(k) ?? 0,
  }))
}

/** `MFD1`, the cell count, then per cell: row and column (uint16) and the two counts (uint16, capped). Little endian. Pure. */
export function encodeDensity(cells: readonly DensityCell[]): Uint8Array {
  const out = new Uint8Array(8 + cells.length * 8)
  const v = new DataView(out.buffer)
  v.setUint32(0, MAGIC_DENSITY, true)
  v.setUint32(4, cells.length, true)
  cells.forEach((c, i) => {
    const o = 8 + i * 8
    v.setUint16(o, Math.floor((c.lat + 90) / DENSITY_CELL_DEG), true)
    v.setUint16(o + 2, Math.floor((c.lon + 180) / DENSITY_CELL_DEG), true)
    v.setUint16(o + 4, Math.min(65535, c.exact), true)
    v.setUint16(o + 6, Math.min(65535, c.approx), true)
  })
  return out
}

/** The cells in `buf`, or an empty list for anything that is not a density file. Pure. */
export function decodeDensity(buf: Uint8Array): DensityCell[] {
  if (buf.length < 8) return []
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  if (v.getUint32(0, true) !== MAGIC_DENSITY) return []
  const n = v.getUint32(4, true)
  if (buf.length < 8 + n * 8) return []
  const out: DensityCell[] = []
  for (let i = 0; i < n; i++) {
    const o = 8 + i * 8
    const r = v.getUint16(o, true)
    const c = v.getUint16(o + 2, true)
    if (r >= ROWS || c >= COLS) continue
    out.push({ lat: r * DENSITY_CELL_DEG - 90 + DENSITY_CELL_DEG / 2, lon: c * DENSITY_CELL_DEG - 180 + DENSITY_CELL_DEG / 2, exact: v.getUint16(o + 4, true), approx: v.getUint16(o + 6, true) })
  }
  return out
}

/** A counted point for the map layer: where and how many. */
export interface DensityPoint {
  lat: number
  lon: number
  n: number
}

/**
 * What the map draws from the cells: each cell's Stations less those already on the map as markers there (`loaded`: the
 * points of the drawn Stations with coordinates). A cell whose Stations are all on the map draws no count. Pure.
 */
export function densityPoints(cells: readonly DensityCell[], loaded: readonly { lat: number; lon: number }[]): DensityPoint[] {
  const shown = new Map<number, number>()
  for (const p of loaded) {
    const k = cellOf(p.lat, p.lon)
    shown.set(k, (shown.get(k) ?? 0) + 1)
  }
  const out: DensityPoint[] = []
  for (const c of cells) {
    const n = c.exact + c.approx - (shown.get(cellOf(c.lat, c.lon)) ?? 0)
    if (n > 0) out.push({ lat: c.lat, lon: c.lon, n })
  }
  return out
}
