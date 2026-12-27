// Burst: beat-triggered particles, in the style of 2000s desktop-player fireworks (original code, no borrowed art).
// On every detected beat (`frame.beat`, from the shared beat detector) a radial burst leaves the centre, or a random point, sized
// by how hard the beat hit. A fixed pool of 400 particles (struct-of-arrays, never grown) carries them: gravity pulls them down,
// drag slows them, their life runs out. Each leaves a short trail through a decay buffer of cell intensities, and its colour runs
// from hot to cool on the Theme ramp as it ages: error, warn, accent2, then dim accent2. Between beats a faint idle sparkle
// keeps a few cool particles drifting.
//
// Cost: the pool and one Float32Array trail buffer at 3 x 6 samples per cell (user, 2026-12-27: whole-cell sparks were "too
// pixel, the eyes ache"; 2 x 4 on very large canvases and when `lite` is set, which also thins the bursts), coloured into one
// small image drawn over the grid. prefers-reduced-motion keeps the bursts but makes them smaller, slower, without trails and
// without the idle sparkle.
import { gradientLut, mixRgb, type Rgb } from '../color'
import { ParticlePool, beatStrength, rampBucket, reducedMotionQuery } from '../classic'
import { CellImage } from '../draw-kit'
import { defineViz } from './types'

/** Pool size: about two or three full bursts at once. */
const POOL = 400
/** Most trail samples: past this the samples per cell drop from 3 x 6 to 2 x 4. */
const MAX_SAMPLES = 140_000
const LEVELS = 12
const FLOOR = 0.07
const BASS_BANDS = 28
/** Seconds for a trail to fall to 1/e. */
const TRAIL_TAU = 0.16
/** Drag (1/s) and gravity (in screen heights per second squared). */
const DRAG = 1.2
const GRAVITY = 0.35
/** Sparkles per second at silence and at full loudness. */
const SPARK_MIN = 4
const SPARK_MAX = 16
/** Most sparkles in one frame. */
const SPARK_FRAME = 3

interface State {
  gen: number
  lite: boolean
  cols: number
  rows: number
  /** Trail samples per cell, across and down, and the trail buffer's size. */
  sx: number
  sy: number
  bc: number
  br: number
  pool: ParticlePool
  trail: Float32Array
  img: CellImage
  /** Colours by ramp step; step 0 is see-through. */
  lut: Uint32Array
  bassAvg: number
  sparkAcc: number
  beats: number
  reduced: MediaQueryList | null
}

/** A soft spark at (x, y) in samples: the level at its centre, a little less on its four sides. Off-buffer parts are skipped. */
function spark(buf: Float32Array, bc: number, br: number, x: number, y: number, level: number): void {
  const u = Math.round(x)
  const v = Math.round(y)
  if (u < 1 || v < 1 || u >= bc - 1 || v >= br - 1) return
  const i = v * bc + u
  if (buf[i] < level) buf[i] = level
  const side = level * 0.6
  if (buf[i - 1] < side) buf[i - 1] = side
  if (buf[i + 1] < side) buf[i + 1] = side
  if (buf[i - bc] < side) buf[i - bc] = side
  if (buf[i + bc] < side) buf[i + bc] = side
}

export default defineViz<State>({
  id: 'burst',
  label: 'burst',
  description: 'Beat-triggered particle bursts with gravity, drag and cell trails, cooling from hot to cool as they age.',
  needs: 'mono',
  order: 220,
  init: () => ({
    gen: -1,
    lite: false,
    cols: 0,
    rows: 0,
    sx: 3,
    sy: 6,
    bc: 0,
    br: 0,
    pool: new ParticlePool(POOL),
    trail: new Float32Array(0),
    img: new CellImage(),
    lut: new Uint32Array(LEVELS),
    bassAvg: 0,
    sparkAcc: 0,
    beats: 0,
    reduced: reducedMotionQuery(),
  }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, lite, rng } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    const pal = frame.pal
    const dt = frame.dt

    if (s.gen !== ctx.gen || s.cols !== cols || s.rows !== rows || s.lite !== lite) {
      const fine = !lite && cols * 3 * rows * 6 <= MAX_SAMPLES
      const sx = fine ? 3 : 2
      const sy = fine ? 6 : 4
      s.gen = ctx.gen
      s.lite = lite
      const bc = cols * sx
      const br = rows * sy
      if (bc !== s.bc || br !== s.br || cols !== s.cols || rows !== s.rows) {
        s.trail = new Float32Array(bc * br)
        s.img.ensure(bc, br)
        s.pool.clear() // positions are in canvas units: keep them only for the size they were made for
      }
      s.cols = cols
      s.rows = rows
      s.sx = sx
      s.sy = sy
      s.bc = bc
      s.br = br
      const r = pal.rgb
      const stops: Rgb[] = [mixRgb(r.bg, r.accent2, 0.3), r.accent2, r.warn, r.error]
      s.lut = gradientLut(stops, LEVELS)
      s.lut[0] = 0 // the background stays see-through
    }

    const { bc, br, pool } = s
    const aspect = ch / cw
    const reduced = s.reduced !== null && s.reduced.matches
    // The world is measured in cell widths: `cols` wide, `rows * aspect` tall, y down.
    const worldW = cols
    const worldH = rows * aspect
    const scale = Math.min(worldW * 0.5, worldH)

    // Beat strength from the bass against its own slow average, and the loudness.
    let bass = 0
    const nb = Math.min(BASS_BANDS, frame.bandCount)
    for (let i = 0; i < nb; i++) bass += frame.bands[i]
    bass /= Math.max(1, nb)
    s.bassAvg += (bass - s.bassAvg) * (1 - Math.exp(-dt / 1.5))

    if (frame.beat) {
      s.beats++
      const strength = beatStrength(bass, s.bassAvg, frame.energy)
      // Every third burst leaves from a random point in the middle of the pane; the rest from the centre.
      let ox0 = worldW / 2
      let oy0 = worldH / 2
      if (s.beats % 3 === 0) {
        ox0 = worldW * (0.2 + 0.6 * rng.next())
        oy0 = worldH * (0.25 + 0.5 * rng.next())
      }
      const count = Math.round((40 + 150 * strength) * (lite ? 0.6 : 1) * (reduced ? 0.4 : 1))
      const speed = scale * (0.55 + 0.6 * strength) * (reduced ? 0.45 : 1)
      for (let i = 0; i < count; i++) {
        const a = rng.next() * 2 * Math.PI
        const v = speed * (0.25 + 0.75 * rng.next())
        const life = (0.9 + 1.0 * rng.next()) * (0.7 + 0.3 * strength)
        pool.spawn(ox0, oy0, Math.cos(a) * v, Math.sin(a) * v, life, 1)
      }
    }

    // Idle sparkle: a few faint, cool, short-lived particles that drift up.
    if (!reduced) {
      s.sparkAcc += (SPARK_MIN + (SPARK_MAX - SPARK_MIN) * Math.min(1, frame.energy * 2)) * dt
      let made = 0
      while (s.sparkAcc >= 1) {
        s.sparkAcc -= 1
        if (made++ >= SPARK_FRAME) continue
        pool.spawn(rng.next() * worldW, rng.next() * worldH, (rng.next() - 0.5) * 2, -(0.5 + rng.next()) * 2.5, 0.4 + 0.5 * rng.next(), 0.4)
      }
    } else {
      s.sparkAcc = 0
    }

    // Trails fade, particles move, then every live particle is drawn (with a few steps from where it was) into the trail buffer.
    const trail = s.trail
    const k = reduced ? 0.1 : Math.exp(-dt / TRAIL_TAU)
    const cells = bc * br
    for (let i = 0; i < cells; i++) trail[i] *= k
    pool.step(dt, GRAVITY * worldH, DRAG)
    const bx = s.sx // world x (cell widths) to buffer column
    const by = s.sy / aspect // world y to buffer row
    for (let i = 0; i < pool.cap; i++) {
      const life = pool.life[i]
      if (life <= 0) continue
      // Hot when young, cool when old: the level is the ramp position.
      const level = pool.amp[i] * (0.2 + 0.8 * (life / pool.span[i]))
      const x = pool.x[i]
      const y = pool.y[i]
      const dx = pool.vx[i] * dt
      const dy = pool.vy[i] * dt
      const steps = reduced ? 1 : Math.min(12, Math.max(1, Math.ceil(Math.max(Math.abs(dx) * bx, Math.abs(dy) * by))))
      for (let q = 0; q < steps; q++) {
        const f = steps === 1 ? 0 : q / steps
        spark(trail, bc, br, (x - dx * f) * bx - 0.5, (y - dy * f) * by - 0.5, level)
      }
    }

    // Colour the trail into the image (step 0 see-through) and draw it over the grid, without smoothing.
    const px = s.img.px32
    const lut = s.lut
    for (let i = 0; i < cells; i++) px[i] = lut[rampBucket(trail[i], LEVELS, FLOOR)]
    s.img.blit(g, ox, oy, cols * cw, rows * ch)
  },
})
