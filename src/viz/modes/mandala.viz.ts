// Mandala: a six-fold kaleidoscope of flowing light in the spirit of the classic liquid preset visualizers (user, 2026-12-27; an
// original take). The field is folded into one mirrored wedge, so whatever is painted repeats six times round the middle and
// drifts outwards as it fades. The waveform is painted as a looping figure (the signal against itself a moment later), the
// bass pushes the flow outwards, the mids turn it, each beat sends a ring of light out and steps the colours. Silence fades.
import { Flow, flowTable } from '../flow'
import { mixRgb } from '../color'
import { defineViz } from './types'

const LEVELS = 40
const HUES = 48
const FOLDS = 6
/** Samples between the two readings of the waveform that draw the figure. */
const LAG = 48

interface State {
  gen: number
  flow: Flow
  table: Uint32Array
  angle: number
  push: number
  turn: number
  shift: number
  ring: number
}

/** Fold an offset into one mirrored wedge of 360/FOLDS degrees: the kaleidoscope. */
function fold(x: number, y: number, out: Float32Array): void {
  const r = Math.sqrt(x * x + y * y)
  const wedge = (Math.PI * 2) / FOLDS
  let a = Math.atan2(y, x)
  a = ((a % wedge) + wedge) % wedge
  if (a > wedge / 2) a = wedge - a
  out[0] = Math.cos(a) * r
  out[1] = Math.sin(a) * r
}

function avg(bands: Float32Array, from: number, to: number): number {
  let s = 0
  for (let i = from; i < to; i++) s += bands[i]
  return to > from ? s / (to - from) : 0
}

export default defineViz<State>({
  id: 'mandala',
  label: 'mandala',
  description: 'A six-fold kaleidoscope of flowing light: the waveform as a figure repeated round the middle, rings on the beat.',
  needs: 'mono',
  order: 177,
  init: () => ({ gen: -1, flow: new Flow(), table: new Uint32Array(LEVELS * HUES), angle: 0, push: 0, turn: 0, shift: 0, ring: 0 }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    const f = s.flow
    f.ensure(ctx.lite ? cols * 2 : cols * 3, ctx.lite ? rows * 4 : rows * 6, fold)
    if (s.gen !== ctx.gen) {
      s.gen = ctx.gen
      const r = frame.pal.rgb
      s.table = flowTable(r.bg, [r.accent, mixRgb(r.accent, r.warn, 0.5), r.accent2, r.fg], LEVELS, HUES)
    }
    const dt = frame.dt
    const b = frame.bands
    const n = frame.bandCount
    const bass = avg(b, 0, Math.max(1, n >> 3))
    const mid = avg(b, n >> 3, n >> 1)
    const k = Math.min(1, dt * 3)
    s.push += (bass * 0.03 + frame.pulse * 0.02 - s.push) * k
    s.turn += ((mid - 0.2) * 0.025 - s.turn) * k
    s.angle += dt * (0.25 + mid * 0.8)
    if (frame.beat) {
      s.shift += 4
      s.ring = 1
    }
    s.shift += dt * 1.5
    s.ring = Math.max(0, s.ring - dt * 3)

    // Flow outwards (sample farther in) and turn; a slow fade keeps the lace.
    f.step(0.985 - s.push, -0.01, s.turn, 0.01, 0.94)

    const half = Math.min(f.w, f.h) / 2
    const cx = (f.w - 1) / 2
    const cy = (f.h - 1) / 2
    const len = frame.waveLen
    if (len > LAG && frame.energy > 0.01) {
      const wave = frame.wave
      const st = frame.waveStart
      const gain = 0.45 / Math.max(0.05, frame.waveAmp)
      const steps = ctx.lite ? 140 : 280
      const ca = Math.cos(s.angle)
      const sa = Math.sin(s.angle)
      let px = 0
      let py = 0
      for (let i = 0; i < steps; i++) {
        const j = st + Math.floor((i / steps) * (len - LAG))
        const u = wave[j] * gain * half * 0.55
        const v = wave[j + LAG] * gain * half * 0.55
        // The figure, turned slowly and set a little off the middle so the fold makes petals.
        const x = cx + half * 0.25 + u * ca - v * sa
        const y = cy + u * sa + v * ca
        if (i > 0) f.line(px, py, x, y, 0.75)
        px = x
        py = y
      }
    }
    // A beat sends a ring of light out from the middle.
    if (s.ring > 0) {
      const rad = half * (0.15 + (1 - s.ring) * 0.5)
      for (let i = 0; i < 90; i++) {
        const a = (i / 90) * Math.PI * 2
        f.plot(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 0.9 * s.ring)
      }
    }
    f.draw(g, s.table, LEVELS, HUES, s.shift, ox, oy, cols * cw, rows * ch)
  },
})
