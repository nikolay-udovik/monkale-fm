// Skyline: a synthwave night city (user, 2026-12-27: "make it stylish, with some vibe; now it is boring"). A sky that warms
// toward the horizon, stars twinkling with the treble, a big striped retro sun breathing with the bass, a far skyline in front
// of it, and near towers that rise with their frequency bands (bass in the middle), neon roof edges, windows lit by the
// level, a tower flashing and the beacons blinking on each beat. Below, a neon grid floor rushes toward you, faster with the
// loudness, flaring on the beat. Drawn on the 2x4 dot grid: one colour index per dot, one image per frame, the gaps between
// dots cut back in.
import { BANDS } from '../analysis'
import { dotDims } from '../cells'
import { mixRgb, packAbgr, type Rgb } from '../color'
import { CellImage, type Rng } from '../draw-kit'
import { defineViz } from './types'

const C_SKY1 = 1
const C_SKY2 = 2
const C_SKY3 = 3
const C_STAR = 4
const C_SUN_TOP = 5
const C_SUN_MID = 6
const C_SUN_LOW = 7
const C_FAR_CITY = 8
const C_TOWER = 9
const C_ROOF = 10
const C_WIN = 11
const C_WIN2 = 12
const C_WIN_FLASH = 13
const C_BEACON = 14
const C_FLOOR = 15
const C_GRID = 16
const C_GRID_HOT = 17
const C_HORIZON = 18
const COLOURS = 19
/** Towers at most (bands are shared out among them). */
const MAX_TOWERS = 48

interface State {
  gen: number
  dc: number
  dr: number
  buf: Uint8Array
  img: CellImage
  colours: Uint32Array
  /** The far skyline's top per column. */
  far: Int16Array
  /** Near towers: first column, width, band, shortest height, smoothed height (dots). */
  tx: Int16Array
  tw: Int16Array
  tband: Uint8Array
  tbase: Int16Array
  th: Float32Array
  towers: number
  /** Stars: positions (fixed) as dot indices. */
  stars: Int32Array
  /** The grid floor's travel (0..1 per line spacing), the sun's stripe drift, the tower that flashes on this beat. */
  travel: number
  stripe: number
  flash: number
  flashAge: number
}

function hash(a: number, b: number): number {
  let v = (a * 374761393 + b * 668265263) | 0
  v = (v ^ (v >>> 13)) * 1274126177
  return ((v ^ (v >>> 16)) >>> 0) & 255
}

function layout(s: State, dc: number, dr: number, rng: Rng): void {
  rng.seed(7)
  s.dc = dc
  s.dr = dr
  s.buf = new Uint8Array(dc * dr)
  s.img.ensure(dc, dr)
  s.far = new Int16Array(dc)
  const horizon = Math.round(dr * 0.62)
  // The far skyline: blocks of varied height, a little below the sun's middle.
  for (let x = 0; x < dc; ) {
    const w = 3 + Math.floor(rng.next() * 7)
    const h = Math.round(dr * (0.05 + rng.next() * 0.14))
    for (let k = 0; k < w && x < dc; k++, x++) s.far[x] = horizon - h
  }
  // Near towers across the width, a dot apart.
  let x = 0
  let n = 0
  while (x < dc - 3 && n < MAX_TOWERS) {
    const w = Math.min(dc - x, 5 + Math.floor(rng.next() * 8))
    s.tx[n] = x
    s.tw[n] = w
    s.tbase[n] = Math.round(dr * (0.06 + rng.next() * 0.1))
    s.th[n] = s.tbase[n]
    x += w + 1 + Math.floor(rng.next() * 2)
    n++
  }
  s.towers = n
  // Bass in the middle: the distance from the centre picks the band, so the tallest towers rise in the centre.
  for (let i = 0; i < n; i++) {
    const mid = s.tx[i] + s.tw[i] / 2
    const d = Math.abs(mid - dc / 2) / (dc / 2)
    s.tband[i] = Math.min(BANDS - 1, Math.floor(d * BANDS * 0.85))
  }
  const nStars = Math.max(10, Math.round((dc * horizon) / 160))
  s.stars = new Int32Array(nStars)
  for (let i = 0; i < nStars; i++) s.stars[i] = Math.floor(rng.next() * horizon * 0.8) * dc + Math.floor(rng.next() * dc)
}

export default defineViz<State>({
  id: 'skyline',
  label: 'skyline',
  description: 'A synthwave night city: towers rise with the spectrum under a striped retro sun, a neon grid rushing toward you.',
  needs: 'mono',
  order: 120,
  init: () => ({
    gen: -1,
    dc: 0,
    dr: 0,
    buf: new Uint8Array(0),
    img: new CellImage(),
    colours: new Uint32Array(COLOURS),
    far: new Int16Array(0),
    tx: new Int16Array(MAX_TOWERS),
    tw: new Int16Array(MAX_TOWERS),
    tband: new Uint8Array(MAX_TOWERS),
    tbase: new Int16Array(MAX_TOWERS),
    th: new Float32Array(MAX_TOWERS),
    towers: 0,
    stars: new Int32Array(0),
    travel: 0,
    stripe: 0,
    flash: -1,
    flashAge: 1,
  }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, gap } = ctx
    const { dotCols: dc, dotRows: dr, dw, dh } = dotDims(grid)
    if (s.gen !== ctx.gen || s.dc !== dc || s.dr !== dr) {
      s.gen = ctx.gen
      layout(s, dc, dr, ctx.rng)
      const r = frame.pal.rgb
      const c = new Uint32Array(COLOURS)
      const set = (i: number, v: Rgb) => (c[i] = packAbgr(v))
      set(C_SKY1, mixRgb(r.bg, r.accent, 0.06))
      set(C_SKY2, mixRgb(r.bg, r.accent, 0.13))
      set(C_SKY3, mixRgb(r.bg, r.accent, 0.22))
      set(C_STAR, mixRgb(r.muted, r.fg, 0.6))
      set(C_SUN_TOP, r.warn)
      set(C_SUN_MID, mixRgb(r.warn, r.accent, 0.5))
      set(C_SUN_LOW, r.accent)
      set(C_FAR_CITY, mixRgb(r.bg, r.accent, 0.32))
      set(C_TOWER, mixRgb(r.bg, [0, 0, 0], 0.35))
      set(C_ROOF, r.accent2)
      set(C_WIN, mixRgb(r.warn, r.bg, 0.25))
      set(C_WIN2, mixRgb(r.accent2, r.bg, 0.3))
      set(C_WIN_FLASH, r.fg)
      set(C_BEACON, r.error)
      set(C_FLOOR, mixRgb(r.bg, [0, 0, 0], 0.25))
      set(C_GRID, mixRgb(r.bg, r.accent, 0.45))
      set(C_GRID_HOT, r.accent)
      set(C_HORIZON, r.accent)
      s.colours = c
    }
    const dt = frame.dt
    const bands = frame.bands
    const buf = s.buf
    const horizon = Math.round(dr * 0.62)
    let bass = 0
    for (let i = 0; i < 4; i++) bass += bands[i]
    bass /= 4
    let treble = 0
    for (let i = BANDS >> 1; i < BANDS; i++) treble += bands[i]
    treble /= BANDS - (BANDS >> 1)

    // Sky: three dithered bands warming toward the horizon.
    for (let y = 0; y < horizon; y++) {
      const t = y / horizon
      for (let x = 0; x < dc; x++) {
        const d = (((x & 3) + (y & 1) * 2) % 4) / 4 // ordered dither between bands
        buf[y * dc + x] = t + d * 0.18 < 0.45 ? 0 : t + d * 0.18 < 0.7 ? C_SKY1 : t + d * 0.18 < 0.9 ? C_SKY2 : C_SKY3
      }
    }
    // Stars: a share of them lit, more with the treble, changing a few times a second.
    const tick = Math.floor(frame.now / 220)
    for (let i = 0; i < s.stars.length; i++) if (hash(i, tick) < 60 + treble * 190) buf[s.stars[i]!] = C_STAR

    // The sun: a disc on the horizon, breathing with the bass, its lower half cut by stripes that slide down and widen.
    s.stripe = (s.stripe + dt * (0.6 + frame.energy)) % 1
    const R = Math.min(dr * 0.3, dc * 0.18) * (1 + bass * 0.1)
    const scx = dc / 2
    // High enough that its striped lower half shows above the towers.
    const scy = horizon - R * 1.05
    for (let y = Math.max(0, Math.floor(scy - R)); y < Math.min(horizon, Math.ceil(scy + R)); y++) {
      const dy = y - scy
      const half = Math.sqrt(Math.max(0, R * R - dy * dy))
      if (half <= 0) continue
      const v = (y - (scy - R)) / (2 * R) // 0 at the top, 1 at the bottom
      if (v > 0.5) {
        // Stripes: a gap every few rows, wider lower down, sliding down.
        const band = (v - 0.5) * 2
        const period = 5
        const phase = (y / period + s.stripe) % 1
        if (phase < 0.15 + band * 0.45) continue
      }
      const c = v < 0.35 ? C_SUN_TOP : v < 0.65 ? C_SUN_MID : C_SUN_LOW
      for (let x = Math.max(0, Math.ceil(scx - half)); x <= Math.min(dc - 1, Math.floor(scx + half)); x++) buf[y * dc + x] = c
    }

    // The far skyline, in front of the sun.
    for (let x = 0; x < dc; x++) for (let y = Math.max(0, s.far[x]!); y < horizon; y++) buf[y * dc + x] = C_FAR_CITY

    // Near towers: heights follow their bands (fast up, slow down), neon roof edge, windows lit from the ground up by the
    // level; on a beat one tower lights every window and the tall ones blink their beacons.
    if (frame.beat) {
      s.flash = Math.floor(ctx.rng.next() * s.towers)
      s.flashAge = 0
    }
    s.flashAge += dt
    const kUp = 1 - Math.exp(-dt / 0.06)
    const kDown = 1 - Math.exp(-dt / 0.3)
    const maxH = horizon - 2
    for (let i = 0; i < s.towers; i++) {
      const level = bands[s.tband[i]!]!
      const target = Math.min(maxH, s.tbase[i]! + level * (horizon * 0.85 - s.tbase[i]!))
      s.th[i] = s.th[i]! + (target - s.th[i]!) * (target > s.th[i]! ? kUp : kDown)
      const h = Math.max(2, Math.round(s.th[i]!))
      const x0 = s.tx[i]!
      const w = s.tw[i]!
      const top = horizon - h
      const flashing = i === s.flash && s.flashAge < 0.25
      const litRows = Math.round(level * h)
      for (let y = top; y < horizon; y++) {
        const fromGround = horizon - y
        for (let x = x0; x < x0 + w && x < dc; x++) {
          let c = y === top ? C_ROOF : C_TOWER
          // Windows: every second dot across, every third row, inside the walls.
          if (y > top + 1 && x > x0 && x < x0 + w - 1 && ((x - x0) & 1) === 1 && fromGround % 3 === 1) {
            const hv = hash(i * 97 + (x - x0), fromGround)
            if (flashing) c = C_WIN_FLASH
            else if (fromGround <= litRows && hv > 70) c = hv > 180 ? C_WIN2 : C_WIN
          }
          buf[y * dc + x] = c
        }
      }
      // A beacon on the tall towers, blinking on the beat.
      if (h > horizon * 0.5 && frame.pulse > 0.3 && top - 1 >= 0) buf[(top - 1) * dc + x0 + (w >> 1)] = C_BEACON
    }

    // The floor: a neon grid in perspective. Lines across come toward you (faster with the music), lines along run to the
    // vanishing point on the horizon; on a beat the grid flares.
    s.travel = (s.travel + dt * (0.35 + frame.energy * 1.6)) % 1
    const hot = frame.pulse > 0.4
    const floorH = dr - horizon
    for (let y = horizon; y < dr; y++) for (let x = 0; x < dc; x++) buf[y * dc + x] = C_FLOOR
    const line = hot ? C_GRID_HOT : C_GRID
    // Lines across: a few, spaced wider as they come near; none crowding the horizon.
    for (let k = 0; k < 8; k++) {
      const z = (k + 1 - s.travel) / 8
      const y = Math.round(horizon + floorH * Math.pow(z, 1.8))
      if (y <= horizon + 2 || y >= dr) continue
      for (let x = 0; x < dc; x++) buf[y * dc + x] = line
    }
    // Lanes to the vanishing point, each drawn dot by dot along its length (a shallow lane is a run, not scattered dots).
    const lanes = 12
    for (let l = 0; l <= lanes; l++) {
      const bx = (l / lanes) * dc * 2 - dc * 0.5 // where the lane meets the bottom edge (spread past the sides)
      const x0 = scx
      const y0 = horizon + 2
      const x1 = bx
      const y1 = dr - 1
      const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)))
      for (let k = 0; k <= steps; k++) {
        const x = Math.round(x0 + ((x1 - x0) * k) / steps)
        const y = Math.round(y0 + ((y1 - y0) * k) / steps)
        if (x >= 0 && x < dc) buf[y * dc + x] = line
      }
    }
    for (let x = 0; x < dc; x++) buf[horizon * dc + x] = C_HORIZON

    // Draw: one image (a pixel per dot, the background see-through), scaled onto the grid; then the dot gaps cut back in.
    const px = s.img.px32
    const table = s.colours
    const n = dc * dr
    for (let j = 0; j < n; j++) px[j] = table[buf[j]!]!
    s.img.blit(g, grid.ox, grid.oy, dc * dw, dr * dh)
    if (gap > 0) {
      for (let x = 1; x <= dc; x++) g.clearRect(Math.round(grid.ox + x * dw) - gap, grid.oy, gap, dr * dh)
      for (let y = 1; y <= dr; y++) g.clearRect(grid.ox, Math.round(grid.oy + y * dh) - gap, dc * dw, gap)
    }
  },
})
