// Generates public/data/{land50,borders50,places}.bin for the Discover map.
// Source: Natural Earth (public domain): 50m land, 50m admin-0 boundary lines (land), 10m populated places (simple).
// Run: bun scripts/gen-geo.ts            (downloads)
//      NE_DIR=/path/to/geojson bun scripts/gen-geo.ts   (uses local copies of the three files)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MAGIC_BORDERS,
  MAGIC_LAND,
  Q,
  encodePaths,
  encodePlaces,
  simplify,
  type Paths,
  type Place,
} from '../src/discover/geobin'

const BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'
const FILES = {
  land: 'ne_50m_land.geojson',
  borders: 'ne_50m_admin_0_boundary_lines_land.geojson',
  places: 'ne_10m_populated_places_simple.geojson',
} as const
/** Simplification tolerance in 1/100 degree units (0.8 = 0.008 degrees, under 1 km). */
const EPS = 0.8

interface Feature {
  geometry: { type: string; coordinates: unknown } | null
  properties: Record<string, unknown>
}

async function load(name: string): Promise<Feature[]> {
  const dir = process.env.NE_DIR
  const text = dir ? readFileSync(join(dir, name), 'utf8') : await (await fetch(BASE + name)).text()
  return (JSON.parse(text) as { features: Feature[] }).features
}

type Pt = [number, number]

function quant(line: Pt[], dropClosing: boolean): Int32Array {
  const pts = dropClosing && line.length > 1 && line[0]![0] === line.at(-1)![0] && line[0]![1] === line.at(-1)![1] ? line.slice(0, -1) : line
  const out: number[] = []
  let lx = NaN
  let ly = NaN
  for (const [lon, lat] of pts) {
    const x = Math.round(lon * Q)
    const y = Math.round(lat * Q)
    if (x === lx && y === ly) continue
    out.push(x, y)
    lx = x
    ly = y
  }
  return simplify(Int32Array.from(out), EPS)
}

function collect(features: Feature[], closed: boolean): Paths {
  const out: Paths = []
  const add = (line: Pt[]) => {
    const p = quant(line, closed)
    if (p.length >= (closed ? 6 : 4)) out.push(p)
  }
  for (const f of features) {
    const g = f.geometry
    if (!g) continue
    switch (g.type) {
      case 'Polygon':
        for (const ring of g.coordinates as Pt[][]) add(ring)
        break
      case 'MultiPolygon':
        for (const poly of g.coordinates as Pt[][][]) for (const ring of poly) add(ring)
        break
      case 'LineString':
        add(g.coordinates as Pt[])
        break
      case 'MultiLineString':
        for (const line of g.coordinates as Pt[][]) add(line)
        break
    }
  }
  return out
}

function places(features: Feature[]): Place[] {
  const out: Place[] = []
  for (const f of features) {
    const p = f.properties
    const g = f.geometry
    if (!g || g.type !== 'Point') continue
    const [lon, lat] = g.coordinates as Pt
    const name = String(p.name ?? p.nameascii ?? '').trim()
    if (!name) continue
    const pop = Math.max(Number(p.pop_max) || 0, Number(p.pop_min) || 0, 0)
    out.push({
      name,
      lat: Math.round(lat * Q) / Q,
      lon: Math.round(lon * Q) / Q,
      pop,
      country: String(p.adm0name ?? ''),
      capital: Number(p.adm0cap) === 1,
    })
  }
  return out
}

async function main() {
  const outDir = fileURLToPath(new URL('../public/data/', import.meta.url))
  mkdirSync(outDir, { recursive: true })
  const [land, borders, pl] = await Promise.all([load(FILES.land), load(FILES.borders), load(FILES.places)])
  const outputs: [string, Uint8Array][] = [
    ['land50.bin', encodePaths(MAGIC_LAND, collect(land, true))],
    ['borders50.bin', encodePaths(MAGIC_BORDERS, collect(borders, false))],
    ['places.bin', encodePlaces(places(pl))],
  ]
  let total = 0
  for (const [name, bytes] of outputs) {
    writeFileSync(join(outDir, name), bytes)
    total += bytes.length
    console.log(`${name}: ${bytes.length} bytes (${(bytes.length / 1024).toFixed(1)} KB)`)
  }
  console.log(`total: ${total} bytes (${(total / 1024).toFixed(1)} KB)`)
}

await main()
