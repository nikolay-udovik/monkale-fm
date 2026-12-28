// Generates public/data/density.bin: how many Radio Browser Stations sit in each 0.5° cell of the world (src/discover/map/density.ts),
// and public/data/regions.json: the Stations without coordinates, by city or by country (src/discover/map/regions.ts).
// `task density` runs it, and `task release` before every build, so each release maps the directory as it was that day.
// The whole directory comes down once (tens of MB of JSON); only the counts go into the file (tens of KB).
// Run: bun scripts/gen-density.ts
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodePlaces } from '../src/discover/geobin'
import { buildCountryAnchors } from '../src/discover/map/approx'
import { binStations, encodeDensity } from '../src/discover/map/density'
import { buildRegions } from '../src/discover/map/regions'
import { buildPlaceIndex } from '../src/search/placeIndex'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const SERVERS = ['de1', 'fi1', 'nl1', 'at1', 'de2'].map((s) => `https://${s}.api.radio-browser.info`)
const PAGE = 20_000
// A generic client name: nothing about whoever runs the release.
const HEADERS = { 'User-Agent': 'MonkaleFM-density/1', Accept: 'application/json' }

async function page(offset: number): Promise<unknown[]> {
  let last: unknown
  for (const base of SERVERS) {
    try {
      const res = await fetch(`${base}/json/stations/search?hidebroken=true&order=stationuuid&limit=${PAGE}&offset=${offset}`, { headers: HEADERS, signal: AbortSignal.timeout(120_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as unknown
      if (!Array.isArray(data)) throw new Error('not a list')
      return data
    } catch (e) {
      last = e
      console.warn(`density: ${base} offset ${offset}: ${String(e)}`)
    }
  }
  throw new Error(`density: no server answered (${String(last)})`)
}

const raw: unknown[] = []
for (let offset = 0; ; offset += PAGE) {
  const p = await page(offset)
  raw.push(...p)
  if (p.length < PAGE) break
}
// Only what placing a Station needs: its coordinates, `state` (often the city), country and country code. The app's own
// normaliser is not imported: it pulls in the browser-only store.
type Placed = { geo?: { lat: number; lon: number }; state?: string; country?: string; countrycode?: string }
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : undefined)
const stations: Placed[] = raw.map((r) => {
  const o = (r ?? {}) as Record<string, unknown>
  const lat = Number(o.geo_lat)
  const lon = Number(o.geo_long)
  const geo = o.geo_lat != null && o.geo_long != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0) ? { lat, lon } : undefined
  return { geo, state: text(o.state), country: text(o.country), countrycode: text(o.countrycode) }
})
const places = decodePlaces(new Uint8Array(readFileSync(join(ROOT, 'public/data/places.bin'))))
const anchors = buildCountryAnchors(places)
const byName = buildPlaceIndex(places).byName
const cells = binStations(stations, anchors, byName)
const regions = buildRegions(stations, anchors, byName)
const regionsJson = JSON.stringify(regions)
writeFileSync(join(ROOT, 'public/data/regions.json'), regionsJson)
const byCity = regions.filter((r) => r[1]).reduce((n, r) => n + r[4], 0)
const byCountry = regions.filter((r) => !r[1]).reduce((n, r) => n + r[4], 0)
console.log(`regions: ${regions.length} groups, ${byCity} Stations without coordinates at a known city, ${byCountry} by country only; ${regionsJson.length} bytes`)
const bin = encodeDensity(cells)
writeFileSync(join(ROOT, 'public/data/density.bin'), bin)
const exact = cells.reduce((n, c) => n + c.exact, 0)
const approx = cells.reduce((n, c) => n + c.approx, 0)
console.log(`density: ${stations.length} Stations, ${exact} with coordinates, ${approx} by city or country, ${stations.length - exact - approx} without a place; ${cells.length} cells, ${bin.length} bytes`)
