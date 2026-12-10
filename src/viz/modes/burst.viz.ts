// Burst: beat-triggered particles, in the style of 2000s desktop-player fireworks (original code, no borrowed art).
// On every detected beat (`frame.beat`, from the shared beat detector) a radial burst leaves the centre, or a random point, sized
// by how hard the beat hit. A fixed pool of 400 particles (struct-of-arrays, never grown) carries them: gravity pulls them down,
// drag slows them, their life runs out. Each leaves a short trail through a decay buffer of cell intensities, and its colour runs
// from hot to cool on the Theme ramp as it ages: error, warn, accent2, then dim accent2. Between beats a faint idle sparkle
// keeps a few cool particles drifting.
//
// Cost: the pool and one Float32Array trail buffer, one value per cell (blocks of 2 x 2 or more on very large canvases, and
// whenever `lite` is set, which also thins the bursts). prefers-reduced-motion keeps the bursts but makes them smaller, slower,
// without trails and without the idle sparkle.
import { cssLut, mixRgb, type Rgb } from '../color'
import { ParticlePool, beatStrength, bucketCells, fillBuckets, reducedMotionQuery, stampCell, warpBlock } from '../classic'
import { defineViz } from './types'

/** Pool size: about two or three full bursts at once. */
const POOL = 400
const MAX_CELLS = 14_000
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
  block: number
  bc: number
  br: number
  pool: ParticlePool
  trail: Float32Array
  bucket: Uint8Array
  start: Uint32Array
  fill: Uint32Array
  order: Uint32Array
  css: string[]
  bassAvg: number
  sparkAcc: number
  beats: number
  reduced: MediaQueryList | null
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
    block: 1,
    bc: 0,
    br: 0,
    pool: new ParticlePool(POOL),
    trail: new Float32Array(0),
    bucket: new Uint8Array(0),
    start: new Uint32Array(LEVELS + 1),
    fill: new Uint32Array(LEVELS),
    order: new Uint32Array(0),
    css: [],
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
      const block = Math.max(lite ? 2 : 1, warpBlock(cols, rows, MAX_CELLS))
      s.gen = ctx.gen
      s.lite = lite
      const bc = Math.ceil(cols / block)
      const br = Math.ceil(rows / block)
      if (bc !== s.bc || br !== s.br || cols !== s.cols || rows !== s.rows) {
        s.trail = new Float32Array(bc * br)
        s.bucket = new Uint8Array(bc * br)
        s.order = new Uint32Array(bc * br)
        s.pool.clear() // positions are in canvas units: keep them only for the size they were made for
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

    const { bc, br, block, pool } = s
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
    const bx = 1 / block // world x to buffer column
    const by = 1 / (block * aspect) // world y to buffer row
    for (let i = 0; i < pool.cap; i++) {
      const life = pool.life[i]
      if (life <= 0) continue
      // Hot when young, cool when old: the level is the ramp position.
      const level = pool.amp[i] * (0.2 + 0.8 * (life / pool.span[i]))
      const x = pool.x[i]
      const y = pool.y[i]
      const dx = pool.vx[i] * dt
      const dy = pool.vy[i] * dt
      const steps = reduced ? 1 : Math.min(6, Math.max(1, Math.ceil(Math.max(Math.abs(dx) * bx, Math.abs(dy) * by))))
      for (let q = 0; q < steps; q++) {
        const f = steps === 1 ? 0 : q / steps
        stampCell(trail, bc, br, (x - dx * f) * bx - 0.5, (y - dy * f) * by - 0.5, level)
      }
    }

    bucketCells(trail, cells, LEVELS, FLOOR, false, s.bucket, s.start, s.fill, s.order)
    fillBuckets(g, ox, oy, cw, ch, cols, rows, block, bc, LEVELS, s.start, s.order, s.css)
  },
})
