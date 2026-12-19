// An approximate point for a Station that has a country but no coordinates (Radio Browser leaves `geo_lat`/`geo_long`
// empty for many). The data is what the map already loads: the populated places (Natural Earth, data/places.bin), where
// each country has its capital flagged. The point is the Station's city when its `state` names a place in its country
// (Radio Browser's `state` is often the city), else that capital (else the country's most populous place). An exact `geo`
// always wins; this is only the fallback, and the map says `approx.` wherever it shows one.
import type { Station } from '../../core/types'
import { normalizeName } from '../../search/placeIndex'
import type { Place } from '../geobin'

export interface ApproxPoint {
  lat: number
  lon: number
  /** The country as the places index names it: "Netherlands". */
  country: string
  /** The place the point stands for, when it is a city: "Hamburg, Germany". The label shows it instead of the country. */
  place?: string
}

/** The muted tail of a map label for an approximate location. */
export const APPROX_TAIL = ' · approx.'

/**
 * Names that differ between Radio Browser or the browser's region names and Natural Earth's, normalised on both sides.
 * Only the sovereign states and the few territories that carry their own country code on radio stations.
 */
const ALIASES: Readonly<Record<string, string>> = {
  'united states': 'united states of america',
  'u s': 'united states of america',
  'russian federation': 'russia',
  turkiye: 'turkey',
  'czech republic': 'czechia',
  'cote d ivoire': 'ivory coast',
  'timor leste': 'east timor',
  'cabo verde': 'cape verde',
  'palestinian territories': 'palestine',
  'state of palestine': 'palestine',
  'federated states of micronesia': 'micronesia',
  'vatican city': 'vatican',
  'holy see': 'vatican',
  'saint vincent and grenadines': 'saint vincent and the grenadines',
  'u s virgin islands': 'united states virgin islands',
  'korea republic of': 'south korea',
  'republic of korea': 'south korea',
  'dem people s republic of korea': 'north korea',
  'republic of moldova': 'moldova',
  'viet nam': 'vietnam',
  'lao people s democratic republic': 'laos',
  'syrian arab republic': 'syria',
  'iran islamic republic of': 'iran',
  'tanzania united republic of': 'tanzania',
  'bolivia plurinational state of': 'bolivia',
  'venezuela bolivarian republic of': 'venezuela',
  'brunei darussalam': 'brunei',
  swaziland: 'eswatini',
  macedonia: 'north macedonia',
  'myanmar burma': 'myanmar',
  burma: 'myanmar',
  'democratic republic of the congo': 'congo kinshasa',
  'republic of the congo': 'congo brazzaville',
  'hong kong sar china': 'hong kong',
  'macao sar china': 'macau',
  macao: 'macau',
}

/** "The Netherlands" -> "netherlands", "Côte d’Ivoire" -> "cote d ivoire", "St. Lucia" -> "saint lucia". */
export function countryKey(name: string): string {
  const k = normalizeName(name.replace(/\((.*?)\)/g, ' $1 ').replace(/&/g, ' and '))
    .replace(/\bst\b/g, 'saint')
    .replace(/ s a r$/, '')
    .replace(/^the /, '')
    .trim()
  return ALIASES[k] ?? k
}

/** Country (by key) -> its anchor: the capital, else the most populous place. The biggest capital when several are flagged. */
export function buildCountryAnchors(places: readonly Place[]): Map<string, ApproxPoint> {
  const best = new Map<string, { p: Place; rank: number }>()
  for (const p of places) {
    if (!p.country) continue
    const k = countryKey(p.country)
    // A flagged capital always outranks an unflagged place; population breaks ties.
    const rank = (p.capital ? 1e12 : 0) + p.pop
    const cur = best.get(k)
    if (!cur || rank > cur.rank) best.set(k, { p, rank })
  }
  const out = new Map<string, ApproxPoint>()
  for (const [k, { p }] of best) out.set(k, { lat: p.lat, lon: p.lon, country: p.country })
  return out
}

let regionNames: Intl.DisplayNames | null | undefined

/** English country name for an ISO alpha-2 code ("NL" -> "Netherlands"), or '' when the browser cannot say. */
function regionName(code: string): string {
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
    } catch {
      regionNames = null
    }
  }
  try {
    const n = regionNames?.of(code.toUpperCase())
    return n && n.toUpperCase() !== code.toUpperCase() ? n : ''
  } catch {
    return ''
  }
}

/** The keys a Station's country is known by: the browser's name for its code, then the name Radio Browser gave. */
function countryKeysOf(st: Pick<Station, 'countrycode' | 'country'>): string[] {
  const code = st.countrycode?.trim() ?? ''
  return [code.length === 2 ? regionName(code) : '', st.country?.trim() ?? ''].filter(Boolean).map(countryKey)
}

/**
 * The Station's city: its `state` found among the places (by name, `byName` from buildPlaceIndex) in its own country, the
 * most populous when several match. Null when it is not a known place or the Station has no country.
 */
export function cityFor(byName: ReadonlyMap<string, readonly Place[]>, st: Pick<Station, 'state' | 'countrycode' | 'country'>): ApproxPoint | null {
  const name = normalizeName(st.state?.trim() ?? '')
  const want = countryKeysOf(st)
  if (!name || want.length === 0) return null
  const p = byName.get(name)?.find((x) => want.includes(countryKey(x.country)))
  return p ? { lat: p.lat, lon: p.lon, country: p.country, place: `${p.name}, ${p.country}` } : null
}

/**
 * The approximate point for a Station that has a country code (or only a country name), else null. Looks the country up
 * by the browser's name for the code first, then by the name Radio Browser gave.
 */
export function approxFor(anchors: ReadonlyMap<string, ApproxPoint>, st: Pick<Station, 'countrycode' | 'country'>): ApproxPoint | null {
  for (const k of countryKeysOf(st)) {
    const hit = anchors.get(k)
    if (hit) return hit
  }
  return null
}

/** Where to draw a Station: its exact coordinates when it has them, else its city (with `cities`), else its country's point. */
export function stationPoint(
  anchors: ReadonlyMap<string, ApproxPoint> | null,
  st: Pick<Station, 'geo' | 'state' | 'countrycode' | 'country'>,
  cities?: ReadonlyMap<string, readonly Place[]> | null,
): { lat: number; lon: number; approx: boolean; country?: string; place?: string } | null {
  if (st.geo) return { lat: st.geo.lat, lon: st.geo.lon, approx: false }
  if (!anchors || (!st.countrycode && !st.country)) return null
  const a = (cities && cityFor(cities, st)) || approxFor(anchors, st)
  return a ? { lat: a.lat, lon: a.lon, approx: true, country: a.country, ...(a.place ? { place: a.place } : {}) } : null
}
