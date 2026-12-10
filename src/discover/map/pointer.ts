// The map's pointer helpers, kept pure so they can be tested: canvas backing size, hit testing, click classification.
import type { Hit } from './render'

/** Device pixels the canvas needs for a css size at a pixel ratio. */
export function backingSize(w: number, h: number, dpr: number): { w: number; h: number } {
  const r = dpr > 0 && Number.isFinite(dpr) ? dpr : 1
  return { w: Math.max(1, Math.round(w * r)), h: Math.max(1, Math.round(h * r)) }
}

/**
 * Make the canvas backing store and css box match (w x h css px at `dpr`). Returns true when it changed, which also clears
 * the canvas: the caller must redraw. A map drawn at one pixel ratio into a canvas sized for another is scaled and cropped,
 *, and its markers no longer sit where the pointer hit-tests them: the map seems to ignore the mouse.
 */
export function syncCanvas(cv: Pick<HTMLCanvasElement, 'width' | 'height' | 'style'>, w: number, h: number, dpr: number): boolean {
  const b = backingSize(w, h, dpr)
  let changed = false
  if (cv.width !== b.w) (cv.width = b.w), (changed = true)
  if (cv.height !== b.h) (cv.height = b.h), (changed = true)
  const cw = `${w}px`
  const ch = `${h}px`
  if (cv.style.width !== cw) cv.style.width = cw
  if (cv.style.height !== ch) cv.style.height = ch
  return changed
}

/** Marker hit radius for a mouse and for a finger. */
export const HIT_PX = 10
export const TOUCH_HIT_PX = 24

/**
 * The marker under (x, y): the nearest one within `radius`, else the one whose name label holds the point. A Station
 * the Listener can see (glyph or name) can be clicked.
 */
export function hitAt(hits: readonly Hit[], x: number, y: number, radius = HIT_PX): Hit | null {
  let best: Hit | null = null
  let bd = radius * radius
  for (let i = hits.length - 1; i >= 0; i--) {
    const k = hits[i]!
    const d = (k.x - x) ** 2 + (k.y - y) ** 2
    if (d <= bd) {
      bd = d
      best = k
    }
  }
  if (best) return best
  for (let i = hits.length - 1; i >= 0; i--) {
    const b = hits[i]!.label
    if (b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return hits[i]!
  }
  return null
}

/** Two clicks this close in time (ms) and space (px) are a double click. */
export const DOUBLE_MS = 400
export const DOUBLE_PX = 8

export interface ClickAt {
  x: number
  y: number
  t: number
  /** The Station clicked, or null for empty map. */
  uuid: string | null
}

/** Is `now` the second click of a double click on the same Station (or the same spot of empty map)? */
export function isDoubleClick(prev: ClickAt | null, now: ClickAt): boolean {
  if (!prev || now.t - prev.t > DOUBLE_MS || prev.uuid !== now.uuid) return false
  return now.uuid != null || Math.hypot(now.x - prev.x, now.y - prev.y) <= DOUBLE_PX
}

/** Wheel zoom factor: a trackpad pinch (ctrl+wheel) sends small deltas, so it counts more per pixel than a wheel notch. */
export function wheelFactor(deltaY: number, deltaMode: number, ctrl: boolean): number {
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1
  return Math.exp(-deltaY * unit * (ctrl ? 0.01 : 0.0016))
}
