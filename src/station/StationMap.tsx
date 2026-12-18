// The Station's own place on a small map (Settings → Appearance → Station map). It uses the land, borders and places the
// Discover map already loads (same files, no other request) and the same renderer. Nothing about the Listener is shown.
// A click opens the big map on Discover, centred on the Station.
import { useEffect, useRef } from 'preact/hooks'
import { nowPlaying, palette } from '../core/store'
import type { Station } from '../core/types'
import { draw } from '../discover/map/render'
import { syncCanvas } from '../discover/map/pointer'
import { subsolarPoint } from '../discover/map/sun'
import { ensureMapData, geoPaths, mapView, moveTo, placeList } from '../discover/map/state'
import { focusMap } from '../ui/actions'

/** Zoom of the small map: a region around the Station, with its nearest towns. */
export const STATION_MAP_ZOOM = 8
/** Zoom the big map opens at, at least. */
const BIG_MAP_ZOOM = 6

/** Discover's map, centred on the Station (`m` then fly). Only a Station with coordinates. */
export function showOnMap(st: Station): boolean {
  if (!st.geo) return false
  focusMap()
  moveTo({ zoom: Math.max(mapView.peek().zoom, BIG_MAP_ZOOM), lat: st.geo.lat, lon: st.geo.lon })
  return true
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
  useEffect(() => {
    const wrap = wrapRef.current
    const cv = cvRef.current
    if (!wrap || !cv || !st.geo) return
    const geo = st.geo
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
        view: { zoom: STATION_MAP_ZOOM, lat: geo.lat, lon: geo.lon },
        pal,
        sun: subsolarPoint(new Date()),
        paths,
        places,
        layers: { results: [], near: [], favorites: [], listeners: [], playing: playing ? st : null, selected: st, hover: null },
      })
    }
    render()
    const ro = new ResizeObserver(render)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [st.uuid, st.geo?.lat, st.geo?.lon, paths, places, pal, playing])
  if (!st.geo) return null
  return (
    <button class="st-map" ref={wrapRef} onClick={() => showOnMap(st)} title="open the big map on Discover" aria-label={`${st.name.trim()} on the map. Opens the big map`}>
      <canvas ref={cvRef} aria-hidden="true" />
    </button>
  )
}
