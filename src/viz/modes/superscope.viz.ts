// Superscope: a rotating 3D point shape, in the style of 2000s desktop-player scopes (original code, no borrowed art).
// A fixed set of 960 points morphs through a sphere, a torus, a spindle spiral and a twisted ribbon: about 8 s per shape, or on
// every 16th beat. Every point is rotated, projected with perspective onto the text-cell grid and drawn as a cell: nearer points
// are brighter on the Theme ramp (dim accent2, accent2, warn, error) and a full cell, far ones are dimmer and half a cell.
// Bass swells the radius (up to 30%), the mid frequencies run a ripple along the shape (up to 15%), and the loudness sets the
// rotation speed.
//
// Cost: all arrays are allocated once in `init` (the four base shapes, the blended point positions, the bucket lists). A frame
// does one pass over the points. `lite` draws every other point. prefers-reduced-motion keeps the shape but cuts the swell, the
// ripple and the morph motion (the shapes switch in place) and turns the shape at a slow, constant rate.
import { cssLut, mixRgb, type Rgb } from '../color'
import {
  MAX_RADIUS,
  RIPPLE_MAX,
  SHAPE_COUNT,
  SWELL_MAX,
  ShapeCycle,
  depthShade,
  fillShape,
  fitFocal,
  perspectiveScale,
  reducedMotionQuery,
  smooth01,
  stepBar,
} from '../classic'
import { defineViz } from './types'

/** Points in the shape. 960 = 48 x 20 (torus) = 120 x 8 (ribbon). */
const POINTS = 960
/** Depth steps on the ramp. */
const LEVELS = 8
/** Bands 0..BASS_BANDS-1 (20 to 150 Hz) drive the swell; MID_LO..MID_HI (about 0.5 to 3 kHz) drive the ripple. */
const BASS_BANDS = 28
const MID_LO = 45
const MID_HI = 78
/** Ripple cycles along the point order. */
const RIPPLE_CYCLES = 7

interface State {
  cycle: ShapeCycle
  shapes: Float32Array[]
  /** Blended shape before rotation, 3 floats per point. */
  base: Float32Array
  /** Cell column and row of each point, and its ramp level. */
  col: Int16Array
  row: Int16Array
  level: Uint8Array
  /** Counting-sort slices of the points by level, and the sorted order. */
  start: Uint32Array
  fill: Uint32Array
  order: Uint16Array
  css: string[]
  gen: number
  bass: number
  mid: number
  loud: number
  yaw: number
  clock: number
  reduced: MediaQueryList | null
}

export default defineViz<State>({
  id: 'superscope',
  label: 'superscope',
  description: 'A rotating 3D point shape (sphere, torus, spiral, ribbon) that swells with the bass and ripples with the mids.',
  needs: 'mono',
  order: 200,
  init: () => {
    const shapes: Float32Array[] = []
    for (let k = 0; k < SHAPE_COUNT; k++) {
      const a = new Float32Array(POINTS * 3)
      fillShape(k, a, POINTS)
      shapes.push(a)
    }
    return {
      cycle: new ShapeCycle(),
      shapes,
      base: new Float32Array(POINTS * 3),
      col: new Int16Array(POINTS),
      row: new Int16Array(POINTS),
      level: new Uint8Array(POINTS),
      start: new Uint32Array(LEVELS + 1),
      fill: new Uint32Array(LEVELS),
      order: new Uint16Array(POINTS),
      css: [],
      gen: -1,
      bass: 0,
      mid: 0,
      loud: 0,
      yaw: 0,
      clock: 0,
      reduced: reducedMotionQuery(),
    } satisfies State
  },
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, lite } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    const pal = frame.pal
    const dt = frame.dt
    const reduced = s.reduced !== null && s.reduced.matches

    if (s.gen !== ctx.gen) {
      s.gen = ctx.gen
      const r = pal.rgb
      const stops: Rgb[] = [mixRgb(r.bg, r.accent2, 0.35), r.accent2, r.warn, r.error]
      s.css = cssLut(stops, LEVELS)
    }

    // Drive.
    const bands = frame.bands
    let bass = 0
    const nb = Math.min(BASS_BANDS, frame.bandCount)
    for (let i = 0; i < nb; i++) bass += bands[i]
    bass /= Math.max(1, nb)
    let mid = 0
    const hi = Math.min(MID_HI, frame.bandCount)
    for (let i = MID_LO; i < hi; i++) mid += bands[i]
    mid /= Math.max(1, hi - MID_LO)
    s.bass = stepBar(s.bass, Math.min(1, bass * 1.6), dt)
    s.mid = stepBar(s.mid, Math.min(1, mid * 2), dt)
    s.loud = stepBar(s.loud, Math.min(1, frame.energy * 2), dt)
    s.clock += dt

    // Shape cycle: blend the two shapes of the morph into `base`, with the bass swell and the ripple.
    s.cycle.step(dt, frame.beat, reduced)
    const cyc = s.cycle
    const w = cyc.morphing ? smooth01(cyc.t) : 0
    const A = s.shapes[cyc.from]
    const B = s.shapes[cyc.to]
    const swell = reduced ? 1 : 1 + SWELL_MAX * s.bass
    const ripAmp = reduced ? 0 : RIPPLE_MAX * s.mid
    const ripPhase = s.clock * 4
    const base = s.base
    const ripK = (2 * Math.PI * RIPPLE_CYCLES) / POINTS
    for (let i = 0; i < POINTS; i++) {
      const k = swell * (1 + ripAmp * Math.sin(i * ripK + ripPhase))
      const j = i * 3
      if (w === 0) {
        base[j] = A[j] * k
        base[j + 1] = A[j + 1] * k
        base[j + 2] = A[j + 2] * k
      } else {
        base[j] = (A[j] + (B[j] - A[j]) * w) * k
        base[j + 1] = (A[j + 1] + (B[j + 1] - A[j + 1]) * w) * k
        base[j + 2] = (A[j + 2] + (B[j + 2] - A[j + 2]) * w) * k
      }
    }

    // Rotation: faster when louder. A slow tilt that rocks gently, so the shape is never edge-on.
    s.yaw += (reduced ? 0.12 : 0.22 + 2.0 * s.loud) * dt
    const pitch = 0.45 + (reduced ? 0 : 0.3 * Math.sin(s.clock * 0.23))
    const cyaw = Math.cos(s.yaw)
    const syaw = Math.sin(s.yaw)
    const cp = Math.cos(pitch)
    const sp = Math.sin(pitch)

    // Project onto the cell grid. Pixel scale is uniform, so the shape is round; cells are tall, so rows count in `ch`.
    const gw = cols * cw
    const gh = rows * ch
    const focal = fitFocal(0.5 * Math.min(gw, gh) * 0.96)
    const px0 = gw / 2
    const py0 = gh / 2
    const stride = lite ? 2 : 1
    s.start.fill(0)
    for (let i = 0; i < POINTS; i++) {
      s.level[i] = 255
      if (i % stride !== 0) continue
      const j = i * 3
      // Yaw about the vertical axis, then pitch about the horizontal one.
      const x1 = base[j] * cyaw + base[j + 2] * syaw
      const z1 = -base[j] * syaw + base[j + 2] * cyaw
      const y2 = base[j + 1] * cp - z1 * sp
      const z2 = base[j + 1] * sp + z1 * cp
      const k = perspectiveScale(z2) * focal
      const c = Math.floor((px0 + x1 * k) / cw)
      const r = Math.floor((py0 - y2 * k) / ch)
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue
      const near = depthShade(z2, MAX_RADIUS)
      let lv = Math.floor(near * LEVELS)
      if (lv >= LEVELS) lv = LEVELS - 1
      s.col[i] = c
      s.row[i] = r
      s.level[i] = lv
      s.start[lv + 1]++
    }
    for (let b = 0; b < LEVELS; b++) {
      s.start[b + 1] += s.start[b]
      s.fill[b] = s.start[b]
    }
    for (let i = 0; i < POINTS; i++) {
      const lv = s.level[i]
      if (lv !== 255) s.order[s.fill[lv]++] = i
    }

    // Far to near, one fill per level: far points are half a cell, near ones a whole cell.
    const halfW = Math.max(1, Math.floor(cw / 2))
    const halfH = Math.max(1, Math.floor(ch / 2))
    const offX = Math.floor((cw - halfW) / 2)
    const offY = Math.floor((ch - halfH) / 2)
    for (let lv = 0; lv < LEVELS; lv++) {
      const from = s.start[lv]
      const to = s.start[lv + 1]
      if (to === from) continue
      const small = lv < 3
      g.fillStyle = s.css[lv]
      g.beginPath()
      for (let q = from; q < to; q++) {
        const i = s.order[q]
        if (small) g.rect(ox + s.col[i] * cw + offX, oy + s.row[i] * ch + offY, halfW, halfH)
        else g.rect(ox + s.col[i] * cw, oy + s.row[i] * ch, cw, ch)
      }
      g.fill()
    }
  },
})
