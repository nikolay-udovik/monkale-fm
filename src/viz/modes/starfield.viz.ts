// Starfield: a flight through stars. Speed follows the loudness, a beat kicks a warp: stars stretch into dotted trails.
// Far stars are single dots, near ones grow to whole cells; everything lands on the dot grid.
import { dotDims, dotRect } from '../cells'
import type { Rng } from '../draw-kit'
import { defineViz } from './types'

const STARS = 180
const Z_NEAR = 0.04

interface State {
  x: Float32Array
  y: Float32Array
  z: Float32Array
  warp: number
}

function respawn(s: State, i: number, rng: Rng, far: boolean): void {
  s.x[i] = rng.next() * 2 - 1
  s.y[i] = rng.next() * 2 - 1
  s.z[i] = far ? 1 : Z_NEAR + rng.next() * (1 - Z_NEAR)
}

export default defineViz<State>({
  id: 'starfield',
  label: 'starfield',
  description: 'Flying through stars: loudness sets the speed and every beat kicks a warp.',
  needs: 'mono',
  order: 150,
  init: (ctx) => {
    const s: State = { x: new Float32Array(STARS), y: new Float32Array(STARS), z: new Float32Array(STARS), warp: 0 }
    ctx.rng.seed(5)
    for (let i = 0; i < STARS; i++) respawn(s, i, ctx.rng, false)
    return s
  },
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, gap } = ctx
    const { dotCols, dotRows } = dotDims(grid)
    const cx = (dotCols - 1) / 2
    const cy = (dotRows - 1) / 2
    const count = ctx.lite ? STARS >> 1 : STARS
    // The warp eases back after each beat.
    s.warp = Math.max(frame.pulse, s.warp - frame.dt * 2.5)
    const speed = 0.18 + frame.energy * 1.3 + s.warp * 1.4
    const reach = Math.max(cx, cy) * 1.1

    // Move every star once, then draw in three depth bands, far to near, each a flat colour and one fill.
    for (let i = 0; i < count; i++) {
      s.z[i] -= speed * frame.dt
      if (s.z[i] <= Z_NEAR) respawn(s, i, ctx.rng, true)
    }
    const tones = [frame.pal.muted, frame.pal.fg, frame.pal.accent]
    for (let band = 0; band < 3; band++) {
      g.fillStyle = tones[band]
      g.beginPath()
      for (let i = 0; i < count; i++) {
        const z = s.z[i]
        const depth = z > 0.66 ? 0 : z > 0.33 ? 1 : 2
        if (depth !== band) continue
        const gx = Math.round(cx + (s.x[i] / z) * reach * 0.5)
        const gy = Math.round(cy + (s.y[i] / z) * reach * 0.5)
        if (gx < 0 || gy < 0 || gx >= dotCols || gy >= dotRows) continue
        // Near stars grow: 1 dot, a 1x2 block, then a whole cell (2x4 dots).
        const w = depth === 2 ? 2 : 1
        const h = depth === 2 ? 4 : depth === 1 ? 2 : 1
        for (let dy = 0; dy < h; dy++) {
          for (let dx = 0; dx < w; dx++) {
            const x = gx + dx
            const y = gy + dy
            if (x >= dotCols || y >= dotRows) continue
            const d = dotRect(grid, x, y, gap)
            g.rect(d[0], d[1], d[2], d[3])
          }
        }
        // Warp trail: dots from the star back towards the centre.
        if (s.warp > 0.25) {
          const steps = Math.round(s.warp * (2 + depth * 3))
          for (let k = 1; k <= steps; k++) {
            const zt = z + k * 0.012 * speed
            const tx = Math.round(cx + (s.x[i] / zt) * reach * 0.5)
            const ty = Math.round(cy + (s.y[i] / zt) * reach * 0.5)
            if (tx < 0 || ty < 0 || tx >= dotCols || ty >= dotRows) continue
            const d = dotRect(grid, tx, ty, gap)
            g.rect(d[0], d[1], d[2], d[3])
          }
        }
      }
      g.fill()
    }
  },
})
