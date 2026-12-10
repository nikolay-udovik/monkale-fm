// Kaleido: a mirrored kaleidoscope with feedback, in the style of 2000s desktop-player visuals (original code, no borrowed art).
// A cell-intensity buffer decays and is read back slightly zoomed and turned every frame (the same feedback step as warp). The
// current waveform, and ten spectrum spokes, are drawn into ONE wedge and mirrored into 6 symmetric wedges (8 after every 24
// beats): even wedges copy the drawing, odd ones reflect it. Beats draw brighter, with a rim ring, and the rotation drifts with
// the energy, reversing every 12 beats. Intensity maps to the Theme ramp: dim accent2, accent2, warn, error.
//
// Cost: two preallocated Float32Array buffers (swapped, never reallocated per frame), one value per cell, merged into blocks of
// 2 x 2 or more on very large canvases; `lite` forces blocks of at least 2 x 2 and nearest-cell sampling. prefers-reduced-motion
// keeps the mirrored drawing but stops the zoom, the turn and the trails.
import { cssLut, mixRgb, type Rgb } from '../color'
import { bucketCells, fillBuckets, reducedMotionQuery, spinDirection, stampCell, warpBlock, warpStep, wedgeAngle, wedgeCount } from '../classic'
import { defineViz } from './types'

const MAX_CELLS = 14_000
const LEVELS = 12
const FLOOR = 0.05
/** Points along the waveform curve in the wedge, and spectrum spokes. */
const CURVE = 96
const SPOKES = 10
const FLIP_EVERY = 12
const BASS_BANDS = 28

interface State {
  gen: number
  lite: boolean
  cols: number
  rows: number
  block: number
  bc: number
  br: number
  cur: Float32Array
  next: Float32Array
  bucket: Uint8Array
  start: Uint32Array
  fill: Uint32Array
  order: Uint32Array
  css: string[]
  /** Spectrum spoke levels. */
  spoke: Float32Array
  bassAvg: number
  flash: number
  energy: number
  beats: number
  /** Accumulated turn of the mirror axes, radians, in step with the feedback turn. */
  axis: number
  reduced: MediaQueryList | null
}

/** Stamp polar point (r, phi in wedge 0) into every one of the n wedges around the buffer centre. */
function stampWedges(buf: Float32Array, bc: number, br: number, cx: number, cy: number, aspect: number, n: number, axis: number, r: number, phi: number, level: number): void {
  for (let k = 0; k < n; k++) {
    const a = wedgeAngle(phi, k, n) + axis
    stampCell(buf, bc, br, cx + Math.cos(a) * r, cy + (Math.sin(a) * r) / aspect, level)
  }
}

export default defineViz<State>({
  id: 'kaleido',
  label: 'kaleido',
  description: 'A mirrored kaleidoscope with feedback: the waveform and spectrum drawn in one wedge, mirrored six or eight ways.',
  needs: 'mono',
  order: 210,
  init: () => ({
    gen: -1,
    lite: false,
    cols: 0,
    rows: 0,
    block: 1,
    bc: 0,
    br: 0,
    cur: new Float32Array(0),
    next: new Float32Array(0),
    bucket: new Uint8Array(0),
    start: new Uint32Array(LEVELS + 1),
    fill: new Uint32Array(LEVELS),
    order: new Uint32Array(0),
    css: [],
    spoke: new Float32Array(SPOKES),
    bassAvg: 0,
    flash: 0,
    energy: 0,
    beats: 0,
    axis: 0,
    reduced: reducedMotionQuery(),
  }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, lite } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    const pal = frame.pal
    const dt = frame.dt

    if (s.gen !== ctx.gen || s.cols !== cols || s.rows !== rows || s.lite !== lite) {
      const block = Math.max(lite ? 2 : 1, warpBlock(cols, rows, MAX_CELLS))
      s.gen = ctx.gen
      s.lite = lite
      const bc = Math.ceil(cols / block)
      const br = Math.ceil(rows / block)
      if (bc !== s.bc || br !== s.br || cols !== s.cols || rows !== s.rows) {
        s.cur = new Float32Array(bc * br)
        s.next = new Float32Array(bc * br)
        s.bucket = new Uint8Array(bc * br)
        s.order = new Uint32Array(bc * br)
      }
      s.cols = cols
      s.rows = rows
      s.block = block
      s.bc = bc
      s.br = br
      const r = pal.rgb
      const stops: Rgb[] = [mixRgb(r.bg, r.accent2, 0.3), r.accent2, r.warn, r.error]
      s.css = cssLut(stops, LEVELS)
    }

    const { bc, br, block } = s
    const aspect = ch / cw
    const reduced = s.reduced !== null && s.reduced.matches

    // Drive: beats flash, loudness drifts the rotation.
    let bass = 0
    const nb = Math.min(BASS_BANDS, frame.bandCount)
    for (let i = 0; i < nb; i++) bass += frame.bands[i]
    bass /= Math.max(1, nb)
    s.bassAvg += (bass - s.bassAvg) * (1 - Math.exp(-dt / 1.5))
    s.flash = Math.max(s.flash * Math.exp(-dt / 0.2), frame.beat ? 1 : 0)
    s.energy += (Math.min(1, frame.energy * 2) - s.energy) * (1 - Math.exp(-dt / 0.5))
    if (frame.beat) s.beats++
    const dir = spinDirection(s.beats, FLIP_EVERY)
    const n = wedgeCount(s.beats)

    // Feedback: zoom outward and turn a little, then decay.
    const ang = reduced ? 0 : dir * (0.1 + 1.1 * s.energy) * dt
    const zoom = reduced ? 1 : Math.exp((0.25 + 0.7 * s.flash) * dt)
    const decay = reduced ? 0.5 : Math.exp(-dt / 0.2)
    warpStep(s.cur, s.next, bc, br, aspect, zoom, ang, decay, !lite)
    const t = s.cur
    s.cur = s.next
    s.next = t
    const buf = s.cur
    s.axis -= ang // warpStep turns content by -ang in screen angle, the stamps' axes follow it

    // Draw one wedge, then mirror it. Polar position: radius along the wedge, angle across it.
    const cx = (bc - 1) / 2
    const cy = (br - 1) / 2
    const rMax = 0.48 * Math.min(bc, br * aspect)
    const W = (2 * Math.PI) / n
    const level = 0.5 + 0.5 * s.flash
    const live = frame.waveLen >= CURVE
    const gain = Math.min(4, 0.9 / Math.max(frame.waveAmp, 0.12))
    const wv = frame.wave
    const per = frame.waveLen / CURVE
    const axis = s.axis
    const clock = frame.now / 1000
    let pr = 0
    let pphi = 0
    for (let j = 0; j < CURVE; j++) {
      const u = j / (CURVE - 1)
      let v: number
      if (live) v = wv[frame.waveStart + Math.floor(j * per)] * gain
      else v = 0.35 * Math.sin(u * 9 + clock * 1.3)
      if (v > 1) v = 1
      else if (v < -1) v = -1
      const r = (0.08 + 0.92 * u) * rMax
      const phi = W * (0.5 + 0.44 * v)
      if (j > 0) {
        // Join to the previous point with a few steps, so the curve has no gaps at any radius.
        const dr = r - pr
        const dp = phi - pphi
        const k = Math.max(1, Math.ceil(Math.max(Math.abs(dr) / block, (Math.abs(dp) * r) / aspect / block)))
        for (let q = 1; q <= k; q++) stampWedges(buf, bc, br, cx, cy, aspect, n, axis, pr + (dr * q) / k, pphi + (dp * q) / k, level)
      }
      pr = r
      pphi = phi
    }

    // Spectrum spokes: ten radial lines across the wedge, as long as their band group is loud.
    const per2 = frame.bandCount / SPOKES
    for (let j = 0; j < SPOKES; j++) {
      let m = 0
      const lo = Math.floor(j * per2)
      const hi = Math.max(lo + 1, Math.floor((j + 1) * per2))
      for (let k = lo; k < hi && k < frame.bandCount; k++) if (frame.bands[k] > m) m = frame.bands[k]
      s.spoke[j] += (m - s.spoke[j]) * (m > s.spoke[j] ? 0.6 : 0.15)
      const len = s.spoke[j] * 0.95 * rMax
      if (len < 1) continue
      const phi = (W * (j + 0.5)) / SPOKES
      const k = Math.max(1, Math.ceil(len / block))
      for (let q = 0; q <= k; q++) stampWedges(buf, bc, br, cx, cy, aspect, n, axis, 0.08 * rMax + (len * q) / k, phi, level * 0.7)
    }

    // A beat adds a rim ring across the wedge, at full intensity.
    if (frame.beat) {
      const r = 0.9 * rMax
      const k = Math.max(8, Math.ceil((W * r) / aspect / block))
      for (let q = 0; q <= k; q++) stampWedges(buf, bc, br, cx, cy, aspect, n, axis, r, (W * q) / k, 1)
    }

    // Colour buckets, then one fill per bucket.
    bucketCells(buf, bc * br, LEVELS, FLOOR, true, s.bucket, s.start, s.fill, s.order)
    fillBuckets(g, ox, oy, cw, ch, cols, rows, block, bc, LEVELS, s.start, s.order, s.css)
  },
})
