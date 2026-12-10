// Goniometer: the stereo image as a Lissajous plot on the dot grid. Mid runs up, side runs across:
// a mono signal is a vertical line, a wide stereo signal fills the diamond, out-of-phase material leans sideways.
import { dotDims, dotRect } from '../cells'
import { defineViz } from './types'

/** Plot at most this many sample pairs per frame. */
const POINTS = 512
const SQRT1_2 = Math.SQRT1_2

interface State {
  cols: number
  rows: number
  /** Brightness per dot, 0..255, decaying: the phosphor-style trail, in three flat steps. */
  heat: Uint8Array
  gain: number
}

export default defineViz<State>({
  id: 'goniometer',
  label: 'goniometer',
  description: 'The stereo image as a Lissajous plot: width, balance and phase at a glance.',
  needs: 'stereo',
  order: 110,
  init: () => ({ cols: 0, rows: 0, heat: new Uint8Array(0), gain: 1 }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, gap, font } = ctx
    const { dotCols, dotRows } = dotDims(grid)
    if (s.cols !== dotCols || s.rows !== dotRows) {
      s.cols = dotCols
      s.rows = dotRows
      s.heat = new Uint8Array(dotCols * dotRows)
    }
    const heat = s.heat
    const n = heat.length
    for (let i = 0; i < n; i++) heat[i] = (heat[i] * 205) >> 8 // about 0.8 per frame

    const cx = (dotCols - 1) / 2
    const cy = (dotRows - 1) / 2
    const half = Math.min(cx, cy) * 0.95
    const count = Math.min(POINTS, frame.samples)
    const stride = frame.samples > POINTS ? Math.floor(frame.samples / POINTS) : 1
    let peak = 0
    for (let k = 0; k < count; k++) {
      const i = k * stride
      const l = frame.left[i]
      const r = frame.right[i]
      const a = l < 0 ? -l : l
      const b = r < 0 ? -r : r
      if (a > peak) peak = a
      if (b > peak) peak = b
    }
    // Auto-gain so quiet streams still fill the plot.
    const want = peak > 0.01 ? Math.min(4, 0.85 / peak) : 1
    s.gain += (want - s.gain) * 0.08
    const k = half * s.gain * SQRT1_2
    for (let j = 0; j < count; j++) {
      const i = j * stride
      const l = frame.left[i]
      const r = frame.right[i]
      const gx = Math.round(cx + (r - l) * k)
      const gy = Math.round(cy - (l + r) * k)
      if (gx < 0 || gy < 0 || gx >= dotCols || gy >= dotRows) continue
      heat[gy * dotCols + gx] = 255
    }

    // Guides: a faint cross, one dot every 4 dots.
    g.fillStyle = frame.pal.border
    g.beginPath()
    const mx = Math.round(cx)
    const my = Math.round(cy)
    for (let y = 0; y < dotRows; y += 4) {
      const d = dotRect(grid, mx, y, gap)
      g.rect(d[0], d[1], d[2], d[3])
    }
    for (let x = 0; x < dotCols; x += 4) {
      const d = dotRect(grid, x, my, gap)
      g.rect(d[0], d[1], d[2], d[3])
    }
    g.fill()

    // Three flat brightness steps: old, fading, fresh.
    const colors = [frame.pal.muted, frame.pal.accent2, frame.pal.accent]
    for (let level = 0; level < 3; level++) {
      const lo = level === 0 ? 24 : level === 1 ? 100 : 190
      const hi = level === 0 ? 100 : level === 1 ? 190 : 256
      g.fillStyle = colors[level]
      g.beginPath()
      for (let i = 0; i < n; i++) {
        const h = heat[i]
        if (h < lo || h >= hi) continue
        const d = dotRect(grid, i % dotCols, (i / dotCols) | 0, gap)
        g.rect(d[0], d[1], d[2], d[3])
      }
      g.fill()
    }

    // Axis labels in the corners: L and R sit on the diagonals, M and S on the axes.
    g.font = font
    g.fillStyle = frame.pal.muted
    g.textBaseline = 'top'
    g.textAlign = 'left'
    g.fillText('L', grid.ox + grid.cw, grid.oy)
    g.textAlign = 'right'
    g.fillText('R', grid.ox + grid.cols * grid.cw - grid.cw, grid.oy)
    g.textBaseline = 'alphabetic'
    g.textAlign = 'start'
    if (!frame.stereo && frame.samples > 0) {
      g.fillStyle = frame.pal.muted
      g.textAlign = 'center'
      g.textBaseline = 'bottom'
      g.fillText('mono source', grid.ox + (grid.cols * grid.cw) / 2, grid.oy + grid.rows * grid.ch)
      g.textBaseline = 'alphabetic'
      g.textAlign = 'start'
    }
  },
})
