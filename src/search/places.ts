// Populated places (Natural Earth, data/places.bin): lazy load and accent-insensitive lookup for `near:<place>`.
import { decodePlaces, type Place } from '../discover/geobin'
import { fetchWithTimeout } from '../core/util'
import { log } from '../core/log'

export type { Place }

export interface LatLon {
  lat: number
  lon: number
}

/** Lower-case, accents and punctuation removed, single spaces: "São  Paulo" -> "sao paulo". */
export function normalizeName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/đ/g, 'd')
    .replace(/ł/g, 'l')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export interface PlaceIndex {
  /** Sorted by population, descending. */
  places: Place[]
  byName: Map<string, Place[]>
}

export function buildPlaceIndex(places: Place[]): PlaceIndex {
  const sorted = places.slice().sort((a, b) => b.pop - a.pop)
  const byName = new Map<string, Place[]>()
  for (const p of sorted) {
    const k = normalizeName(p.name)
    if (!k) continue
    const l = byName.get(k)
    if (l) l.push(p)
    else byName.set(k, [p])
  }
  return { places: sorted, byName }
}

/** "lat,lon" or "lat lon" within range, else null. */
export function parseLatLon(s: string): LatLon | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(s)
  if (!m) return null
  const lat = Number(m[1])
  const lon = Number(m[2])
  if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null
  return { lat, lon }
}

/**
 * Find a place by name. Exact name match wins over prefix match; ties go to the higher population.
 * "Paris, France" (or "Paris France") narrows by country when several places share the name.
 */
export function findPlace(index: PlaceIndex, query: string): Place | null {
  const comma = query.indexOf(',')
  const namePart = normalizeName(comma >= 0 ? query.slice(0, comma) : query)
  const countryPart = comma >= 0 ? normalizeName(query.slice(comma + 1)) : ''
  if (!namePart) return null

  const pick = (list: Place[]): Place | null => {
    if (!countryPart) return list[0] ?? null
    return list.find((p) => normalizeName(p.country).startsWith(countryPart)) ?? null
  }

  const exact = index.byName.get(namePart)
  if (exact) {
    const hit = pick(exact)
    if (hit) return hit
  }
  // "paris france" without a comma: try to split off a country suffix.
  if (!countryPart && namePart.includes(' ')) {
    const words = namePart.split(' ')
    for (let cut = words.length - 1; cut >= 1; cut--) {
      const list = index.byName.get(words.slice(0, cut).join(' '))
      const c = words.slice(cut).join(' ')
      const hit = list?.find((p) => normalizeName(p.country).startsWith(c))
      if (hit) return hit
    }
  }
  // Prefix match: the most populous place whose name starts with the query.
  let best: Place | null = null
  for (const p of index.places) {
    if (!normalizeName(p.name).startsWith(namePart)) continue
    if (countryPart && !normalizeName(p.country).startsWith(countryPart)) continue
    if (!best || p.pop > best.pop) best = p
  }
  return best
}

// ---------- lazy load ----------

export const PLACES_URL = './data/places.bin'

let loading: Promise<PlaceIndex> | null = null
let loaded: PlaceIndex | null = null

/** The index if it has loaded already. */
export function placesIfLoaded(): PlaceIndex | null {
  return loaded
}

/** Fetch and index data/places.bin once. A failed load is retried on the next call. */
export function loadPlaces(): Promise<PlaceIndex> {
  loading ??= (async () => {
    const t0 = performance.now()
    const res = await fetchWithTimeout(PLACES_URL, { timeoutMs: 15000 })
    if (!res.ok) throw new Error(`places.bin: HTTP ${res.status}`)
    const idx = buildPlaceIndex(decodePlaces(new Uint8Array(await res.arrayBuffer())))
    loaded = idx
    log('map', `places: ${idx.places.length} in ${Math.round(performance.now() - t0)} ms`)
    return idx
  })().catch((e) => {
    loading = null
    log('map', `places failed: ${e instanceof Error ? e.message : String(e)}`, 'warn')
    throw e
  })
  return loading
}

/** Test hook. */
export function setPlacesForTest(places: Place[] | null): void {
  loaded = places ? buildPlaceIndex(places) : null
  loading = loaded ? Promise.resolve(loaded) : null
}

/** Resolve a place name or "lat,lon" to coordinates. Null when unknown or the data cannot load. */
export async function resolvePlace(text: string): Promise<(LatLon & { label: string }) | null> {
  const pt = parseLatLon(text)
  if (pt) return { ...pt, label: `${pt.lat.toFixed(2)}, ${pt.lon.toFixed(2)}` }
  try {
    const p = findPlace(await loadPlaces(), text)
    return p ? { lat: p.lat, lon: p.lon, label: p.country ? `${p.name}, ${p.country}` : p.name } : null
  } catch {
    return null
  }
}
