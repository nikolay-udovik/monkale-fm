// The Discover map: a canvas plus DOM overlays. Redraws only on change (view, data, layers, palette) and on a
// minute tick for day/night. Nothing blinks or pulses (spec §18.7); zoom and pan redraw instantly.
import { effect } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import { favorites, nowPlaying, palette, results } from '../../core/store'
import { flagEmoji } from '../../core/flags'
import type { Station } from '../../core/types'
import { playStation } from '../../audio'
import { Icon } from '../../ui/Icon'
import { WinKey } from '../../ui/kit'
import { toggleFavorite } from '../../ui/actions'
import { favGlyph } from '../../ui/glyphs'
import { isDoubleTap, isTap, pinchStep, type Pt, type TapAt, TAP_SLOP } from '../../ui/gestures'
import { mobile, touch } from '../../ui/mobile'
import { kbps } from '../../ui/format'
import { type Hit, type Layers, draw } from './render'
import { TOUCH_HIT_PX, type ClickAt, hitAt, isDoubleClick, syncCanvas, wheelFactor } from './pointer'
import { subsolarPoint } from './sun'
import {
  discoverList,
  dragPan,
  geoIndex,
  geoPaths,
  hoverUuid,
  listenerCounts,
  liveNowList,
  liveNowOn,
  liveSelf,
  selectedLiveApprox,
  selectedLiveUnknown,
  approxPoints,
  approxShown,
  mapLabel,
  mapNow,
  mapSize,
  mapView,
  nearStations,
  nearStatus,
  placeList,
  playFromMap,
  requestNear,
  cancelNear,
  resetView,
  selectFromMap,
  selectedStation,
  setMapSize,
  settledView,
  viewSummary,
  wheelZoom,
  zoomBy,
  setRegion,
  showPlayingOnMap,
  densityCells,
  regionApprox,
  regionMatching,
  regionStations,
  nearMatching,
  searchActive,
  admin1,
  ensureAdmin1,
  ADMIN1_ZOOM,
} from './state'
import { type DensityCell, type DensityPoint, densityPoints } from './density'

const CLICK_SLOP = 4
const MINUTE_MS = 60_000

/**
 * The density counts to draw (data/density.bin), less the Stations drawn as markers. Only without a search (a search shows
 * its own results) and outside Live. Kept while the inputs are the same objects (layers rebuild on every view change).
 */
let densityMemo: { cells: readonly DensityCell[]; res: readonly Station[]; near: readonly Station[]; region: readonly Station[]; points: DensityPoint[] } | null = null
function densityLayer(res: readonly Station[], near: readonly Station[], region: readonly Station[]): DensityPoint[] | undefined {
  const cells = densityCells.value
  if (!cells || liveNowOn.value || searchActive.value) return undefined
  if (densityMemo?.cells !== cells || densityMemo.res !== res || densityMemo.near !== near || densityMemo.region !== region) {
    const loaded = [...res, ...near].flatMap((s) => (s.geo ? [s.geo] : []))
    // The region Stations (no coordinates, at their city) are drawn as markers too: off their cell's count.
    const at = regionApprox.peek()
    for (const s of region) {
      const p = at.get(s.uuid)
      if (p) loaded.push(p)
    }
    densityMemo = { cells, res, near, region, points: densityPoints(cells, loaded) }
  }
  return densityMemo.points
}

function buildLayers(): Layers {
  // With a search, only its results: those without coordinates at their city or country, and no Stations from around the view.
  const approx0 = approxPoints.value
  const res = results.value.filter((s) => s.geo || approx0.has(s.uuid))
  const inRes = new Set(res.map((s) => s.uuid))
  const near: Station[] = []
  // With a search, only the Stations around the view that match it.
  for (const s of nearMatching.value) if (s.geo && !inRes.has(s.uuid)) near.push(s)
  // Stations without coordinates fetched for the regions in view, at their city (approx. markers).
  for (const s of regionMatching.value) if (approx0.has(s.uuid) && !inRes.has(s.uuid)) near.push(s)
  const hoverId = hoverUuid.value
  const approx = approx0
  const np = nowPlaying.value.station
  // The Station we play is plotted at its exact point, else at its country's approximate one.
  const playingStation = np && (np.geo || approx.has(np.uuid)) ? np : null
  if (liveNowOn.value) {
    // `◉ live now`: only the Stations other Listeners play (those without coordinates are in the list only).
    const live = new Set(liveNowList.value.map((s) => s.uuid))
    const only = (a: Station[]) => a.filter((s) => live.has(s.uuid))
    return {
      results: only(res),
      near: only(near),
      favorites: only(favorites.value.map((f) => f.station).filter((s) => s.geo)),
      playing: playingStation && live.has(playingStation.uuid) ? playingStation : null,
      listeners: listenerCounts.value,
      selected: selectedStation.value,
      hover: hoverId ? (geoIndex.value.get(hoverId) ?? null) : null,
      live: { you: !!liveSelf.value?.station },
      approx,
    }
  }
  return {
    density: densityLayer(results.value, nearStations.value, regionStations.value),
    results: res,
    near,
    favorites: favorites.value.map((f) => f.station).filter((s) => s.geo),
    playing: playingStation,
    listeners: listenerCounts.value,
    selected: selectedStation.value,
    hover: hoverId ? (geoIndex.value.get(hoverId) ?? null) : null,
    approx,
  }
}

/** Tablet: zoom buttons beside the canvas gestures (pinch and double tap). A phone has none: two fingers zoom (user, 2026-12-12). */
function ZoomButtons() {
  return (
    <div class="dc-map__zoom">
      <button aria-label="Zoom in" onClick={() => zoomBy(2)}>
        <Icon name="plus" size={22} />
      </button>
      <button aria-label="Zoom out" onClick={() => zoomBy(0.5)}>
        <Icon name="minus" size={22} />
      </button>
      <button class="dc-map__world" aria-label="Show the whole world" onClick={resetView}>
        world
      </button>
      <PlayingButton />
    </div>
  )
}

/** Touch: `▶`, the Station that plays on the map. Only while something plays, and not in Live (its map follows the list). */
function PlayingButton() {
  if (!nowPlaying.value.station || liveNowOn.value) return null
  return (
    <button class="dc-map__playing" aria-label="Show the Station that plays on the map" title="show what plays on the map" onClick={showPlayingOnMap}>
      ▶
    </button>
  )
}

/**
 * Desktop: the map's own controls as buttons that name their keys, `[+] zoom [-] out [0] reset [s] list [P] playing`, so neither the
 * mouse nor the keyboard needs instructions (spec §29, revised). `[s] list` gives the Stations list the keys: while the map
 * is zoomed that is the list of what is in view.
 */
function MapButtons() {
  const b = (k: string, label: string, title: string, on: () => void) => (
    <button class="dc-map__b" tabIndex={-1} title={`${title} (${k})`} aria-label={title} data-mapkey={k} onMouseDown={(e) => e.preventDefault()} onClick={on}>
      <WinKey k={k} />
      {label}
    </button>
  )
  return (
    <>
      {b('+', 'zoom', 'Zoom in', () => zoomBy(2))}
      {b('-', 'out', 'Zoom out', () => zoomBy(0.5))}
      {b('0', 'reset', 'Show the whole world', resetView)}
      {b('s', 'list', 'Focus the list of Stations (those in view while zoomed in)', () => setRegion('list'))}
      {nowPlaying.value.station && !liveNowOn.value && b('P', 'playing', 'Show the Station that plays on the map', showPlayingOnMap)}
    </>
  )
}

/** The symbol legend (spec §29). */
function Legend() {
  const you = liveNowOn.value && !!liveSelf.value?.station
  return (
    <>
      <span class="dc-key k-results">●</span> Stations <span class="dc-key k-fav">★</span> Favorites{' '}
      {you ? (
        <>
          <span class="dc-key k-you">◉</span> you
        </>
      ) : (
        <>
          <span class="dc-key k-play">▶</span> playing
        </>
      )}{' '}
      <span class="dc-key k-social">◆</span> Listeners <span class="dc-key k-near">[n]</span> cluster
      {approxShown.value && (
        <>
          {' '}
          <span class="dc-key k-social">◇</span> <span class="tone-muted">approx.</span>
        </>
      )}
    </>
  )
}

/** Touch: the selected Station as a floating card with a play button. */
function PlayChip() {
  const st = selectedStation.value
  const np = nowPlaying.value
  const fav = favorites.value.some((f) => f.station.uuid === st?.uuid)
  // The playing Station is in the player bar right under the map: no second card for it.
  if (!st || (np.station?.uuid === st.uuid && np.state !== 'idle' && np.state !== 'error')) return null
  const live = np.station?.uuid === st.uuid && (np.state === 'playing' || np.state === 'loading' || np.state === 'reconnecting')
  const flag = flagEmoji(st.countrycode)
  // The flag goes before the name only: once is enough.
  const meta = [st.country || st.countrycode, kbps(st.bitrate), st.codec?.toUpperCase()].filter(Boolean).join(' · ')
  const play = () => {
    const list = discoverList.peek()
    const i = list.findIndex((x) => x.uuid === st.uuid)
    void playStation(st, i >= 0 ? { source: 'map', list, index: i } : { source: 'map', list: [st], index: 0 })
  }
  return (
    <div class="dc-chip-play" role="group" aria-label="Selected Station">
      <span class="dc-chip-play__text">
        <span class="dc-chip-play__name">
          {flag && <span class="c-flag" aria-hidden="true">{flag} </span>}
          {st.name.trim() || '(unnamed)'}
        </span>
        <span class="dc-chip-play__meta">{meta || 'no stream info'}</span>
      </span>
      <button class={`dc-chip-play__fav${fav ? ' is-on' : ''}`} aria-label={fav ? 'Remove from Favorites' : 'Add to Favorites'} aria-pressed={fav} onClick={() => toggleFavorite(st)}>
        {favGlyph(fav)}
      </button>
      <button class="dc-chip-play__go" disabled={live} onClick={play}>
        <Icon name="play" size={18} /> {live ? 'Playing' : 'Play'}
      </button>
    </div>
  )
}

/** `compact`: the small map above the chat in Discover → Live; it drops the sun line. */
export function MapCanvas(props: { compact?: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const cvRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const wrap = wrapRef.current
    const cv = cvRef.current
    if (!wrap || !cv) return
    let raf = 0
    let hits: Hit[] = []

    const render = () => {
      raf = 0
      const { w, h } = mapSize.peek()
      const dpr = window.devicePixelRatio || 1
      // The pixel ratio can change with no resize (the window moves to another screen): keep the backing store in step,
      // or the map is drawn scaled and cropped and the pointer hits markers that are not where they look.
      syncCanvas(cv, w, h, dpr)
      const ctx = cv.getContext('2d')
      if (!ctx) return
      hits = draw({
        ctx,
        w,
        h,
        dpr,
        view: mapView.peek(),
        pal: palette.peek(),
        sun: subsolarPoint(new Date(mapNow.peek())),
        paths: geoPaths.peek(),
        places: placeList.peek(),
        admin1: admin1.peek(),
        layers: buildLayers(),
      })
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(render)
    }

    const measure = () => {
      const r = wrap.getBoundingClientRect()
      const w = Math.max(80, Math.floor(r.width))
      const h = Math.max(80, Math.floor(r.height))
      syncCanvas(cv, w, h, window.devicePixelRatio || 1)
      setMapSize(w, h)
      schedule()
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(wrap)
    // A change of the device pixel ratio (another screen, OS scaling) fires no resize: watch it.
    let dprQuery: MediaQueryList | null = null
    const watchDpr = () => {
      dprQuery?.removeEventListener('change', onDpr)
      if (typeof window.matchMedia !== 'function') return
      dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      dprQuery.addEventListener('change', onDpr)
    }
    const onDpr = () => {
      measure()
      watchDpr()
    }
    watchDpr()

    const stopDraw = effect(() => {
      // Zoomed in: the state and province borders come too (once).
      if (mapView.value.zoom >= ADMIN1_ZOOM) ensureAdmin1()
      admin1.value
      mapView.value
      mapSize.value
      palette.value
      geoPaths.value
      placeList.value
      mapNow.value
      buildLayers()
      schedule()
    })
    const stopNear = effect(() => {
      mapView.value
      mapSize.value
      requestNear()
    })
    const minuteTimer = setInterval(() => (mapNow.value = Date.now()), MINUTE_MS)

    // ----- pointer -----
    const local = (e: { clientX: number; clientY: number }) => {
      const r = cv.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const hit = (x: number, y: number, radius?: number): Hit | null => hitAt(hits, x, y, radius)

    // ----- touch: one finger pans, two fingers pinch (zoom at their midpoint plus pan), a tap selects, a double tap zooms in -----
    const pts = new Map<number, Pt>()
    let tg: { sx: number; sy: number; t0: number; moved: boolean; pinched: boolean } | null = null
    let lastTap: TapAt | null = null
    let lastType = 'mouse'

    const touchDown = (e: PointerEvent) => {
      const p = local(e)
      pts.set(e.pointerId, p)
      try {
        cv.setPointerCapture(e.pointerId)
      } catch {
        /* the pointer is already gone */
      }
      setRegion('map')
      if (pts.size === 1) tg = { sx: p.x, sy: p.y, t0: Date.now(), moved: false, pinched: false }
      else if (tg) tg.pinched = true
    }
    const touchMove = (e: PointerEvent) => {
      const prev = pts.get(e.pointerId)
      if (!prev) return
      const p = local(e)
      if (pts.size >= 2) {
        const [i0, i1] = [...pts.keys()] as [number, number]
        const a0 = pts.get(i0)!
        const b0 = pts.get(i1)!
        pts.set(e.pointerId, p)
        const d = pinchStep(a0, b0, pts.get(i0)!, pts.get(i1)!)
        if (d) {
          dragPan(d.pan.x, d.pan.y)
          wheelZoom(d.factor, d.mid.x, d.mid.y)
        }
        if (tg) tg.moved = true
        return
      }
      pts.set(e.pointerId, p)
      if (!tg) return
      if (!tg.moved) {
        if (Math.hypot(p.x - tg.sx, p.y - tg.sy) <= TAP_SLOP) return
        tg.moved = true
        dragPan(p.x - tg.sx, p.y - tg.sy)
        return
      }
      dragPan(p.x - prev.x, p.y - prev.y)
    }
    const touchUp = (e: PointerEvent) => {
      pts.delete(e.pointerId)
      const g = tg
      if (!g) return
      if (pts.size > 0) {
        g.moved = true // a finger left the pinch: the other one keeps panning and this is no tap
        return
      }
      tg = null
      if (e.type === 'pointercancel' || g.moved || g.pinched) return
      const p = local(e)
      if (!isTap(p.x - g.sx, p.y - g.sy, Date.now() - g.t0)) return
      const h = hit(p.x, p.y, TOUCH_HIT_PX)
      if (h) {
        lastTap = null
        if (h.cluster) zoomBy(2.5, h.x, h.y)
        else selectFromMap(h.st)
        return
      }
      const tap: TapAt = { x: p.x, y: p.y, t: Date.now() }
      if (isDoubleTap(lastTap, tap)) {
        lastTap = null
        zoomBy(2, p.x, p.y)
      } else lastTap = tap
    }

    let drag: { id: number; sx: number; sy: number; lx: number; ly: number; moved: boolean } | null = null
    let lastClick: ClickAt | null = null
    const endDrag = () => {
      drag = null
      cv.style.cursor = 'crosshair'
    }
    const onDown = (e: PointerEvent) => {
      lastType = e.pointerType
      if (e.pointerType === 'touch') return touchDown(e)
      if (e.button !== 0) return
      const p = local(e)
      drag = { id: e.pointerId, sx: p.x, sy: p.y, lx: p.x, ly: p.y, moved: false }
      try {
        cv.setPointerCapture(e.pointerId)
      } catch {
        /* the pointer is already gone */
      }
      setRegion('map')
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return touchMove(e)
      const p = local(e)
      if (drag && e.pointerId === drag.id) {
        if (e.buttons === 0) return endDrag() // the button went up where no pointerup reached us
        if (!drag.moved && Math.hypot(p.x - drag.sx, p.y - drag.sy) > CLICK_SLOP) drag.moved = true
        if (drag.moved) {
          dragPan(p.x - drag.lx, p.y - drag.ly)
          cv.style.cursor = 'grabbing'
        }
        drag.lx = p.x
        drag.ly = p.y
        return
      }
      const h = hit(p.x, p.y)
      const id = h && !h.cluster ? h.st.uuid : null
      if (hoverUuid.peek() !== id) hoverUuid.value = id
      cv.style.cursor = h ? 'pointer' : 'crosshair'
    }
    // Click selects a Station, a double click plays it; on empty map a double click zooms in (Shift: out). A cluster zooms on one click.
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return touchUp(e)
      if (!drag || e.pointerId !== drag.id) return
      const d = drag
      endDrag()
      if (d.moved) return
      const p = local(e)
      const h = hit(p.x, p.y)
      if (h?.cluster) {
        lastClick = null
        return zoomBy(2.5, h.x, h.y)
      }
      const now: ClickAt = { x: p.x, y: p.y, t: Date.now(), uuid: h ? h.st.uuid : null }
      const dbl = isDoubleClick(lastClick, now)
      lastClick = dbl ? null : now
      if (h) {
        if (dbl) playFromMap(h.st)
        else selectFromMap(h.st)
      } else if (dbl) zoomBy(e.shiftKey ? 0.5 : 2, p.x, p.y)
    }
    const onCancel = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return e.type === 'pointercancel' ? touchUp(e) : undefined
      if (drag && e.pointerId === drag.id) endDrag() // cancelled (a context menu, a lost capture): not a click
    }
    const onLeave = () => {
      if (hoverUuid.peek()) hoverUuid.value = null
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = local(e)
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        dragPan(-e.deltaX * (e.deltaMode === 1 ? 16 : 1), 0) // a sideways trackpad swipe pans
        return
      }
      wheelZoom(wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey), p.x, p.y)
    }
    const onCtx = (e: MouseEvent) => {
      e.preventDefault()
      if (lastType === 'touch') return // a long press is not a right click
      const p = local(e)
      zoomBy(0.5, p.x, p.y)
    }
    cv.addEventListener('pointerdown', onDown)
    cv.addEventListener('pointermove', onMove)
    cv.addEventListener('pointerup', onUp)
    cv.addEventListener('pointercancel', onCancel)
    cv.addEventListener('lostpointercapture', onCancel)
    cv.addEventListener('pointerleave', onLeave)
    cv.addEventListener('wheel', onWheel, { passive: false })
    cv.addEventListener('contextmenu', onCtx)

    return () => {
      stopDraw()
      stopNear()
      cancelNear()
      ro.disconnect()
      clearInterval(minuteTimer)
      cancelAnimationFrame(raf)
      dprQuery?.removeEventListener('change', onDpr)
      cv.removeEventListener('pointerdown', onDown)
      cv.removeEventListener('pointermove', onMove)
      cv.removeEventListener('pointerup', onUp)
      cv.removeEventListener('pointercancel', onCancel)
      cv.removeEventListener('lostpointercapture', onCancel)
      cv.removeEventListener('pointerleave', onLeave)
      cv.removeEventListener('wheel', onWheel)
      cv.removeEventListener('contextmenu', onCtx)
    }
  }, [])

  const { w, h } = mapSize.value
  const v = settledView.value
  const sun = subsolarPoint(new Date(mapNow.value))
  const near = nearStatus.value
  const utc = new Date(mapNow.value).toISOString().slice(11, 16)
  const phone = touch.value // touch UI (phone or tablet): zoom buttons and a play chip instead of the key hints

  return (
    <div class="dc-map" ref={wrapRef}>
      <canvas ref={cvRef} class="dc-map__canvas" />
      {phone && !mobile.value && <ZoomButtons />}
      {/* A phone zooms with two fingers, so its only map button is ▶ (what plays), where the tablet's zoom buttons sit. */}
      {phone && mobile.value && nowPlaying.value.station && !liveNowOn.value && (
        <div class="dc-map__zoom">
          <PlayingButton />
        </div>
      )}
      {phone && <PlayChip />}
      <div class="dc-map__tl">
        {mapLabel.value && <span class="tone-accent">{mapLabel.value} · </span>}
        {phone && liveNowOn.value && selectedLiveUnknown.value && <span class="tone-warn">location unknown · </span>}
        {phone && liveNowOn.value && selectedLiveApprox.value && <span class="tone-muted">approx. location · </span>}
        <span class="dc-map__view">{viewSummary(v, w, h)}</span>
        {near === 'loading' && <span class="tone-warn"> · looking for Stations…</span>}
        {near === 'error' && <span class="tone-error"> · near Stations unavailable</span>}
        {near === 'idle' && v.zoom >= 4 && <span class="tone-muted"> · {nearStations.value.length} Stations nearby</span>}
      </div>
      {!props.compact && (
        <div class="dc-map__tr">
          <span class="tone-muted">☾ sun over </span>
          {Math.abs(sun.lat).toFixed(0)}°{sun.lat < 0 ? 'S' : 'N'} {Math.abs(sun.lon).toFixed(0)}°{sun.lon < 0 ? 'W' : 'E'}
          <span class="tone-muted"> · {utc} UTC</span>
        </div>
      )}
      <div class="dc-map__bar">
        <div class="dc-map__bl">
          <Legend />
        </div>
        {!phone && (
          <div class="dc-map__br dc-map__br--ctl">
            <MapButtons />
          </div>
        )}
      </div>
    </div>
  )
}
