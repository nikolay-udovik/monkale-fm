// The Station's own place on a small map (Settings → Appearance → Station map). It uses the land, borders and places the
// Discover map already loads (same files, no other request) and the same renderer. Nothing about the Listener is shown.
// A Station without coordinates is placed at its city (Radio Browser's `state` is often one), else at its country, and the
// map says `approx.` (user, 2026-12-18). A click opens the big map on Discover there.
import { useEffect, useRef } from 'preact/hooks'
import { nowPlaying, palette } from '../core/store'
import type { Station } from '../core/types'
import { draw } from '../discover/map/render'
import { syncCanvas } from '../discover/map/pointer'
import { subsolarPoint } from '../discover/map/sun'
import { ensureMapData, geoPaths, mapView, moveTo, placeList } from '../discover/map/state'
import { focusMap } from '../ui/actions'
import { normalizeName, placesIfLoaded } from '../search/places'
import type { Place } from '../discover/geobin'
import { APPROX_TAIL, approxFor, buildCountryAnchors, countryKey, type ApproxPoint } from '../discover/map/approx'

/** Zoom of the small map: a region around the Station (or its city), with the nearest towns. */
export const STATION_MAP_ZOOM = 48
/** Only the country is known: the whole country in view. */
export const COUNTRY_MAP_ZOOM = 20
/** Zoom the big map opens at, at least. */
const BIG_MAP_ZOOM = 6

export interface Spot {
  lat: number
  lon: number
  zoom: number
  /** `exact`: Radio Browser's coordinates; `city`: its `state` found as a place in its country; `country`: the capital. */
  kind: 'exact' | 'city' | 'country'
}

let anchorsFor: readonly Place[] | null = null
let anchors: Map<string, ApproxPoint> | null = null

/** Where the Station is, as well as can be told: its coordinates, else its city, else its country. Null when unknown. Pure but for a cache. */
export function stationSpot(st: Pick<Station, 'geo' | 'state' | 'country' | 'countrycode'>, places: readonly Place[] | null): Spot | null {
  if (st.geo) return { lat: st.geo.lat, lon: st.geo.lon, zoom: STATION_MAP_ZOOM, kind: 'exact' }
  if (!places) return null
  const idx = placesIfLoaded()
  const city = st.state?.trim()
  if (idx && city) {
    const want = [st.country, st.countrycode].filter((x): x is string => !!x).map(countryKey)
    const hit = idx.byName.get(normalizeName(city))?.find((p) => want.length === 0 || want.includes(countryKey(p.country)))
    if (hit) return { lat: hit.lat, lon: hit.lon, zoom: STATION_MAP_ZOOM, kind: 'city' }
  }
  if (anchorsFor !== places) {
    anchorsFor = places
    anchors = buildCountryAnchors(places)
  }
  const a = anchors && approxFor(anchors, st)
  return a ? { lat: a.lat, lon: a.lon, zoom: COUNTRY_MAP_ZOOM, kind: 'country' } : null
}

/** A map can be shown: coordinates, or at least a country to place it by. */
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

/** The map box's title: `Map · Rheinland-Pfalz, Germany · approx.` */
export function mapTitle(st: Pick<Station, 'state' | 'country' | 'name'>, spot: Spot | null): string {
  const where = [st.state, st.country].filter((x) => x && x.trim()).join(', ') || st.name.trim()
  return `Map · ${where}${spot && spot.kind !== 'exact' ? APPROX_TAIL : ''}`
}

export function StationMap(props: { station: Station }) {
  const st = props.station
  const wrapRef = useRef<HTMLButtonElement>(null)
  const cvRef = useRef<HTMLCanvasElement>(null)
  useEffect(ensureMapData, [])
  // Signals read here make the component redraw when they change (data loaded, theme, playing).
  const paths = geoPaths.value
  const places = placeList.value
  const pal = palette.value
  const playing = nowPlaying.value.station?.uuid === st.uuid
  const spot = stationSpot(st, places)
  useEffect(() => {
    const wrap = wrapRef.current
    const cv = cvRef.current
    if (!wrap || !cv || !spot) return
    const render = () => {
      const r = wrap.getBoundingClientRect()
      const w = Math.max(80, Math.floor(r.width))
      const h = Math.max(80, Math.floor(r.height))
      const dpr = window.devicePixelRatio || 1
      syncCanvas(cv, w, h, dpr)
      const ctx = cv.getContext('2d')
      if (!ctx) return
      draw({
        ctx,
        w,
        h,
        dpr,
        view: { zoom: spot.zoom, lat: spot.lat, lon: spot.lon },
        pal,
        sun: subsolarPoint(new Date()),
        paths,
        places,
        // Without coordinates the marker is drawn at the approximate point (`○`, the label ends in `approx.`).
        layers: {
          results: [],
          near: [],
          favorites: [],
          listeners: [],
          playing: playing ? st : null,
          selected: st,
          hover: null,
          approx: spot.kind === 'exact' ? undefined : new Map([[st.uuid, { lat: spot.lat, lon: spot.lon, country: st.country ?? '' }]]),
        },
      })
    }
    render()
    const ro = new ResizeObserver(render)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [st.uuid, spot?.lat, spot?.lon, spot?.zoom, paths, places, pal, playing])
  if (!spot) return null
  return (
    <button class="st-map" ref={wrapRef} onClick={() => showOnMap(st)} title="open the big map on Discover" aria-label={`${st.name.trim()} on the map. Opens the big map`}>
      <canvas ref={cvRef} aria-hidden="true" />
    </button>
  )
}
