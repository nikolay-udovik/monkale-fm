// Now playing → Map: where the Station is, in place of its cover and details (user, 2026-12-19: "I was listening to a
// Ukrainian Station and wanted to see where it is"). It uses the land, borders and places the Discover map loads (same
// files, no other request) and the same renderer. Nothing about the Listener is shown. Without coordinates the Station is
// placed at its city (Radio Browser's `state` is often one), else at its country, and the title says `approx.`.
// A plain picture: no click, so no hover colour (a button here turned the whole map white on hover).
import { useEffect, useRef } from 'preact/hooks'
import { nowPlaying, palette } from '../core/store'
import type { Station } from '../core/types'
import { draw } from '../discover/map/render'
import { syncCanvas } from '../discover/map/pointer'
import { subsolarPoint } from '../discover/map/sun'
import { ensureMapData, geoPaths, placeList, stationSpot } from '../discover/map/state'
import { APPROX_TAIL } from '../discover/map/approx'
import { Box, CloseX } from '../ui/kit'
import { stationMapOpen } from './state'

/** A region around the Station or its city, with the nearest towns. */
export const STATION_MAP_ZOOM = 48
/** Only its country is known: the whole country in view. */
export const COUNTRY_MAP_ZOOM = 20

/** The map box's title: `Map · Hamburg, Germany · approx.`, `Map · Kyiv, Ukraine`. */
export function mapTitle(st: Pick<Station, 'state' | 'country' | 'name'>, spot: ReturnType<typeof stationSpot>): string {
  const where = spot?.place ?? ([st.state, st.country].filter((x) => x && x.trim()).join(', ') || st.name.trim())
  return `Map · ${where}${spot?.approx ? APPROX_TAIL : ''}`
}

export function StationMap(props: { station: Station }) {
  const st = props.station
  const wrapRef = useRef<HTMLDivElement>(null)
  const cvRef = useRef<HTMLCanvasElement>(null)
  useEffect(ensureMapData, [])
  // Signals read here make the map redraw when they change (data loaded, theme, playing).
  const paths = geoPaths.value
  const places = placeList.value
  const pal = palette.value
  const playing = nowPlaying.value.station?.uuid === st.uuid
  const spot = stationSpot(st)
  const zoom = spot && spot.approx && !spot.place ? COUNTRY_MAP_ZOOM : STATION_MAP_ZOOM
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
        view: { zoom, lat: spot.lat, lon: spot.lon },
        pal,
        sun: subsolarPoint(new Date()),
        paths,
        places,
        layers: {
          results: [],
          near: [],
          favorites: [],
          listeners: [],
          playing: playing ? st : null,
          selected: st,
          hover: null,
          approx: spot.approx ? new Map([[st.uuid, { lat: spot.lat, lon: spot.lon, country: spot.country ?? '', ...(spot.place ? { place: spot.place } : {}) }]]) : undefined,
        },
      })
    }
    render()
    const ro = new ResizeObserver(render)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [st.uuid, spot?.lat, spot?.lon, zoom, paths, places, pal, playing])
  return (
    <Box
      class="st-mapbox"
      title={mapTitle(st, spot)}
      right={
        <CloseX onClick={() => (stationMapOpen.value = false)} title="back to the cover and details (m, Esc)" />
      }
    >
      {spot ? (
        <div class="st-map" ref={wrapRef}>
          <canvas ref={cvRef} aria-label={`${st.name.trim()} on the map`} role="img" />
        </div>
      ) : (
        <div class="st-map st-map--wait tone-muted">loading the map…</div>
      )}
    </Box>
  )
}
