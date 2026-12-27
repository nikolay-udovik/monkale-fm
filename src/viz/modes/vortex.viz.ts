// Vortex: a spiral tunnel in the spirit of the classic liquid preset visualizers (user, 2026-12-27; an original take). The
// picture flows towards you and turns faster near the middle, so every stroke spirals outwards. A ring of the spectrum (each
// band a spoke, mirrored for symmetry) is painted every frame: the bass pushes the ring out and pulls the zoom, the mids turn
// it, the treble tightens the spiral, and each beat moves the colours one step round the Theme. Silence fades to dark.
import { Flow, flowTable } from '../flow'
import { mixRgb } from '../color'
import { defineViz } from './types'

const LEVELS = 40
const HUES = 48

interface State {
  gen: number
  flow: Flow
  table: Uint32Array
  angle: number
  zoom: number
  turn: number
  twist: number
  shift: number
}

function avg(bands: Float32Array, from: number, to: number): number {
  let s = 0
  for (let i = from; i < to; i++) s += bands[i]
  return to > from ? s / (to - from) : 0
}

export default defineViz<State>({
  id: 'vortex',
  label: 'vortex',
  description: 'A spiral tunnel: the spectrum as a ring that flows outwards and turns with the music, colours cycling on the beat.',
  needs: 'mono',
  order: 176,
  init: () => ({ gen: -1, flow: new Flow(), table: new Uint32Array(LEVELS * HUES), angle: 0, zoom: 0, turn: 0, twist: 0, shift: 0 }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    const f = s.flow
    f.ensure(ctx.lite ? cols * 2 : cols * 3, ctx.lite ? rows * 4 : rows * 6)
    if (s.gen !== ctx.gen) {
      s.gen = ctx.gen
      const r = frame.pal.rgb
      s.table = flowTable(r.bg, [r.accent2, r.accent, r.warn, mixRgb(r.accent, r.fg, 0.5)], LEVELS, HUES)
    }
    const dt = frame.dt
    const b = frame.bands
    const n = frame.bandCount
    const bass = avg(b, 0, Math.max(1, n >> 3))
    const mid = avg(b, n >> 3, n >> 1)
    const treble = avg(b, n >> 1, n)
    const k = Math.min(1, dt * 3)
    s.zoom += (bass * 0.035 + frame.pulse * 0.02 - s.zoom) * k
    s.turn += (0.006 + mid * 0.03 - s.turn) * k
    s.twist += (0.02 + treble * 0.08 - s.twist) * k
    s.angle += dt * (0.4 + mid * 1.2)
    if (frame.beat) s.shift += 3
    s.shift += dt * 2

    // Flow: grow outwards (sample nearer the middle), turn, and twist more near the middle; fade.
    f.step(0.975 - s.zoom, 0.012, s.turn, s.twist, 0.935)

    if (frame.energy > 0.01) {
      const half = Math.min(f.w, f.h) / 2
      const cx = (f.w - 1) / 2
      const cy = (f.h - 1) / 2
      const r0 = half * (0.18 + bass * 0.16)
      const spokes = Math.max(16, n * 2)
      let px = 0
      let py = 0
      // The spectrum round a ring, mirrored (left half the bands, right half the same backwards), joined into one line.
      for (let i = 0; i <= spokes; i++) {
        const j = i % spokes
        const band = j < spokes / 2 ? Math.floor((j / (spokes / 2)) * (n - 1)) : Math.floor(((spokes - j) / (spokes / 2)) * (n - 1))
        const a = (j / spokes) * Math.PI * 2 + s.angle
        const rad = r0 + b[band] * half * 0.38
        const x = cx + Math.cos(a) * rad
        const y = cy + Math.sin(a) * rad
        if (i > 0) f.line(px, py, x, y, 0.7 + frame.pulse * 0.3)
        px = x
        py = y
      }
    }
    f.draw(g, s.table, LEVELS, HUES, s.shift, ox, oy, cols * cw, rows * ch)
  },
})
