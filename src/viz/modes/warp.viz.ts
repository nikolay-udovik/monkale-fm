// Warp: a feedback tunnel in the classic "milky" style of 2000s desktop players (original code, no borrowed art).
// Every frame the previous frame's cell intensities are read back zoomed outward and turned a little about the centre, then
// decayed; the current waveform is drawn into the result as a ring. Bass and beats push the zoom and the spin, and the spin
// flips direction every few beats. Intensity maps to the Theme ramp: dim accent2, accent2, warn, error.
//
// Cost: two preallocated Float32Array buffers (swapped, never reallocated per frame) at one value per cell, merged into blocks
// of 2 x 2 or more on very large canvases. The scheduler has no lower tier, so the `lite` flag (a canvas over its draw budget)
// stands in for it: blocks of at least 2 x 2 and nearest-cell sampling. prefers-reduced-motion keeps the ring but stops the
// zoom, the spin and the trails, so nothing sweeps across the screen.
import { cssLut, mixRgb, type Rgb } from '../color'
import { rampBucket, spinDirection, warpBlock, warpStep } from '../classic'
import { defineViz } from './types'

/** Most feedback cells (blocks of text cells) on one canvas. */
const MAX_CELLS = 14_000
/** Ramp buckets, 0 = empty. */
const LEVELS = 12
/** Squared intensities at or below this are not drawn: the trail fades to nothing and only the bright core reaches warn and error. */
const FLOOR = 0.05
/** Points on the waveform ring. */
const RING = 192
/** Bands 0..BASS_BANDS-1 (about 20 to 150 Hz) make up the bass energy. */
const BASS_BANDS = 28
/** The spin direction flips every this many beats. */
const FLIP_EVERY = 4

interface State {
  gen: number
  lite: boolean
  /** Text cells of the grid this was built for, and cells per block. */
  cols: number
  rows: number
  block: number
  /** Feedback grid size in blocks. */
  bc: number
  br: number
  cur: Float32Array
  next: Float32Array
  bucket: Uint8Array
  start: Uint32Array
  fill: Uint32Array
  order: Uint32Array
  ringCos: Float32Array
  ringSin: Float32Array
  css: string[]
  bassAvg: number
  env: number
  beats: number
  dir: 1 | -1
  reduced: MediaQueryList | null
}

export default defineViz<State>({
  id: 'warp',
  label: 'warp',
  description: 'A feedback tunnel: the waveform ring streams outward, bass and beats push the zoom and flip the spin.',
  needs: 'mono',
  order: 180,
  init: () => {
    const ringCos = new Float32Array(RING)
    const ringSin = new Float32Array(RING)
    for (let i = 0; i < RING; i++) {
      ringCos[i] = Math.cos((2 * Math.PI * i) / RING)
      ringSin[i] = Math.sin((2 * Math.PI * i) / RING)
    }
    return {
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
      ringCos,
      ringSin,
      css: [],
      bassAvg: 0,
      env: 0,
      beats: 0,
      dir: 1,
      reduced: typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null,
    } satisfies State
  },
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

    // Drive: bass above its own slow average, and the beat, make one envelope.
    let bass = 0
    const nb = Math.min(BASS_BANDS, frame.bandCount)
    for (let i = 0; i < nb; i++) bass += frame.bands[i]
    bass /= Math.max(1, nb)
    s.bassAvg += (bass - s.bassAvg) * (1 - Math.exp(-dt / 1.5))
    const kick = Math.min(1, Math.max(0, bass - s.bassAvg * 1.08) * 5)
    s.env = Math.max(s.env * Math.exp(-dt / 0.22), kick, frame.beat ? 1 : 0)
    if (frame.beat) {
      s.beats++
      s.dir = spinDirection(s.beats, FLIP_EVERY)
    }

    // Feedback: zoom outward and turn, then decay.
    const env = s.env
    const zoom = reduced ? 1 : Math.exp((0.9 + 3.2 * env) * dt)
    const ang = reduced ? 0 : s.dir * (0.18 + 0.9 * env) * dt
    const decay = reduced ? 0.55 : Math.exp(-dt / 0.3)
    warpStep(s.cur, s.next, bc, br, aspect, zoom, ang, decay, !lite)
    const t = s.cur
    s.cur = s.next
    s.next = t
    const buf = s.cur

    // Draw the waveform ring into the buffer (max, so it never dims what is there).
    const cx = (bc - 1) / 2
    const cy = (br - 1) / 2
    const rad = 0.3 * Math.min(bc, br * aspect) * (1 + 0.18 * env)
    const live = frame.waveLen >= RING
    const gain = Math.min(4, 0.9 / Math.max(frame.waveAmp, 0.12))
    const level = live ? 0.55 + 0.45 * env : 0.3
    const wv = frame.wave
    const per = frame.waveLen / RING
    let px = 0
    let py = 0
    for (let i = 0; i <= RING; i++) {
      const k = i === RING ? 0 : i
      const w = live ? wv[frame.waveStart + Math.floor(k * per)] : 0
      const rr = rad + w * gain * rad * 0.4
      const x = cx + s.ringCos[k] * rr
      const y = cy + (s.ringSin[k] * rr) / aspect
      if (i > 0) {
        const dx = x - px
        const dy = (y - py) * aspect
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))))
        for (let j = 1; j <= n; j++) {
          const u = Math.round(px + (dx * j) / n)
          const v = Math.round(py + ((y - py) * j) / n)
          if (u >= 0 && v >= 0 && u < bc && v < br) {
            const idx = v * bc + u
            if (buf[idx] < level) buf[idx] = level
          }
        }
      }
      px = x
      py = y
    }

    // Colour buckets by counting sort, then one fill per bucket.
    const cells = bc * br
    s.start.fill(0)
    for (let i = 0; i < cells; i++) {
      const v = buf[i]
      const b = rampBucket(v * v, LEVELS, FLOOR)
      s.bucket[i] = b
      s.start[b + 1]++
    }
    for (let b = 0; b < LEVELS; b++) {
      s.start[b + 1] += s.start[b]
      s.fill[b] = s.start[b]
    }
    for (let i = 0; i < cells; i++) {
      const b = s.bucket[i]
      s.order[s.fill[b]++] = i
    }
    const bw = block * cw
    const bh = block * ch
    const gw = cols * cw
    const gh = rows * ch
    for (let b = 1; b < LEVELS; b++) {
      const from = s.start[b]
      const to = s.start[b + 1]
      if (to === from) continue
      g.fillStyle = s.css[b]
      g.beginPath()
      for (let k = from; k < to; k++) {
        const idx = s.order[k]
        const c = idx % bc
        const r = (idx - c) / bc
        const x = c * bw
        const y = r * bh
        g.rect(ox + x, oy + y, Math.min(bw, gw - x), Math.min(bh, gh - y))
      }
      g.fill()
    }
  },
})
