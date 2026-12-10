// Pure touch-gesture maths: taps, swipes, double taps and the two-finger pinch. No DOM.

export interface Pt {
  x: number
  y: number
}
export type Swipe = 'left' | 'right' | 'up' | 'down'

/** Finger travel that still counts as a tap, in px. */
export const TAP_SLOP = 10
/** Longest press that still counts as a tap, in ms. */
export const TAP_MS = 500
/** Shortest travel of a swipe, in px. */
export const SWIPE_MIN = 48
/** Longest swipe, in ms. */
export const SWIPE_MAX_MS = 700
export const DOUBLE_TAP_MS = 320
export const DOUBLE_TAP_PX = 32

export function isTap(dx: number, dy: number, dt: number): boolean {
  return Math.hypot(dx, dy) <= TAP_SLOP && dt <= TAP_MS
}

/** A quick, mostly straight move. The dominant axis must be at least 1.5x the other. */
export function swipeDir(dx: number, dy: number, dt: number): Swipe | null {
  if (dt > SWIPE_MAX_MS) return null
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (ax >= SWIPE_MIN && ax >= ay * 1.5) return dx < 0 ? 'left' : 'right'
  if (ay >= SWIPE_MIN && ay >= ax * 1.5) return dy < 0 ? 'up' : 'down'
  return null
}

export interface TapAt extends Pt {
  t: number
}

/** The second tap of a double tap: close in time and in place to the first. */
export function isDoubleTap(prev: TapAt | null, cur: TapAt): boolean {
  if (!prev) return false
  return cur.t - prev.t <= DOUBLE_TAP_MS && Math.hypot(cur.x - prev.x, cur.y - prev.y) <= DOUBLE_TAP_PX
}

export interface PinchDelta {
  /** Zoom factor since the previous step (>1 spreads the fingers). */
  factor: number
  /** Midpoint of the fingers now: the zoom anchor. */
  mid: Pt
  /** Midpoint travel since the previous step, to pan with. */
  pan: Pt
}

const mid2 = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** One step of a two-finger gesture, from the previous finger positions to the current ones. Null when the fingers coincide. */
export function pinchStep(a0: Pt, b0: Pt, a1: Pt, b1: Pt): PinchDelta | null {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y)
  const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y)
  if (d0 < 1 || d1 < 1) return null
  const m0 = mid2(a0, b0)
  const m1 = mid2(a1, b1)
  return { factor: d1 / d0, mid: m1, pan: { x: m1.x - m0.x, y: m1.y - m0.y } }
}
