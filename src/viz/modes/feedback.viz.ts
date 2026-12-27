// Feedback: liquid feedback in the spirit of the classic preset visualizers (user, 2026-12-27: "something iconic, like
// MilkDrop"; an original take, no presets or code from it). Every frame starts from the last one, warped (zoomed toward or
// away from the middle, turned, swirled) and a little darker, and the waveform is painted on top, so each sound leaves a trail
// that flows. The music drives it: bass the zoom and a kick on each beat, the mids the turn, the treble the swirl. Every 32
// beats it moves to the next of four looks (ring, line, rays, mirror). Silence paints nothing and the picture fades out.
// Drawn at the dot grid's resolution (2x4 per cell) into one small image, nearest-neighbour, in stepped Theme colours.
import { CellImage } from '../draw-kit'
import { gradientLut, mixRgb } from '../color'
import { defineViz } from './types'

/** Colour steps: the intensity 0..1 picks one of these, so the picture stays pixel-art, not a smooth ramp. */
const LEVELS = 24
/** Beats per look. */
const BEATS_PER_LOOK = 32
/** Seconds per look when no beat is heard. */
const SECONDS_PER_LOOK = 24
const LOOKS = 4

interface State {
  gen: number
  w: number
  h: number
  a: Float32Array
  b: Float32Array
  img: CellImage
  lut: Uint32Array
  look: number
  beats: number
  lookTime: number
  /** Smoothed drivers: zoom, turn and swirl. */
  zoom: number
  turn: number
  swirl: number
  angle: number
}

/** Add `v` at (x, y) in the field, keeping the brighter value. Off-field points are skipped. */
function plot(f: Float32Array, w: number, h: number, x: number, y: number, v: number): void {
  const xi = x | 0
  const yi = y | 0
  if (xi < 0 || yi < 0 || xi >= w || yi >= h) return
  const i = yi * w + xi
  if (f[i] < v) f[i] = v
}

/** Mean of bands [from, to) of `bands`, 0..1. */
function avg(bands: Float32Array, from: number, to: number): number {
  let s = 0
  for (let i = from; i < to; i++) s += bands[i]
  return to > from ? s / (to - from) : 0
}

export default defineViz<State>({
  id: 'feedback',
  label: 'feedback',
  description: 'Liquid feedback: each frame flows into the next, zoomed and turned by the music, with the waveform painted on top.',
  needs: 'mono',
  order: 175,
  init: () => ({
    gen: -1,
    w: 0,
    h: 0,
    a: new Float32Array(0),
    b: new Float32Array(0),
    img: new CellImage(),
    lut: new Uint32Array(LEVELS),
    look: 0,
    beats: 0,
    lookTime: 0,
    zoom: 0,
    turn: 0,
    swirl: 0,
    angle: 0,
  }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    // Dot-grid resolution (square pixels); half of it when over budget.
    const w = ctx.lite ? cols : cols * 2
    const h = ctx.lite ? rows * 2 : rows * 4
    if (s.gen !== ctx.gen || s.w !== w || s.h !== h) {
      s.gen = ctx.gen
      s.w = w
      s.h = h
      s.a = new Float32Array(w * h)
      s.b = new Float32Array(w * h)
      s.img.ensure(w, h)
      const r = frame.pal.rgb
      s.lut = gradientLut([r.bg, mixRgb(r.bg, r.accent2, 0.35), r.accent2, r.accent, r.warn, r.fg], LEVELS)
    }
    const dt = frame.dt
    const bands = frame.bands
    const n = frame.bandCount
    const bass = avg(bands, 0, Math.max(1, n >> 3))
    const mid = avg(bands, n >> 3, n >> 1)
    const treble = avg(bands, n >> 1, n)

    // Next look every BEATS_PER_LOOK beats, or after a while without beats.
    s.lookTime += dt
    if (frame.beat) s.beats++
    if (s.beats >= BEATS_PER_LOOK || s.lookTime >= SECONDS_PER_LOOK) {
      s.look = (s.look + 1) % LOOKS
      s.beats = 0
      s.lookTime = 0
    }

    // Drivers, smoothed: bass pulls the zoom (a beat kicks it), the mids turn, the treble swirls.
    const k = Math.min(1, dt * 4)
    s.zoom += (bass * 0.05 + frame.pulse * 0.035 - s.zoom) * k
    s.turn += ((mid - 0.25) * 0.06 - s.turn) * k
    s.swirl += (treble * 0.5 - s.swirl) * k
    s.angle += dt * (0.3 + mid)

    const look = s.look
    const cx = (w - 1) / 2
    const cy = (h - 1) / 2
    const inv = 1 / Math.max(cx, cy)
    // Zoom in (sample nearer the middle: the picture grows outwards) for looks 0 and 2, out for 1 and 3.
    const zoom = look === 1 || look === 3 ? 1 + 0.02 + s.zoom * 0.6 : 1 - 0.008 - s.zoom * 0.6
    const rot = s.turn + (look === 1 ? 0.012 : look === 2 ? -0.006 : 0.004)
    // Zooming in spreads every trail over the whole field: those looks fade faster, so the middle stays the story.
    const decay = look === 1 || look === 3 ? 0.955 : 0.915
    const swirl = look === 2 ? s.swirl * 0.06 : 0
    const src = s.a
    const dst = s.b
    // Warp: each pixel takes the value from where the flow came from, nearest-neighbour, then fades.
    for (let y = 0; y < h; y++) {
      const dy = y - cy
      for (let x = 0; x < w; x++) {
        let dx = x - cx
        if (look === 3 && dx > 0) dx = -dx // mirror: the left half folds onto the right
        const r = Math.sqrt(dx * dx + dy * dy) * inv
        const t = rot + swirl * (1 - r)
        const c = Math.cos(t)
        const sn = Math.sin(t)
        const sx = (cx + (dx * c - dy * sn) * zoom + 0.5) | 0
        const sy = (cy + (dx * sn + dy * c) * zoom + 0.5) | 0
        dst[y * w + x] = sx >= 0 && sy >= 0 && sx < w && sy < h ? src[sy * w + sx] * decay : 0
      }
    }

    // Paint the sound on top.
    const len = frame.waveLen
    if (len > 0 && frame.energy > 0.01) {
      const wave = frame.wave
      const start = frame.waveStart
      const gain = 0.5 / Math.max(0.05, frame.waveAmp)
      const R = Math.min(cx, cy)
      const steps = ctx.lite ? 160 : 360
      const v = 0.75 + frame.pulse * 0.25
      for (let i = 0; i < steps; i++) {
        const sample = wave[start + Math.floor((i / steps) * len)] * gain
        if (look === 0) {
          // A ring that breathes with the bass and ripples with the waveform.
          const a = (i / steps) * Math.PI * 2 + s.angle
          const rad = R * (0.35 + bass * 0.25 + sample * 0.25)
          plot(dst, w, h, cx + Math.cos(a) * rad * 1.0, cy + Math.sin(a) * rad, v)
        } else if (look === 1) {
          // A line across, the waveform as its height, tilted slowly.
          const x = (i / steps) * w
          const tilt = Math.sin(s.angle * 0.5) * 0.25 * (x - cx)
          plot(dst, w, h, x, cy + tilt + sample * R * 0.6, v)
          plot(dst, w, h, x, cy + tilt + sample * R * 0.6 + 1, v * 0.7)
        } else if (look === 2) {
          // Rays: the spectrum from the middle, each band a spoke as long as it is loud.
          const band = Math.floor((i / steps) * n)
          const a = (i / steps) * Math.PI * 2 + s.angle
          const rad = R * (0.12 + bands[band] * 0.85)
          for (let q = 0.12; q <= 1; q += 0.22) plot(dst, w, h, cx + Math.cos(a) * rad * q, cy + Math.sin(a) * rad * q, v * (0.5 + q * 0.5))
        } else {
          // Mirror: a figure-eight of the waveform, folded by the warp into a symmetric shape.
          const a = (i / steps) * Math.PI * 2
          const rad = R * (0.5 + bass * 0.2 + sample * 0.35)
          plot(dst, w, h, cx + Math.sin(a + s.angle) * rad * 1.4, cy + Math.sin(2 * a) * rad * 0.7, v)
        }
      }
    }

    // Colour: each intensity to one of LEVELS Theme colours.
    const px = s.img.px32
    const lut = s.lut
    const top = LEVELS - 1
    for (let i = 0; i < w * h; i++) {
      const lv = (dst[i] * top) | 0
      px[i] = lut[lv > top ? top : lv]
    }
    s.img.blit(g, ox, oy, cols * cw, rows * ch)
    s.a = dst
    s.b = src
  },
})
