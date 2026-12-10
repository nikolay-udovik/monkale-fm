// Radial: the spectrum bent into a ring. Each band is a spoke of dots from an inner circle; low frequencies sit at the top
// and the ring mirrors left and right. Dots sit on the 2x4-per-cell grid, so the ring reads like braille art.
import { dotDims, dotRect } from '../cells'
import { defineViz } from './types'

/** Spokes around the full circle (half per side, mirrored). */
const SPOKES = 96

interface State {
  cos: Float32Array
  sin: Float32Array
}

export default defineViz<State>({
  id: 'radial',
  label: 'radial',
  description: 'The spectrum as a ring of spokes, bass at the top, mirrored left and right.',
  needs: 'mono',
  order: 130,
  init: () => {
    const cos = new Float32Array(SPOKES)
    const sin = new Float32Array(SPOKES)
    for (let i = 0; i < SPOKES; i++) {
      const a = (2 * Math.PI * i) / SPOKES
      cos[i] = Math.sin(a) // x: 0 at the top, turning clockwise
      sin[i] = -Math.cos(a) // y: up is negative
    }
    return { cos, sin }
  },
  render(frame, ctx) {
    const { g, grid, gap } = ctx
    const { dotCols, dotRows } = dotDims(grid)
    const cx = (dotCols - 1) / 2
    const cy = (dotRows - 1) / 2
    const maxR = Math.min(cx, cy) * 0.96
    const r0 = maxR * (0.28 + 0.06 * frame.pulse)
    const span = maxR - r0
    const s = ctx.state
    const half = SPOKES / 2
    const levels = frame.bands
    const peaks = frame.peaks

    // Inner circle: plain muted dots.
    g.fillStyle = frame.pal.border
    g.beginPath()
    const ringSteps = Math.max(24, Math.ceil(r0 * 2 * Math.PI))
    for (let k = 0; k < ringSteps; k++) {
      const a = (2 * Math.PI * k) / ringSteps
      const gx = Math.round(cx + Math.sin(a) * r0)
      const gy = Math.round(cy - Math.cos(a) * r0)
      if (gx < 0 || gy < 0 || gx >= dotCols || gy >= dotRows) continue
      const d = dotRect(grid, gx, gy, gap)
      g.rect(d[0], d[1], d[2], d[3])
    }
    g.fill()

    // Spokes: two colours by level (accent2 up to 60%, accent above), batched in two fills.
    for (let pass = 0; pass < 2; pass++) {
      g.fillStyle = pass === 0 ? frame.pal.accent2 : frame.pal.accent
      g.beginPath()
      for (let i = 0; i < SPOKES; i++) {
        const band = Math.min(frame.bandCount - 1, Math.floor(((i < half ? i : SPOKES - 1 - i) / half) * (frame.bandCount - 1)))
        const level = levels[band]
        const len = Math.round(level * span)
        const from = pass === 0 ? 0 : Math.round(0.6 * span)
        const to = pass === 0 ? Math.min(len, Math.round(0.6 * span)) : len
        for (let d = from; d < to; d++) {
          const rr = r0 + 1 + d
          const gx = Math.round(cx + s.cos[i] * rr)
          const gy = Math.round(cy + s.sin[i] * rr)
          if (gx < 0 || gy < 0 || gx >= dotCols || gy >= dotRows) continue
          const dr = dotRect(grid, gx, gy, gap)
          g.rect(dr[0], dr[1], dr[2], dr[3])
        }
      }
      g.fill()
    }

    // Peak caps: one fg dot per spoke.
    g.fillStyle = frame.pal.fg
    g.beginPath()
    for (let i = 0; i < SPOKES; i++) {
      const band = Math.min(frame.bandCount - 1, Math.floor(((i < half ? i : SPOKES - 1 - i) / half) * (frame.bandCount - 1)))
      const p = peaks[band]
      if (p < 0.03) continue
      const rr = r0 + 1 + Math.round(p * span)
      const gx = Math.round(cx + s.cos[i] * rr)
      const gy = Math.round(cy + s.sin[i] * rr)
      if (gx < 0 || gy < 0 || gx >= dotCols || gy >= dotRows) continue
      const dr = dotRect(grid, gx, gy, gap)
      g.rect(dr[0], dr[1], dr[2], dr[3])
    }
    g.fill()
  },
})
