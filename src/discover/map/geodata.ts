// Lazy loading of the Natural Earth binaries and conversion to world-unit Path2D geometry.
import { MAGIC_ADMIN1, MAGIC_BORDERS, MAGIC_LAND, Q, decodePaths, decodePlaces, type Paths, type Place } from '../geobin'
import { fetchWithTimeout } from '../../core/util'
import { log } from '../../core/log'
import { latToY } from './proj'

export const LAND_URL = './data/land50.bin'
export const BORDERS_URL = './data/borders50.bin'
/** State and province borders and names (scripts/gen-admin1.ts): fetched the first time the map zooms in (ADMIN1_ZOOM). */
export const ADMIN1_URL = './data/admin1.bin'
export const ADMIN1_NAMES_URL = './data/admin1-names.bin'

export interface GeoData {
  land: Paths
  borders: Paths
}

async function fetchBin(url: string): Promise<Uint8Array> {
  const res = await fetchWithTimeout(url, { timeoutMs: 20000 })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return new Uint8Array(await res.arrayBuffer())
}

let loading: Promise<GeoData> | null = null

/** Fetch and decode land and borders once. A failed load is retried on the next call. */
export function loadGeoData(): Promise<GeoData> {
  loading ??= (async () => {
    const t0 = performance.now()
    const [land, borders] = await Promise.all([fetchBin(LAND_URL), fetchBin(BORDERS_URL)])
    const data = { land: decodePaths(MAGIC_LAND, land), borders: decodePaths(MAGIC_BORDERS, borders) }
    log('map', `map data: ${land.length + borders.length} bytes in ${Math.round(performance.now() - t0)} ms`)
    return data
  })().catch((e) => {
    loading = null
    log('map', `map data failed: ${e instanceof Error ? e.message : String(e)}`, 'warn')
    throw e
  })
  return loading
}

/** Integer path point to world units. */
export function worldX(X: number): number {
  return (X / Q + 180) / 360
}
export function worldY(Y: number): number {
  return latToY(Y / Q)
}

export interface GeoPaths {
  /** Closed land rings, for filling with the even-odd rule. */
  fill: Path2D
  /** Land outlines, without the seam at the antimeridian and the clamped polar edge. */
  coast: Path2D
  borders: Path2D
}

const SEAM = 1e-4

/** Both ends on the antimeridian, or both clamped to the southern edge: not a real coast. */
export function isSeamSegment(x0: number, y0: number, x1: number, y1: number): boolean {
  if ((x0 <= SEAM && x1 <= SEAM) || (x0 >= 1 - SEAM && x1 >= 1 - SEAM)) return true
  return y0 >= 1 - SEAM && y1 >= 1 - SEAM
}

export function buildGeoPaths(data: GeoData): GeoPaths {
  const fill = new Path2D()
  const coast = new Path2D()
  for (const ring of data.land) {
    const n = ring.length / 2
    if (n < 3) continue
    const xs = new Float64Array(n)
    const ys = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      xs[i] = worldX(ring[i * 2]!)
      ys[i] = worldY(ring[i * 2 + 1]!)
    }
    fill.moveTo(xs[0]!, ys[0]!)
    for (let i = 1; i < n; i++) fill.lineTo(xs[i]!, ys[i]!)
    fill.closePath()
    let pen = false
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      if (isSeamSegment(xs[i]!, ys[i]!, xs[j]!, ys[j]!)) {
        pen = false
        continue
      }
      if (!pen) coast.moveTo(xs[i]!, ys[i]!)
      coast.lineTo(xs[j]!, ys[j]!)
      pen = true
    }
  }
  return { fill, coast, borders: linePath(data.borders) }
}

/** Open lines (borders) as one world-unit Path2D. */
export function linePath(lines: Paths): Path2D {
  const p = new Path2D()
  for (const line of lines) {
    const n = line.length / 2
    if (n < 2) continue
    p.moveTo(worldX(line[0]!), worldY(line[1]!))
    for (let i = 1; i < n; i++) p.lineTo(worldX(line[i * 2]!), worldY(line[i * 2 + 1]!))
  }
  return p
}

/** States and provinces: their borders as a Path2D and their names, most prominent first. */
export interface Admin1 {
  lines: Path2D
  names: Place[]
}

let admin1Loading: Promise<Admin1> | null = null

/** Fetch and decode the state and province data once. A failed load is retried on the next call. */
export function loadAdmin1(): Promise<Admin1> {
  admin1Loading ??= (async () => {
    const t0 = performance.now()
    const [l, n] = await Promise.all([fetchBin(ADMIN1_URL), fetchBin(ADMIN1_NAMES_URL)])
    const out = { lines: linePath(decodePaths(MAGIC_ADMIN1, l)), names: decodePlaces(n) }
    log('map', `states and provinces: ${l.length + n.length} bytes in ${Math.round(performance.now() - t0)} ms`)
    return out
  })().catch((e) => {
    admin1Loading = null
    log('map', `states and provinces failed: ${e instanceof Error ? e.message : String(e)}`, 'warn')
    throw e
  })
  return admin1Loading
}
