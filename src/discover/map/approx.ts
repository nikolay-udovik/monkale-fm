// An approximate point for a Station that has a country but no coordinates (Radio Browser leaves `geo_lat`/`geo_long`
// empty for many). The data is what the map already loads: the populated places (Natural Earth, data/places.bin), where
// each country has its capital flagged. The point is that capital (else the country's most populous place). An exact
// `geo` always wins; this is only the fallback, and the map says `approx.` wherever it shows one.
import type { Station } from '../../core/types'
import { normalizeName } from '../../search/places'
import type { Place } from '../geobin'

export interface ApproxPoint {
  lat: number
  lon: number
  /** The country as the places index names it: "Netherlands". */
  country: string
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

/**
 * The approximate point for a Station that has a country code (or only a country name), else null. Looks the country up
 * by the browser's name for the code first, then by the name Radio Browser gave.
 */
export function approxFor(anchors: ReadonlyMap<string, ApproxPoint>, st: Pick<Station, 'countrycode' | 'country'>): ApproxPoint | null {
  const code = st.countrycode?.trim() ?? ''
  const names = [code.length === 2 ? regionName(code) : '', st.country?.trim() ?? ''].filter(Boolean)
  for (const n of names) {
    const hit = anchors.get(countryKey(n))
    if (hit) return hit
  }
  return null
}

/** Where to draw a Station: its exact coordinates when it has them, else the approximate point for its country. */
export function stationPoint(
  anchors: ReadonlyMap<string, ApproxPoint> | null,
  st: Pick<Station, 'geo' | 'countrycode' | 'country'>,
): { lat: number; lon: number; approx: boolean; country?: string } | null {
  if (st.geo) return { lat: st.geo.lat, lon: st.geo.lon, approx: false }
  if (!anchors || (!st.countrycode && !st.country)) return null
  const a = approxFor(anchors, st)
  return a ? { lat: a.lat, lon: a.lon, approx: true, country: a.country } : null
}
