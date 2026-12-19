// The Station on Discover's big map (`m`, the Map button). A Station without coordinates is placed at its city (Radio
// Browser's `state` is often one), else at its country, with the places the map already loads (user, 2026-12-18).
// Now playing has no small map of its own (user, 2026-12-19).
import type { Station } from '../core/types'
import { mapView, moveTo, placeList } from '../discover/map/state'
import { focusMap } from '../ui/actions'
import { normalizeName, placesIfLoaded } from '../search/places'
import type { Place } from '../discover/geobin'
import { approxFor, buildCountryAnchors, countryKey, type ApproxPoint } from '../discover/map/approx'

/** Only the country is known: the whole country in view. */
export const COUNTRY_MAP_ZOOM = 20
/** Zoom the big map opens at, at least. */
const BIG_MAP_ZOOM = 6

export interface Spot {
  lat: number
  lon: number
  /** `exact`: Radio Browser's coordinates; `city`: its `state` found as a place in its country; `country`: the capital. */
  kind: 'exact' | 'city' | 'country'
}

let anchorsFor: readonly Place[] | null = null
let anchors: Map<string, ApproxPoint> | null = null

/** Where the Station is, as well as can be told: its coordinates, else its city, else its country. Null when unknown. Pure but for a cache. */
export function stationSpot(st: Pick<Station, 'geo' | 'state' | 'country' | 'countrycode'>, places: readonly Place[] | null): Spot | null {
  if (st.geo) return { lat: st.geo.lat, lon: st.geo.lon, kind: 'exact' }
  if (!places) return null
  const idx = placesIfLoaded()
  const city = st.state?.trim()
  if (idx && city) {
    const want = [st.country, st.countrycode].filter((x): x is string => !!x).map(countryKey)
    const hit = idx.byName.get(normalizeName(city))?.find((p) => want.length === 0 || want.includes(countryKey(p.country)))
    if (hit) return { lat: hit.lat, lon: hit.lon, kind: 'city' }
  }
  if (anchorsFor !== places) {
    anchorsFor = places
    anchors = buildCountryAnchors(places)
  }
  const a = anchors && approxFor(anchors, st)
  return a ? { lat: a.lat, lon: a.lon, kind: 'country' } : null
}

/** The Station can be found on the map: coordinates, or at least a country to place it by. */
export function hasSpot(st: Pick<Station, 'geo' | 'country' | 'countrycode'>): boolean {
  return !!(st.geo || st.country || st.countrycode)
}

/** Discover's map, centred on the Station (`m`), or on its city or country when it has no coordinates. */
export function showOnMap(st: Station): boolean {
  const spot = stationSpot(st, placeList.peek())
  if (!spot) return false
  focusMap()
  moveTo({ zoom: Math.max(mapView.peek().zoom, spot.kind === 'country' ? COUNTRY_MAP_ZOOM : BIG_MAP_ZOOM), lat: spot.lat, lon: spot.lon })
  return true
}
