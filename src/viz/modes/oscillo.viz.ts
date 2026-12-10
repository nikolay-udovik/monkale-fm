// Oscillo: the classic oscilloscope, in the style of a 2000s desktop player (original code, no borrowed art).
// One column per text cell. Each column covers the min..max of its slice of the waveform plus the last sample of the column
// before it, so the trace is one connected line with no gaps. The body is a solid fill from the centre line out to that line,
// coloured by amplitude: accent2 for a quiet swing, warn for a medium one, error for a loud one. A faint centre line runs behind
// it, and a slow decay buffer (the last few frames' extent per column) leaves a dim trail.
import { cssLut, mixRgb, rgbCss, type Rgb } from '../color'
import { defineViz } from './types'

/** Ramp steps from quiet to loud. Columns of one step share a fill. */
const STEPS = 10
/** Vertical steps per text row. */
const SUB = 4
/** Trail: seconds for the extent of a column to fall to 1/e. */
const TRAIL_TAU = 0.14
/** Gain limits: the trace is scaled so the recent peak fills about 80% of the half height, never more than this. */
const MAX_GAIN = 5

interface State {
  gen: number
  cols: number
  gain: number
  /** Per column, in -1..1 of the half height, after gain: lowest and highest point. */
  lo: Float32Array
  hi: Float32Array
  /** Decay buffer (trail): the same, falling slowly. */
  tlo: Float32Array
  thi: Float32Array
  /** Ramp step 0..STEPS-1 of each column. */
  step: Uint8Array
  body: string[]
  edge: string[]
  trail: string
  line: string
}

export default defineViz<State>({
  id: 'oscillo',
  label: 'oscillo',
  description: 'A solid, connected oscilloscope trace from the centre line, coloured green, yellow, red by amplitude.',
  needs: 'mono',
  order: 170,
  init: () => ({
    gen: -1,
    cols: 0,
    gain: 1,
    lo: new Float32Array(0),
    hi: new Float32Array(0),
    tlo: new Float32Array(0),
    thi: new Float32Array(0),
    step: new Uint8Array(0),
    body: [],
    edge: [],
    trail: '',
    line: '',
  }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, gap, lite } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    const pal = frame.pal

    if (s.gen !== ctx.gen || s.cols !== cols) {
      s.gen = ctx.gen
      s.cols = cols
      s.lo = new Float32Array(cols)
      s.hi = new Float32Array(cols)
      s.tlo = new Float32Array(cols)
      s.thi = new Float32Array(cols)
      s.step = new Uint8Array(cols)
      const r = pal.rgb
      const stops: Rgb[] = [r.accent2, r.warn, r.error]
      const dim: Rgb[] = [mixRgb(r.bg, r.accent2, 0.42), mixRgb(r.bg, r.warn, 0.42), mixRgb(r.bg, r.error, 0.42)]
      s.edge = cssLut(stops, STEPS)
      s.body = cssLut(dim, STEPS)
      s.trail = rgbCss(mixRgb(r.bg, r.accent2, 0.14))
      s.line = pal.border
    }

    const { wave, waveStart, waveLen } = frame
    const gh = rows * ch
    const mid = oy + Math.floor(gh / 2)
    const stepPx = ch / SUB
    const edgeH = Math.max(2 * gap, Math.round(stepPx))
    const half = Math.max(1, gh / 2 - edgeH - 1)

    // Slice the waveform into columns: min and max of each slice, joined to the previous column's last sample.
    if (waveLen < cols) {
      s.lo.fill(0)
      s.hi.fill(0)
    } else {
      let peak = 0
      let prev = wave[waveStart]
      const per = waveLen / cols
      for (let c = 0; c < cols; c++) {
        const a = waveStart + Math.floor(c * per)
        let b = waveStart + Math.floor((c + 1) * per)
        if (b <= a) b = a + 1
        let mn = prev
        let mx = prev
        for (let k = a; k < b; k++) {
          const v = wave[k]
          if (v < mn) mn = v
          if (v > mx) mx = v
        }
        prev = wave[b - 1]
        s.lo[c] = mn
        s.hi[c] = mx
        const m = Math.max(-mn, mx)
        if (m > peak) peak = m
      }
      // Auto-gain follows the loudest slice, rising at once and easing down.
      const want = Math.min(MAX_GAIN, 0.8 / Math.max(peak, 0.02))
      s.gain = want < s.gain ? want : s.gain + (want - s.gain) * Math.min(1, frame.dt * 2)
      for (let c = 0; c < cols; c++) {
        s.lo[c] = Math.max(-1, s.lo[c] * s.gain)
        s.hi[c] = Math.min(1, s.hi[c] * s.gain)
      }
    }

    const k = Math.exp(-frame.dt / TRAIL_TAU)
    for (let c = 0; c < cols; c++) {
      s.tlo[c] = Math.min(s.lo[c], s.tlo[c] * k)
      s.thi[c] = Math.max(s.hi[c], s.thi[c] * k)
      const amp = Math.max(-s.lo[c], s.hi[c])
      const st = Math.floor(amp * STEPS)
      s.step[c] = st >= STEPS ? STEPS - 1 : st
    }

    // Faint centre line.
    g.fillStyle = s.line
    g.fillRect(ox, mid, cols * cw, Math.max(1, gap))

    // Trail, under the trace: the same solid shape from the decay buffer.
    if (!lite) {
      g.fillStyle = s.trail
      g.beginPath()
      for (let c = 0; c < cols; c++) {
        const yA = mid - snapPx(s.thi[c] * half, stepPx)
        const yB = mid + snapPx(-s.tlo[c] * half, stepPx)
        const y0 = yA < mid ? yA : mid
        const y1 = yB > mid ? yB : mid
        if (y1 > y0) g.rect(ox + c * cw, y0, cw, y1 - y0)
      }
      g.fill()
    }

    // Body (solid from the centre line) then the bright connected edge, one fill per ramp step.
    for (let pass = 0; pass < 2; pass++) {
      for (let st = 0; st < STEPS; st++) {
        let any = false
        g.beginPath()
        for (let c = 0; c < cols; c++) {
          if (s.step[c] !== st) continue
          const yA = mid - snapPx(s.hi[c] * half, stepPx)
          const yB = mid + snapPx(-s.lo[c] * half, stepPx)
          const x = ox + c * cw
          if (pass === 0) {
            const y0 = yA < mid ? yA : mid
            const y1 = yB > mid ? yB : mid
            g.rect(x, y0, cw, y1 - y0 + edgeH)
          } else {
            g.rect(x, yA, cw, yB - yA + edgeH)
          }
          any = true
        }
        if (!any) continue
        g.fillStyle = pass === 0 ? s.body[st] : s.edge[st]
        g.fill()
      }
    }
  },
})

function snapPx(v: number, step: number): number {
  return Math.round(v / step) * step
}
