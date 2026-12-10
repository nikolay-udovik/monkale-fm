// Analyzer: the classic thin-bar spectrum analyzer, in the style of a 2000s desktop player (original code, no borrowed art).
// Narrow one-cell bars with a one-cell gap, log-spaced bands, quarter-cell height steps, fast rise and smooth fall. A peak dot
// per bar holds briefly and then falls under gravity. Colour comes from the row a segment sits in: accent2 at the bottom, warn
// in the middle, error at the top (the Theme ramp), so every Theme gets its own fire-gradient bars.
import { BANDS } from '../analysis'
import { barLayout, mapBars, quantise, stepBar, stepPeaks, stepsPerRow } from '../classic'
import { cssLut, mixRgb, type Rgb } from '../color'
import { defineViz } from './types'

/** Most bars drawn: more than this is noise at one cell wide on a very wide screen. */
const MAX_BARS = 96
/** Fewest quantised levels a bar can show, however short the canvas. */
const MIN_LEVELS = 16

interface State {
  gen: number
  cols: number
  rows: number
  lite: boolean
  n: number
  x0: number
  steps: number
  target: Float32Array
  level: Float32Array
  peak: Float32Array
  vel: Float32Array
  hold: Float32Array
  /** Row colours, bottom row first: accent2 -> warn -> error. */
  rowCss: string[]
}

function alloc(s: State, n: number): void {
  s.target = new Float32Array(n)
  s.level = new Float32Array(n)
  s.peak = new Float32Array(n)
  s.vel = new Float32Array(n)
  s.hold = new Float32Array(n)
}

export default defineViz<State>({
  id: 'analyzer',
  label: 'analyzer',
  description: 'Thin spectrum bars with falling peak dots and a green, yellow, red height gradient.',
  needs: 'mono',
  order: 160,
  init: () => {
    const s = { gen: -1, cols: 0, rows: 0, lite: false, n: 0, x0: 0, steps: 4, rowCss: [] } as unknown as State
    alloc(s, 0)
    return s
  },
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, gap, lite } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    const pal = frame.pal

    if (s.gen !== ctx.gen || s.cols !== cols || s.rows !== rows || s.lite !== lite) {
      const old = s.n
      const lay = barLayout(cols, lite ? 32 : MAX_BARS)
      s.gen = ctx.gen
      s.cols = cols
      s.rows = rows
      s.lite = lite
      s.n = lay.n
      s.x0 = lay.x0
      s.steps = stepsPerRow(rows, MIN_LEVELS)
      if (old !== lay.n) alloc(s, lay.n)
      const r = pal.rgb
      const stops: Rgb[] = [r.accent2, mixRgb(r.accent2, r.warn, 0.5), r.warn, mixRgb(r.warn, r.error, 0.5), r.error]
      s.rowCss = cssLut(stops, Math.max(2, rows))
    }

    const n = s.n
    const dt = frame.dt
    mapBars(frame.bands, frame.bandCount || BANDS, s.target, n)
    for (let i = 0; i < n; i++) s.level[i] = stepBar(s.level[i], s.target[i], dt)
    stepPeaks(s.peak, s.vel, s.hold, s.level, n, dt)

    const base = oy + rows * ch
    const sub = ch / s.steps
    const total = rows * s.steps
    // Segments row by row, so one fill per row colour.
    for (let r = 0; r < rows; r++) {
      const rowLo = r * s.steps
      let any = false
      g.beginPath()
      for (let i = 0; i < n; i++) {
        const q = quantise(s.level[i], total)
        const cover = q - rowLo
        if (cover <= 0) continue
        const lit = cover >= s.steps ? s.steps : cover
        const h = Math.round(lit * sub)
        const full = lit === s.steps
        const y = base - Math.round(r * ch) - h
        g.rect(ox + (s.x0 + 2 * i) * cw, y, cw, full ? Math.max(1, h - gap) : h)
        any = true
      }
      if (!any) break // rows above the tallest bar are empty
      g.fillStyle = s.rowCss[r < s.rowCss.length ? r : s.rowCss.length - 1]
      g.fill()
    }

    // Peak dots: one quarter cell high, drawn on the step above the bar.
    const dotH = Math.max(gap, Math.round(sub))
    g.fillStyle = pal.fg
    g.beginPath()
    for (let i = 0; i < n; i++) {
      const pq = quantise(s.peak[i], total)
      if (pq <= 0) continue
      const y = base - Math.round(pq * sub)
      g.rect(ox + (s.x0 + 2 * i) * cw, y, cw, dotH)
    }
    g.fill()
  },
})
