// Generates public/data/admin1.bin (state and province borders) and public/data/admin1-names.bin (their names) for the Discover
// map, zoomed in (user, 2026-12-19: "at least so I could see different states and provinces").
// Source: Natural Earth (public domain): 10m admin-1 boundary lines, and the 10m admin-1 states and provinces for each one's
// label point and `min_label` (the map zoom from which it is usually named: Bayern 6.6, California 3.5, Moray 10).
// Run: bun scripts/gen-admin1.ts            (downloads)
//      NE_DIR=/path/to/geojson bun scripts/gen-admin1.ts   (uses local copies)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MAGIC_ADMIN1, Q, encodePaths, encodePlaces, simplify, type Paths, type Place } from '../src/discover/geobin'

const BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'
const LINES = 'ne_10m_admin_1_states_provinces_lines.geojson'
const LABELS = 'ne_10m_admin_1_states_provinces.geojson'
/** Simplification tolerance in 1/100 degree units: 2 = 0.02 degrees, about 2 km; these lines are drawn only zoomed in. */
const EPS = Number(process.env.EPS ?? 2)

interface Feature {
  geometry: { type: string; coordinates: unknown } | null
  properties: Record<string, unknown>
}
type Pt = [number, number]

async function load(name: string): Promise<Feature[]> {
  const dir = process.env.NE_DIR
  const text = dir ? readFileSync(join(dir, name), 'utf8') : await (await fetch(BASE + name)).text()
  return (JSON.parse(text) as { features: Feature[] }).features
}

function quant(line: Pt[]): Int32Array {
  const out: number[] = []
  let lx = NaN
  let ly = NaN
  for (const [lon, lat] of line) {
    const x = Math.round(lon * Q)
    const y = Math.round(lat * Q)
    if (x === lx && y === ly) continue
    out.push(x, y)
    lx = x
    ly = y
  }
  return simplify(Int32Array.from(out), EPS)
}

function lines(features: Feature[]): Paths {
  const out: Paths = []
  const add = (l: Pt[]) => {
    const p = quant(l)
    if (p.length >= 4) out.push(p)
  }
  for (const f of features) {
    const g = f.geometry
    if (!g) continue
    if (g.type === 'LineString') add(g.coordinates as Pt[])
    else if (g.type === 'MultiLineString') for (const l of g.coordinates as Pt[][]) add(l)
  }
  return out
}

/**
 * One name per state or province, at its label point. `pop` carries `min_label` as 150 - 10 × min_label (Natural Earth's zoom
 * from which the region is named), so the places file keeps them most prominent first and the map can stop at the zoom it is at.
 */
function names(features: Feature[]): Place[] {
  const out: Place[] = []
  for (const f of features) {
    const pr = f.properties
    const name = String(pr.name_en || pr.name || '').trim()
    const lat = Number(pr.latitude)
    const lon = Number(pr.longitude)
    const minLabel = Number(pr.min_label)
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(minLabel)) continue
    out.push({ name, lat: Math.round(lat * Q) / Q, lon: Math.round(lon * Q) / Q, pop: Math.max(0, Math.round(150 - minLabel * 10)), country: String(pr.admin ?? ''), capital: false })
  }
  return out
}

const outDir = fileURLToPath(new URL('../public/data/', import.meta.url))
mkdirSync(outDir, { recursive: true })
const [l, n] = await Promise.all([load(LINES), load(LABELS)])
for (const [name, bytes] of [
  ['admin1.bin', encodePaths(MAGIC_ADMIN1, lines(l))],
  ['admin1-names.bin', encodePlaces(names(n))],
] as const) {
  writeFileSync(join(outDir, name), bytes)
  console.log(`${name}: ${bytes.length} bytes (${(bytes.length / 1024).toFixed(1)} KB)`)
}
