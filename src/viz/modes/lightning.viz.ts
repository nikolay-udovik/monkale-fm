// Lightning: pixel thunder on the beat (user, 2026-12-27: "pixel thunders, like a 16-bit game intro"; the old bolts struck on a
// timer and read as random). A storm cloud hangs along the top on the 2x4 dot grid. Each beat strikes a jagged bolt two dots
// thick with spark dots at its side, branching on loud beats; it flickers in steps (on, off, on, then dim) as old games did,
// and lights the cloud above it and the ground below. Loudness sets how far a bolt reaches and how many strike at once. Quiet
// music without a beat gets one small strike now and then; silence gets none. Everything is flat dots in Theme colours.
// Strikes keep the song's time (user, 2026-12-27: "very random"; on real music the shared beat detector fires on every bass
// onset, 200 to 1500 ms apart): the bass onsets of the last 6 s are autocorrelated to find the tempo, a beat grid runs on it
// (pulled into phase by the detected beats), and bolts strike on the grid. No clear tempo (talk, ambient): a rare strike only.
// The scene (user, 2026-12-27: "a boring cloud; make it beautiful, like a real scene"): an overcast ceiling over three layers of
// billowing storm cloud, lit from above and dark beneath, drifting at different speeds; slanted rain; rolling hills along the
// bottom. A near strike lights the billows round it (white at the bolt, fading out) and the hill ridge below it; a far bolt
// glows only in the distant layer. Each frame is painted into one colour index per dot, then drawn one fill per colour.
import { dotDims } from '../cells'
import { mixRgb, rgbCss } from '../color'
import { defineViz } from './types'

/**
 * Bolts alive at once: near ones (thick, bright, on every second beat) and far ones (one dot thin, dim, of varied length, on
 * every beat, user 2026-12-27: "lightnings of different length, on the background as well, so it won't look so poor").
 */
const NEAR = 2
const FAR = 4
const SLOTS = NEAR + FAR
/** Dots one bolt may hold: its trunk and its branches. */
const MAX_PTS = 1400
/** How long a strike lives (s), and its flicker steps: lit, dark, lit again, then dim to the end. */
const LIFE = 0.75
const FLICKER = [0.12, 0.2, 0.38] as const
/** No tempo (talk, ambient) but sound: at most one strike in this long (s). */
const UNEVEN_GAP = 6
/** Onset history: 30 samples a second for 6 s. */
const ONSET_HZ = 30
const ONSET_N = 180
/** Tempo search, in onset samples: 50 to 180 beats a minute. Lags of 78 to 150 beats a minute are preferred. */
const LAG_MIN = 10
const LAG_MAX = 36
/** The normalized autocorrelation a tempo needs to count (measured on real music: 0.17 and up when the tempo is right). */
const LOCK = 0.17
/**
 * Music has bass, talk does not: the bass level (below 150 Hz) averaged over about 2 s must be above this to follow a tempo.
 * Measured: talk radio 0.03 median, never above 0.25; music 0.35 to 0.5. Speech syllables make onsets that look rhythmic, so
 * the autocorrelation alone cannot tell them apart.
 */
const MUSIC_BASS = 0.15
/** Faster than this (s per beat), strike on every second beat. */
const HALF_TIME_BELOW = 0.55

/** Colour indices of the scene, drawn in this order (later ones on top). 0 is the background, not drawn. */
const C_FAR_D = 1
const C_FAR_L = 2
const C_FAR_LIT = 3
const C_MID_D = 4
const C_MID_M = 5
const C_MID_L = 6
const C_NEAR_D = 7
const C_NEAR_M = 8
const C_NEAR_L = 9
const C_LIT = 10
const C_LIT_CORE = 11
const C_RAIN = 12
const C_GROUND = 13
const C_RIDGE = 14
const C_RIDGE_LIT = 15
const C_FBOLT = 16
const C_FBOLT_DIM = 17
const C_SPARK = 18
const C_SPARK_DIM = 19
const C_TRUNK = 20
const C_TRUNK_DIM = 21
const COLOURS = 22
/** Cloud layers, far to near: their tones (dark, mid, light) and drift speeds (dots per second at full loudness). */
const LAYER_TONES = [
  [C_FAR_D, C_FAR_D, C_FAR_L],
  [C_MID_D, C_MID_M, C_MID_L],
  [C_NEAR_D, C_NEAR_M, C_NEAR_L],
] as const
const LAYER_SPEED = [0.6, 1.4, 2.6] as const
/** Rain drops (a cap; fewer on a small canvas). */
const MAX_RAIN = 260

interface State {
  gen: number
  dc: number
  dr: number
  /** Cloud tone per dot for each of the 3 layers (0 none, 1 dark, 2 mid, 3 light), the near layer's lowest dot per column. */
  clouds: Uint8Array
  nearBottom: Int16Array
  /** How far each layer has drifted (dots). */
  drift: Float32Array
  /** The hill line: its top dot row per column. */
  ground: Int16Array
  /** This frame's colour index per dot, and the colours (css) by index. */
  buf: Uint8Array
  colours: string[]
  /** Scratch for drawing: the dots sorted by colour (a counting sort), each colour's start, and far-lit columns. */
  order: Int32Array
  starts: Int32Array
  farLit: Uint8Array
  /** Rain: positions in dots. */
  rx: Float32Array
  ry: Float32Array
  /** Per slot: dots (x, y), their count, the strike's age (s, < 0 is unused), its column and its strength. */
  px: Int16Array
  py: Int16Array
  n: Int16Array
  /** 1 for a trunk dot (two dots thick), 0 for a branch or spark dot. */
  core: Uint8Array
  age: Float32Array
  col: Float32Array
  strength: Float32Array
  next: number
  nextFar: number
  /** 1 for a far bolt's slot. */
  far: Uint8Array
  sinceStrike: number
  side: number
  clock: number
  /** Bass onsets (rises of the bass level), a ring at ONSET_HZ, and the slot being filled. */
  onset: Float32Array
  onsetHead: number
  onsetFill: number
  slotAt: number
  prevBass: number
  /** The bass level averaged over about 2 s. */
  bassAvg: number
  /** The tempo: seconds per beat (0: none), how sure (normalized autocorrelation), when it was last estimated. */
  period: number
  conf: number
  estAt: number
  /** The beat grid: when the next beat falls, and how many grid beats so far. */
  nextBeat: number
  gridBeats: number
  /** A strike is due (its grid beat had no kick): the next kick on the grid strikes. */
  due: boolean
}

/**
 * The tempo in the onset history: the lag (LAG_MIN..LAG_MAX samples) with the highest autocorrelation, divided by the zero-lag
 * value, lags of 78 to 150 beats a minute weighted up so a half or double tempo does not win. Sets `period` when it is sure.
 */
function estimateTempo(s: State): void {
  const o = s.onset
  let mean = 0
  for (let i = 0; i < ONSET_N; i++) mean += o[i]
  mean /= ONSET_N
  let c0 = 0
  for (let i = 0; i < ONSET_N; i++) c0 += (o[i] - mean) * (o[i] - mean)
  c0 /= ONSET_N
  if (c0 <= 1e-9) {
    s.conf = 0
    return
  }
  let best = 0
  let bestLag = 0
  for (let lag = LAG_MIN; lag <= LAG_MAX; lag++) {
    let c = 0
    for (let i = lag; i < ONSET_N; i++) c += (o[(s.onsetHead + i) % ONSET_N] - mean) * (o[(s.onsetHead + i - lag) % ONSET_N] - mean)
    const v = (c / (ONSET_N - lag) / c0) * (lag >= 12 && lag <= 23 ? 1 : 0.8)
    if (v > best) {
      best = v
      bestLag = lag
    }
  }
  const p = bestLag / ONSET_HZ
  if (best < LOCK) {
    s.conf = best
    return
  }
  // A new tempo must win clearly; small drifts are followed.
  if (s.period === 0 || Math.abs(p - s.period) / s.period < 0.08 || best > s.conf * 1.15) s.period = p
  s.conf = best
}

/** Add a dot to the bolt being built (slot `base`, `n` dots so far); returns the new count. Off-grid dots are skipped. */
function push(s: State, base: number, n: number, x: number, y: number, core: number): number {
  if (n >= MAX_PTS || x < 0 || x >= s.dc || y < 0 || y >= s.dr) return n
  s.px[base + n] = x
  s.py[base + n] = y
  s.core[base + n] = core
  return n + 1
}

/** One dot of the 2x4 dot grid into the current path. */
function dot(g: CanvasRenderingContext2D, ox: number, oy: number, dw: number, dh: number, gap: number, x: number, y: number): void {
  g.rect(Math.round(ox + x * dw), Math.round(oy + y * dh), Math.max(1, Math.round(dw) - gap), Math.max(1, Math.round(dh) - gap))
}

function build(s: State, slot: number, strength: number, rng: { next(): number }): void {
  const { dc, dr } = s
  const base = slot * MAX_PTS
  const far = s.far[slot] === 1
  let n = 0
  // Near: under the cloud, on alternating sides of the middle so strikes spread over the sky. Far: anywhere.
  let x: number
  if (far) x = Math.round(dc * (0.05 + rng.next() * 0.9))
  else {
    s.side = -s.side
    x = Math.round(dc * (0.5 + s.side * (0.08 + rng.next() * 0.32)))
  }
  x = Math.max(1, Math.min(dc - 2, x))
  s.col[slot] = x
  // From under the near cloud where it hangs now (it drifts), down to the hills (a far bolt may stop above them).
  let y = s.nearBottom[(x + Math.floor(s.drift[2])) % dc] ?? 0
  // Near: loud beats reach the ground, soft ones stop part way. Far: a short to middling length, never the same twice.
  const reach = far ? 0.2 + rng.next() * 0.5 * (0.5 + strength) : 0.45 + 0.55 * strength
  const floor = s.ground[x] ?? dr - 1
  const end = Math.min(floor, Math.round(y + (floor - y) * reach))
  const branchChance = far ? 0.03 : 0.04 + strength * 0.1
  while (y < end && n < MAX_PTS - 8) {
    // A segment: straight down a few dots, then a sideways jag. Pixel bolts are stairs, not curves.
    const run = 2 + Math.floor(rng.next() * 4)
    for (let k = 0; k < run && y < end; k++, y++) {
      n = push(s, base, n, x, y, 1)
      if (far) continue // far bolts are one dot thin, no sparks
      n = push(s, base, n, x + 1, y, 1)
      if (rng.next() < 0.18) n = push(s, base, n, x + (rng.next() < 0.5 ? -1 : 2), y, 0) // a spark beside it
    }
    const jag = (rng.next() < 0.5 ? -1 : 1) * (1 + Math.floor(rng.next() * 3))
    const step = jag > 0 ? 1 : -1
    for (let k = 0; k !== jag; k += step) {
      x += step
      n = push(s, base, n, x, y, 1)
      if (!far) n = push(s, base, n, x + 1, y, 1)
    }
    x = Math.max(0, Math.min(dc - 2, x))
    // A branch: a thin stair off the trunk, shorter the softer the beat.
    if (rng.next() < branchChance * run) {
      let bx = x
      let by = y
      const dir = rng.next() < 0.5 ? -1 : 1
      const len = 3 + Math.floor(rng.next() * (4 + strength * 10))
      for (let k = 0; k < len && by < dr - 1; k++) {
        by += 1
        if (rng.next() < 0.6) bx += dir
        n = push(s, base, n, bx, by, 0)
      }
    }
  }
  s.n[slot] = n
  s.age[slot] = 0
  s.strength[slot] = strength
}

/**
 * The still parts of the scene for a dc x dr dot grid: three cloud layers of overlapping billows (each lit from above: a light
 * rim on top, a mid body, a dark belly), an overcast ceiling above them, and the hill line. Runs on a resize or Theme change.
 */
function buildScene(s: State, dc: number, dr: number, rng: { next(): number }): void {
  s.clouds = new Uint8Array(3 * dc * dr)
  s.nearBottom = new Int16Array(dc)
  s.ground = new Int16Array(dc)
  s.buf = new Uint8Array(dc * dr)
  s.order = new Int32Array(dc * dr)
  s.farLit = new Uint8Array(dc)
  // Billow layers: base line (share of the height), billow size (dots), spacing.
  const layers = [
    { base: 0.13, size: 0.11, step: 0.55 },
    { base: 0.21, size: 0.09, step: 0.6 },
    { base: 0.29, size: 0.075, step: 0.65 },
  ]
  for (let L = 0; L < 3; L++) {
    const { base, size, step } = layers[L]!
    const off = L * dc * dr
    const rBase = Math.max(3, dr * size)
    // The ceiling: everything above the billows' middle is cloud (the far layer, dark; nearer layers leave it to the far one).
    if (L === 0) for (let y = 0; y < Math.round(dr * base); y++) for (let x = 0; x < dc; x++) s.clouds[off + y * dc + x] = y > dr * base * 0.6 && (x + y) % 3 === 0 ? 2 : 1
    for (let cx = -rBase; cx < dc + rBase; cx += rBase * step * (0.8 + rng.next() * 0.6)) {
      const big = rng.next()
      const rx = rBase * (0.8 + big * 1.4) * 1.3
      const ry = rBase * (0.6 + big * 0.9)
      const cy = dr * base + (rng.next() - 0.5) * rBase * 1.6
      for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(dr - 1, Math.ceil(cy + ry)); y++) {
        for (let xx = Math.floor(cx - rx); xx <= Math.ceil(cx + rx); xx++) {
          const ex = (xx - cx) / rx
          const ey = (y - cy) / ry
          const d = ex * ex + ey * ey
          if (d > 1) continue
          const x = ((xx % dc) + dc) % dc
          // Lit from above: the top rim light, the belly dark, the middle mid; an ordered dither softens the bands.
          const v = (y - (cy - ry)) / (2 * ry)
          const dither = ((x + y * 2) % 4) / 16
          s.clouds[off + y * dc + x] = v + dither < 0.28 ? 3 : v + dither < 0.66 ? 2 : 1
        }
      }
    }
  }
  // The near layer's lowest cloud dot per column: where a bolt leaves the cloud.
  const near = 2 * dc * dr
  for (let x = 0; x < dc; x++) {
    let b = 0
    for (let y = 0; y < dr; y++) if (s.clouds[near + y * dc + x] !== 0) b = y
    s.nearBottom[x] = Math.min(dr - 2, b + 1)
  }
  // Rolling hills: two slow waves and a little roughness, about the lowest eighth.
  const a1 = rng.next() * 6
  const a2 = rng.next() * 6
  for (let x = 0; x < dc; x++) {
    const h = dr * (0.07 + 0.035 * Math.sin(x / dc * 5.2 + a1) + 0.02 * Math.sin(x / dc * 13 + a2)) + (rng.next() < 0.15 ? 1 : 0)
    s.ground[x] = Math.max(1, Math.min(dr - 1, Math.round(dr - 1 - h)))
  }
  for (let i = 0; i < MAX_RAIN; i++) {
    s.rx[i] = rng.next() * dc
    s.ry[i] = rng.next() * dr
  }
}

export default defineViz<State>({
  id: 'lightning',
  label: 'lightning',
  description: 'A pixel thunderstorm: billowing clouds, rain and hills; bolts strike on the beat and light the sky round them.',
  needs: 'mono',
  order: 90,
  init: () => ({
    gen: -1,
    dc: 0,
    dr: 0,
    clouds: new Uint8Array(0),
    nearBottom: new Int16Array(0),
    drift: new Float32Array(3),
    ground: new Int16Array(0),
    buf: new Uint8Array(0),
    colours: [],
    order: new Int32Array(0),
    starts: new Int32Array(COLOURS + 1),
    farLit: new Uint8Array(0),
    rx: new Float32Array(MAX_RAIN),
    ry: new Float32Array(MAX_RAIN),
    px: new Int16Array(SLOTS * MAX_PTS),
    py: new Int16Array(SLOTS * MAX_PTS),
    n: new Int16Array(SLOTS),
    core: new Uint8Array(SLOTS * MAX_PTS),
    age: new Float32Array(SLOTS).fill(-1),
    col: new Float32Array(SLOTS),
    strength: new Float32Array(SLOTS),
    next: 0,
    nextFar: 0,
    far: new Uint8Array(SLOTS).fill(0, 0, NEAR).fill(1, NEAR),
    sinceStrike: 0,
    side: 1,
    clock: 0,
    onset: new Float32Array(ONSET_N),
    onsetHead: 0,
    onsetFill: 0,
    slotAt: 0,
    prevBass: 0,
    bassAvg: 0,
    period: 0,
    conf: 0,
    estAt: 0,
    nextBeat: 0,
    gridBeats: 0,
    due: false,
  }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, gap } = ctx
    const { dotCols, dotRows, dw, dh } = dotDims(grid)
    if (s.gen !== ctx.gen || s.dc !== dotCols || s.dr !== dotRows) {
      s.gen = ctx.gen
      s.dc = dotCols
      s.dr = dotRows
      ctx.rng.seed(23)
      buildScene(s, dotCols, dotRows, ctx.rng)
      const r = frame.pal.rgb
      const c: string[] = []
      c[C_FAR_D] = rgbCss(mixRgb(r.bg, r.muted, 0.14))
      c[C_FAR_L] = rgbCss(mixRgb(r.bg, r.muted, 0.26))
      c[C_FAR_LIT] = rgbCss(mixRgb(r.bg, r.fg, 0.4))
      c[C_MID_D] = rgbCss(mixRgb(r.bg, r.muted, 0.24))
      c[C_MID_M] = rgbCss(mixRgb(r.bg, r.muted, 0.4))
      c[C_MID_L] = rgbCss(mixRgb(r.bg, r.muted, 0.52))
      c[C_NEAR_D] = rgbCss(mixRgb(r.bg, r.muted, 0.32))
      c[C_NEAR_M] = rgbCss(mixRgb(r.bg, r.muted, 0.55))
      c[C_NEAR_L] = rgbCss(mixRgb(r.bg, r.muted, 0.78))
      c[C_LIT] = rgbCss(mixRgb(r.muted, r.fg, 0.7))
      c[C_LIT_CORE] = frame.pal.fg
      c[C_RAIN] = rgbCss(mixRgb(r.bg, r.muted, 0.5))
      c[C_GROUND] = rgbCss(mixRgb(r.bg, [0, 0, 0], 0.35))
      c[C_RIDGE] = rgbCss(mixRgb(r.bg, r.muted, 0.3))
      c[C_RIDGE_LIT] = frame.pal.accent2
      c[C_FBOLT] = rgbCss(mixRgb(r.muted, r.fg, 0.3))
      c[C_FBOLT_DIM] = rgbCss(mixRgb(r.bg, r.muted, 0.55))
      c[C_SPARK] = frame.pal.accent2
      c[C_SPARK_DIM] = frame.pal.muted
      c[C_TRUNK] = frame.pal.fg
      c[C_TRUNK_DIM] = frame.pal.accent
      s.colours = c
      s.age.fill(-1)
    }
    const dt = frame.dt
    for (let i = 0; i < SLOTS; i++) if (s.age[i] >= 0) s.age[i] = s.age[i] + dt > LIFE ? -1 : s.age[i] + dt
    s.sinceStrike += dt

    s.clock += dt
    const sound = frame.energy > 0.02
    // Bass onsets into the history: the biggest rise of the bass level within each 1/30 s slot.
    const nb = Math.max(1, Math.min(4, frame.bandCount))
    let bass = 0
    for (let i = 0; i < nb; i++) bass += frame.bands[i]
    bass /= nb
    s.onsetFill = Math.max(s.onsetFill, bass - s.prevBass)
    s.prevBass = bass
    s.bassAvg += (bass - s.bassAvg) * Math.min(1, dt / 2)
    while (s.clock - s.slotAt >= 1 / ONSET_HZ) {
      s.slotAt += 1 / ONSET_HZ
      s.onset[s.onsetHead] = s.onsetFill
      s.onsetHead = (s.onsetHead + 1) % ONSET_N
      s.onsetFill = 0
    }
    if (s.clock - s.estAt >= 0.5) {
      s.estAt = s.clock
      estimateTempo(s)
    }
    const locked = s.period > 0 && s.conf >= LOCK && s.bassAvg > MUSIC_BASS
    // The grid: a detected beat near the next grid beat is that beat (and sets the phase); one just after the last grid beat
    // only corrects the phase; with no detected beat the grid keeps time on its own.
    let gridBeat = false
    let onKick = false
    if (locked) {
      const p = s.period
      if (s.nextBeat < s.clock - p) s.nextBeat = s.clock // fell behind (a pause): the next beat is now
      if (frame.beat && Math.abs(s.clock - s.nextBeat) < p * 0.3) {
        gridBeat = true
        onKick = true
        s.nextBeat = s.clock + p
      } else if (frame.beat && Math.abs(s.clock - (s.nextBeat - p)) < p * 0.3) {
        s.nextBeat = s.clock + p
      } else if (s.clock >= s.nextBeat) {
        gridBeat = true
        s.nextBeat += p
      }
      if (gridBeat) s.gridBeats++
    }
    // Strike every beat (slow songs) or every second one, but only on a kick that lands on the grid: a grid tick with no kick
    // keeps the count and hands the strike to the next kick, so a bolt never flashes between the beats.
    if (gridBeat && (s.period >= HALF_TIME_BELOW || s.gridBeats % 2 === 0)) s.due = true
    const strikeNow = s.due && onKick
    if (strikeNow) s.due = false
    if (sound && strikeNow && s.sinceStrike >= 0.3) {
      build(s, s.next, Math.min(1, 0.35 + frame.energy * 1.4), ctx.rng)
      s.next = (s.next + 1) % NEAR
      s.sinceStrike = 0
    } else if (sound && !locked && s.bassAvg > MUSIC_BASS && frame.beat && s.sinceStrike >= 1.5) {
      // Music whose tempo is not found yet (its start, a loose passage): an occasional strike, always on a detected beat.
      build(s, s.next, Math.min(1, 0.3 + frame.energy), ctx.rng)
      s.next = (s.next + 1) % NEAR
      s.sinceStrike = 0
    } else if (sound && !locked && s.bassAvg <= MUSIC_BASS && s.sinceStrike >= UNEVEN_GAP) {
      // Talk: a small strike now and then.
      build(s, s.next, 0.3, ctx.rng)
      s.next = (s.next + 1) % NEAR
      s.sinceStrike = 0
    }
    // Far bolts on every grid beat, the off-beats too: the storm in the distance keeps the time.
    if (sound && gridBeat && !ctx.lite) {
      build(s, NEAR + s.nextFar, Math.min(1, 0.3 + frame.energy), ctx.rng)
      s.nextFar = (s.nextFar + 1) % FAR
    }

    const { ox, oy } = grid
    const dc = dotCols
    const dr = dotRows
    const buf = s.buf
    buf.fill(0)

    // The strongest lit near bolt lights the clouds round it and the ridge below; lit far bolts glow in the far layer.
    let litCol = -1
    let litTone = 0
    for (let i = 0; i < NEAR; i++) {
      const a = s.age[i]
      if (a < 0) continue
      const on = a < FLICKER[0] || (a >= FLICKER[1] && a < FLICKER[2])
      if (on && s.strength[i] >= litTone) {
        litTone = s.strength[i]
        litCol = s.col[i]
      }
    }
    const reach = litCol >= 0 ? dc * (0.1 + litTone * 0.16) : -1
    // The light spreads round the point where the bolt leaves the cloud (dots are square, so the distance is plain).
    const litY = litCol >= 0 ? s.nearBottom[(litCol + Math.floor(s.drift[2])) % dc]! : 0

    // Columns a lit far bolt glows in (marked once, not checked per dot).
    s.farLit.fill(0)
    for (let i = NEAR; i < SLOTS; i++) {
      if (s.age[i] < 0 || s.age[i] >= FLICKER[0]) continue
      const w = Math.ceil(dc * 0.06)
      for (let x = Math.max(0, s.col[i] - w); x <= Math.min(dc - 1, s.col[i] + w); x++) s.farLit[x] = 1
    }

    // Clouds, far to near, each drifting at its own speed (faster with the music).
    for (let L = 0; L < 3; L++) {
      s.drift[L] = (s.drift[L] + dt * LAYER_SPEED[L] * (0.4 + frame.energy)) % dc
      const off = Math.floor(s.drift[L])
      const tones = LAYER_TONES[L]
      const layer = L * dc * dr
      for (let y = 0; y < dr; y++) {
        const row = y * dc
        for (let x = 0; x < dc; x++) {
          const t = s.clouds[layer + row + ((x + off) % dc)]
          if (t === 0) continue
          let c: number = tones[t - 1]
          const d = reach > 0 ? Math.sqrt((x - litCol) * (x - litCol) + (y - litY) * (y - litY)) : Infinity
          if (L === 0) {
            // The distant layer: a far bolt glows round its column; a near strike lights it faintly.
            if (s.farLit[x] === 1 || d < reach * 1.2) c = t === 3 ? C_FAR_LIT : C_FAR_L
          } else if (d < reach) {
            if (d < reach * 0.3 && t >= 2) c = C_LIT_CORE
            else if (d < reach * 0.6 && t >= 2) c = C_LIT
            else c = t === 1 ? (L === 1 ? C_MID_L : C_NEAR_M) : C_LIT
          }
          buf[row + x] = c
        }
      }
    }

    // Rain: slanted streaks of two dots, from the clouds to the hills, heavier with the music.
    const drops = Math.min(MAX_RAIN, Math.round((dc * dr) / 150))
    const fall = dt * (34 + frame.energy * 30)
    const shown = sound ? drops : drops >> 2
    for (let i = 0; i < drops; i++) {
      s.ry[i] += fall
      s.rx[i] += fall * 0.3
      if (s.ry[i] >= dr) {
        s.ry[i] -= dr
        s.rx[i] = ctx.rng.next() * dc
      }
      if (i >= shown) continue
      const y = Math.floor(s.ry[i])
      for (let k = 0; k < 3; k++) {
        // A streak: each dot one row up and a third of a dot back, the slant of the wind.
        const x = Math.floor(s.rx[i] - k * 0.3) % dc
        const yy = y - k
        if (x < 0 || yy < 0 || yy >= s.ground[x]!) continue
        if (buf[yy * dc + x] === 0) buf[yy * dc + x] = C_RAIN
      }
    }

    // Far bolts, behind the hills.
    for (let i = NEAR; i < SLOTS; i++) {
      const a = s.age[i]
      if (a < 0 || (a >= FLICKER[0] && a < FLICKER[1])) continue
      const c = a >= FLICKER[2] ? C_FBOLT_DIM : C_FBOLT
      const base = i * MAX_PTS
      for (let k = 0; k < s.n[i]; k++) buf[s.py[base + k] * dc + s.px[base + k]] = c
    }

    // The hills: a dark mass with a ridge line, lit near the strike.
    for (let x = 0; x < dc; x++) {
      const top = s.ground[x]!
      const lit = reach > 0 && Math.abs(x - litCol) < reach * 0.8
      buf[top * dc + x] = lit ? C_RIDGE_LIT : C_RIDGE
      for (let y = top + 1; y < dr; y++) buf[y * dc + x] = C_GROUND
    }

    // Near bolts, in front: sparks and branches, then the trunk; dimmer once the strike fades.
    for (let i = 0; i < NEAR; i++) {
      const a = s.age[i]
      if (a < 0 || (a >= FLICKER[0] && a < FLICKER[1])) continue
      const dim = a >= FLICKER[2]
      const base = i * MAX_PTS
      for (let k = 0; k < s.n[i]; k++) {
        const j = s.py[base + k] * dc + s.px[base + k]
        buf[j] = s.core[base + k] === 1 ? (dim ? C_TRUNK_DIM : C_TRUNK) : dim ? C_SPARK_DIM : C_SPARK
      }
    }

    // Draw: one path and one fill per colour, the dots grouped by colour with a counting sort (two passes, not one per colour).
    const n = dc * dr
    const starts = s.starts
    const order = s.order
    starts.fill(0)
    for (let j = 0; j < n; j++) starts[buf[j] + 1]++
    for (let c = 1; c <= COLOURS; c++) starts[c] += starts[c - 1]
    for (let j = 0; j < n; j++) order[starts[buf[j]]++] = j
    // `starts[c]` now ends colour c; colour c began where colour c - 1 ended.
    for (let c = 1; c < COLOURS; c++) {
      const from = starts[c - 1]
      const to = starts[c]
      if (to <= from) continue
      g.fillStyle = s.colours[c]!
      g.beginPath()
      for (let k = from; k < to; k++) {
        const j = order[k]
        dot(g, ox, oy, dw, dh, gap, j % dc, (j / dc) | 0)
      }
      g.fill()
    }
  },
})
