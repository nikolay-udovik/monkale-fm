// Lightning: pixel thunder on the beat (user, 2026-12-27: "pixel thunders, like a 16-bit game intro"; the old bolts struck on a
// timer and read as random). A storm cloud hangs along the top on the 2x4 dot grid. Each beat strikes a jagged bolt two dots
// thick with spark dots at its side, branching on loud beats; it flickers in steps (on, off, on, then dim) as old games did,
// and lights the cloud above it and the ground below. Loudness sets how far a bolt reaches and how many strike at once. Quiet
// music without a beat gets one small strike now and then; silence gets none. Everything is flat dots in Theme colours.
// Strikes keep the song's time (user, 2026-12-27: "very random"; on real music the shared beat detector fires on every bass
// onset, 200 to 1500 ms apart): the bass onsets of the last 6 s are autocorrelated to find the tempo, a beat grid runs on it
// (pulled into phase by the detected beats), and bolts strike on the grid. No clear tempo (talk, ambient): a rare strike only.
// The scene (user, 2026-12-27: "a boring cloud; make it beautiful, like a real scene"): an overcast ceiling over three layers of
// billowing storm cloud, lit from above and dark beneath, drifting at different speeds; slanted rain; a sea drawn as water in
// pixel art (rows tighter toward the horizon, light glinting off a swell that rolls left to right), spray on the beat. A near strike lights the billows round it (white at the bolt, fading out) and the hill ridge below it; a far bolt
// glows only in the distant layer. Each frame is painted into one colour index per dot, then drawn one fill per colour.
import { dotDims } from '../cells'
import { mixRgb, packAbgr, type Rgb } from '../color'
import { CellImage } from '../draw-kit'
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
const C_SEA_FAR = 13
const C_SEA_MID = 14
const C_SEA_NEAR = 15
const C_FBOLT = 16
const C_FBOLT_DIM = 17
const C_SPARK = 18
const C_SPARK_DIM = 19
const C_TRUNK = 20
const C_TRUNK_DIM = 21
const C_FOAM = 22
const C_FOAM_LIT = 23
const C_SEA_TOP = 24
const COLOURS = 25
/** Cloud layers, far to near: their tones (dark, mid, light) and drift speeds (dots per second at full loudness). */
const LAYER_TONES = [
  [C_FAR_D, C_FAR_D, C_FAR_L],
  [C_MID_D, C_MID_M, C_MID_L],
  [C_NEAR_D, C_NEAR_M, C_NEAR_L],
] as const
const LAYER_SPEED = [0.6, 1.4, 2.6] as const
/** Rain drops (a cap; fewer on a small canvas). */
const MAX_RAIN = 260
/** The horizon: where the sea begins, as a share of the height. */
const HORIZON = 0.64
/** Spray drops alive at once. */
const MAX_SPRAY = 160

interface State {
  gen: number
  dc: number
  dr: number
  /** Cloud tone per dot for each of the 3 layers (0 none, 1 dark, 2 mid, 3 light), the near layer's lowest dot per column. */
  clouds: Uint8Array
  nearBottom: Int16Array
  /** Each layer's rows that hold cloud (0 up to this): the loops stop there. */
  cloudRows: Int16Array
  /** How far each layer has drifted (dots). */
  drift: Float32Array
  /** Where the water starts per column (the far waves' line): bolts and rain stop there. */
  ground: Int16Array
  /** The sea's clock, and the spray (position, speed, the row it falls back into, alive). */
  seaT: number
  /** The swell rows (as the Storm Theme's sea draws them): line, height, frequency, phase, whitecap speed, whitecap level. */
  wy: Float32Array
  wamp: Float32Array
  wf: Float32Array
  wph: Float32Array
  wv: Float32Array
  wcap: Float32Array
  wn: number
  /** The music's loudness smoothed over seconds: how rough the sea is (never jumps with a beat). */
  seaEnergy: number
  sFloor: Float32Array
  sx: Float32Array
  sy: Float32Array
  svx: Float32Array
  svy: Float32Array
  sOn: Uint8Array
  /** This frame's colour index per dot, the colours (packed pixels) by index (0 is see-through), and the image they fill. */
  buf: Uint8Array
  colours: Uint32Array
  img: CellImage
  /** Columns a lit far bolt glows in. */
  farLit: Uint8Array
  /** This frame's top of the water per column: the horizon, bumped up by the far swell. */
  edge: Int16Array
  /** The clouds as last composed (rows from the top), and the layers' offsets they were composed at (-1: lit, not reusable). */
  cloudCache: Uint8Array
  cloudKey: number
  /** The gaps between dots as one image (opaque where a gap is), cut out of each frame with a single draw. */
  gaps: HTMLCanvasElement | null
  gapsKey: string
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
  let y = s.nearBottom[(x - Math.floor(s.drift[2]) + dc) % dc] ?? 0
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

/** A sine table (1024 steps, built once): the sea needs four sines per dot per frame, a lookup is far cheaper than Math.sin. */
const SIN = new Float32Array(1024)
for (let i = 0; i < 1024; i++) SIN[i] = Math.sin((i / 1024) * Math.PI * 2)
const fsin = (a: number): number => SIN[(a * 162.97466) & 1023]!

/** The swell at dot (x, y) and water-time t, about -1 (trough) to 1 (crest): a broad wave travelling right (longer close by). */
function swellAt(x: number, y: number, z: number, t: number): number {
  return fsin(x * (0.06 / (0.4 + z)) - t * 0.9 + y * 0.35) * 0.7 + fsin(x * 0.11 - t * 1.7 + y * 0.9) * 0.3
}

/** The row a rain drop lands in: its own, between the horizon and the bottom, fixed per drop. */
function landRow(i: number, seaTop: number, dr: number): number {
  return seaTop + 1 + Math.floor((hash3(i, 7, 3) / 256) * Math.max(1, dr - seaTop - 2))
}

/**
 * The sea into this frame's buffer, as water is drawn in pixel art, made part of the storm: rows from the horizon down, tight
 * and hazy far off, wide and dark close by, under a band of mist. A big swell rolls left to right, dark in its troughs and
 * lighter on its crests; light glints off the water in short strokes that gather on the crests (whitecaps on the highest) and
 * vanish in the troughs. A strike flickers light across the water round it and drops a shimmering column of reflection under
 * the bolt. The water flows at one steady speed, never stopping (user, 2026-12-27: "the waves bounce with the rhythm and
 * briefly stop; they must flow"): the music's loudness, smoothed over seconds, only makes the sea calmer or rougher, and the
 * beat shows as spray, not as the waves jumping.
 */
function seaRows(s: State, dc: number, dr: number, swell: number, litCol: number, reach: number, tick: number): void {
  const buf = s.buf
  const horizon = s.ground[0]!
  const depth = Math.max(1, dr - horizon)
  const t = s.seaT // one steady clock
  const lit = reach > 0
  // The horizon is no ruler: the far swell bumps it up a dot or two, rolling left to right, higher in a rough sea (user,
  // 2026-12-27: "the horizon is perfectly flat"). Above that edge, mist fades the sea into the sky.
  const bump = 1.5 + Math.min(1.5, swell * 0.8)
  for (let x = 0; x < dc; x++) {
    const v = fsin(x * 0.19 - t * 0.6) * 0.6 + fsin(x * 0.43 - t * 1.1 + 1) * 0.4
    const edge = horizon - Math.max(0, Math.round(v * bump))
    s.edge[x] = edge
    for (let y = Math.max(0, edge - 3); y < edge; y++) {
      const k = edge - y // 3, 2, 1
      if (buf[y * dc + x] === 0 && hash3(x, y, 1) < 200 - k * 55) buf[y * dc + x] = C_SEA_FAR
    }
    for (let y = edge; y < horizon; y++) buf[y * dc + x] = C_SEA_FAR // the far swell standing above the line
  }
  // The water: darker from the hazy horizon to the deep near sea, its shade drifting slowly with the swell.
  for (let y = horizon; y < dr; y++) {
    const z = (y - horizon + 1) / depth // 0 far, 1 near
    const row = y * dc
    const rw = 1 + z * reach * 0.18
    for (let x = 0; x < dc; x++) {
      const shade = z * 0.9 + swellAt(x, y, z, t) * 0.1
      let c = shade < 0.22 ? C_SEA_FAR : shade < 0.58 ? C_SEA_MID : C_SEA_NEAR
      if (lit) {
        const d = Math.abs(x - litCol)
        // The strike's reflection: broken, flickering strokes in a column under the bolt.
        if (d < rw && hash3(x >> 1, y, tick) < 150) c = C_FOAM_LIT
        // Its light flickering across the water round it, thinning with the distance.
        else if (d < reach * 1.5 && hash3(x, y, tick) < 70 * (1 - d / (reach * 1.5))) c = C_SEA_TOP
      }
      buf[row + x] = c
    }
  }
  for (let x = 0; x < dc; x++) buf[s.edge[x]! * dc + x] = C_SEA_TOP // the bright edge of the far water
  // The swell, as the Storm Theme's sea draws it, made to flow: each row is a crest line with a dark trough under it, rolling
  // left to right without pause. Depth reads from every cue at once: far rows small, slow, thin, their crests only a dim line;
  // near rows big, fast, with deep troughs and bright whitecaps running along their crests. A rough sea (loud music) raises
  // the swell and breaks more crests white; a calm one (quiet music) lays it down, at the same speed.
  for (let k = 0; k < s.wn; k++) {
    const p = (k + 1) / (s.wn + 0.5) // 0 far, 1 near
    const roll = t * (0.12 + p * 0.9) // parallax: the near swell passes much faster
    const amp = s.wamp[k]! * (0.55 + swell * 0.55)
    const f = s.wf[k]!
    const ph = s.wph[k]! - roll
    const shift = t * s.wv[k]! * (0.4 + p * 1.4) // whitecaps run along the crests, smoothly
    const cap = s.wcap[k]! + 0.12 - Math.min(0.3, swell * 0.18)
    const base = s.wy[k]!
    const trough = 1 + Math.round(p * 2) // deeper close by
    const foamy = p > 0.3 // far crests are a dim line, not foam
    for (let x = 0; x < dc; x++) {
      const y = Math.round(base + amp * fsin(x * f + ph))
      if (y <= horizon || y + 1 >= dr) continue
      for (let d = 1; d <= trough && y + d < dr; d++) if (d < trough || hash3(x, y, 5) < 140) buf[(y + d) * dc + x] = C_SEA_FAR
      const w = fsin(x * f + ph - shift)
      if (w >= cap && foamy) {
        const top = y - (w > 0.93 && p > 0.6 ? 1 : 0)
        buf[top * dc + x] = w > 0.9 ? (lit && Math.abs(x - litCol) < reach ? C_FOAM_LIT : C_FOAM) : C_SEA_TOP
      } else if (w > cap - 0.22) buf[y * dc + x] = C_SEA_TOP // the light on the crest
    }
  }
}

/** A small hash of three integers, 0..255, for flicker that does not crawl. */
function hash3(a: number, b: number, c: number): number {
  let v = (a * 374761393 + b * 668265263 + c * 2147483647) | 0
  v = (v ^ (v >>> 13)) * 1274126177
  return ((v ^ (v >>> 16)) >>> 0) & 255
}

/**
 * Throw `n` spray drops from the water: at column `at` on the horizon (where a bolt hits), or at random spots of the nearer
 * sea when `at` is -1. Each falls back into the row it rose from.
 */
function spray(s: State, rng: { next(): number }, at: number, n: number, dc: number, dr: number): void {
  const horizon = s.ground[0]!
  for (let i = 0, made = 0; i < MAX_SPRAY && made < n; i++) {
    if (s.sOn[i]) continue
    let x = at >= 0 ? at + (rng.next() - 0.5) * 6 : rng.next() * dc
    let y = at >= 0 ? horizon + 1 : horizon + (dr - horizon) * (0.35 + rng.next() * 0.6)
    // Leap from a crest: try a few spots and keep the first on the swell's high part.
    for (let tries = 0; at < 0 && tries < 4; tries++) {
      const z = (y - horizon + 1) / Math.max(1, dr - horizon)
      if (swellAt(x, Math.round(y), z, s.seaT) > 0.3) break
      x = rng.next() * dc
      y = horizon + (dr - horizon) * (0.35 + rng.next() * 0.6)
    }
    s.sx[i] = x
    s.sy[i] = y - 1
    s.sFloor[i] = y
    s.svx[i] = (rng.next() - 0.5) * 14
    s.svy[i] = -(18 + rng.next() * 24)
    s.sOn[i] = 1
    made++
  }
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
  s.farLit = new Uint8Array(dc)
  s.edge = new Int16Array(dc)
  s.img.ensure(dc, dr)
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
  for (let L = 0; L < 3; L++) {
    let last = 0
    for (let i = 0; i < dc * dr; i++) if (s.clouds[L * dc * dr + i] !== 0) last = Math.floor(i / dc)
    s.cloudRows[L] = last + 1
  }
  // The near layer's lowest cloud dot per column: where a bolt leaves the cloud.
  const near = 2 * dc * dr
  for (let x = 0; x < dc; x++) {
    let b = 0
    for (let y = 0; y < dr; y++) if (s.clouds[near + y * dc + x] !== 0) b = y
    s.nearBottom[x] = Math.min(dr - 2, b + 1)
  }
  // The water starts at the far waves' still line; bolts strike there, rain ends there.
  for (let x = 0; x < dc; x++) s.ground[x] = Math.max(1, Math.min(dr - 1, Math.round(dr * HORIZON)))
  // Swell rows, closer together near the horizon, each a dark trough under a crest (the Storm Theme's sea, scene stormSea).
  const hY = s.ground[0]!
  const u = Math.max(0.5, dr / 120)
  const nRows = Math.min(64, Math.max(3, Math.round((dr - hY) / (5 * u))))
  for (let k = 1; k <= nRows; k++) {
    const p = k / (nRows + 0.5)
    s.wy[k - 1] = hY + (dr - hY) * Math.pow(p, 1.55)
    s.wamp[k - 1] = 0.6 + p * 3.2 * u
    s.wf[k - 1] = (0.09 + rng.next() * 0.05) / (0.6 + p * 1.6) / u
    s.wph[k - 1] = rng.next() * Math.PI * 2
    s.wv[k - 1] = 0.5 + rng.next() * 0.5
    s.wcap[k - 1] = 0.72 - p * 0.2
  }
  s.wn = nRows
  s.sOn.fill(0)
  for (let i = 0; i < MAX_RAIN; i++) {
    s.rx[i] = rng.next() * dc
    s.ry[i] = rng.next() * dr
  }
}

export default defineViz<State>({
  id: 'lightning',
  label: 'lightning',
  description: 'A pixel thunderstorm at sea: billowing clouds, rain, rolling waves; bolts strike on the beat, spray leaps with the rhythm.',
  needs: 'mono',
  order: 90,
  init: () => ({
    gen: -1,
    dc: 0,
    dr: 0,
    clouds: new Uint8Array(0),
    nearBottom: new Int16Array(0),
    cloudRows: new Int16Array(3),
    drift: new Float32Array(3),
    ground: new Int16Array(0),
    seaT: 0,
    wy: new Float32Array(64),
    wamp: new Float32Array(64),
    wf: new Float32Array(64),
    wph: new Float32Array(64),
    wv: new Float32Array(64),
    wcap: new Float32Array(64),
    wn: 0,
    seaEnergy: 0,
    sFloor: new Float32Array(MAX_SPRAY),
    sx: new Float32Array(MAX_SPRAY),
    sy: new Float32Array(MAX_SPRAY),
    svx: new Float32Array(MAX_SPRAY),
    svy: new Float32Array(MAX_SPRAY),
    sOn: new Uint8Array(MAX_SPRAY),
    buf: new Uint8Array(0),
    colours: new Uint32Array(COLOURS),
    img: new CellImage(),
    farLit: new Uint8Array(0),
    edge: new Int16Array(0),
    cloudCache: new Uint8Array(0),
    cloudKey: -1,
    gaps: null,
    gapsKey: '',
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
      const c = new Uint32Array(COLOURS)
      const set = (i: number, rgb: Rgb) => (c[i] = packAbgr(rgb))
      set(C_FAR_D, mixRgb(r.bg, r.muted, 0.14))
      set(C_FAR_L, mixRgb(r.bg, r.muted, 0.26))
      set(C_FAR_LIT, mixRgb(r.bg, r.fg, 0.4))
      set(C_MID_D, mixRgb(r.bg, r.muted, 0.24))
      set(C_MID_M, mixRgb(r.bg, r.muted, 0.4))
      set(C_MID_L, mixRgb(r.bg, r.muted, 0.52))
      set(C_NEAR_D, mixRgb(r.bg, r.muted, 0.32))
      set(C_NEAR_M, mixRgb(r.bg, r.muted, 0.55))
      set(C_NEAR_L, mixRgb(r.bg, r.muted, 0.78))
      set(C_LIT, mixRgb(r.muted, r.fg, 0.7))
      set(C_LIT_CORE, r.fg)
      set(C_RAIN, mixRgb(r.bg, r.muted, 0.5))
      set(C_SEA_FAR, mixRgb(r.bg, r.accent2, 0.12))
      set(C_SEA_MID, mixRgb(r.bg, r.accent2, 0.2))
      set(C_SEA_NEAR, mixRgb(r.bg, r.accent2, 0.3))
      set(C_FBOLT, mixRgb(r.muted, r.fg, 0.3))
      set(C_FBOLT_DIM, mixRgb(r.bg, r.muted, 0.55))
      set(C_SPARK, r.accent2)
      set(C_SPARK_DIM, r.muted)
      set(C_TRUNK, r.fg)
      set(C_TRUNK_DIM, r.accent)
      set(C_FOAM, mixRgb(r.muted, r.fg, 0.4))
      set(C_FOAM_LIT, r.accent2)
      set(C_SEA_TOP, mixRgb(r.bg, r.accent2, 0.45))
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
    const litY = litCol >= 0 ? s.nearBottom[(litCol - Math.floor(s.drift[2]) + dc) % dc]! : 0

    // Columns a lit far bolt glows in (marked once, not checked per dot).
    s.farLit.fill(0)
    for (let i = NEAR; i < SLOTS; i++) {
      if (s.age[i] < 0 || s.age[i] >= FLICKER[0]) continue
      const w = Math.ceil(dc * 0.06)
      for (let x = Math.max(0, s.col[i] - w); x <= Math.min(dc - 1, s.col[i] + w); x++) s.farLit[x] = 1
    }

    // Clouds, far to near, each drifting at its own speed (faster with the music). They move a dot at a time, a few times a
    // second: unless a layer moved a whole dot or a strike lights them, last frame's clouds are copied in one block.
    let farLitAny = 0
    for (let x = 0; x < dc; x++) farLitAny |= s.farLit[x]!
    let offKey = 0
    for (let L = 0; L < 3; L++) {
      s.drift[L] = (s.drift[L] + dt * LAYER_SPEED[L] * (0.4 + frame.energy)) % dc
      offKey = offKey * 4096 + Math.floor(s.drift[L])
    }
    const cloudEnd = Math.max(s.cloudRows[0]!, s.cloudRows[1]!, s.cloudRows[2]!) * dc
    const reuse = reach <= 0 && farLitAny === 0 && s.cloudKey === offKey && s.cloudCache.length === cloudEnd
    if (reuse) buf.set(s.cloudCache)
    for (let L = 0; L < 3 && !reuse; L++) {
      const off = Math.floor(s.drift[L])
      const tones = LAYER_TONES[L]
      const layer = L * dc * dr
      // Squared distances: no square root per dot.
      const r2 = reach > 0 ? reach * reach : -1
      const far2 = r2 * 1.44
      const mid2 = r2 * 0.36
      const core2 = r2 * 0.09
      for (let y = 0; y < s.cloudRows[L]; y++) {
        const row = y * dc
        const src = layer + row
        const dy2 = (y - litY) * (y - litY)
        // Left to right: the picture at column x is the cloud from `off` columns to its left (wrapped without a division).
        let sx = off === 0 ? 0 : dc - off
        for (let x = 0; x < dc; x++, sx++) {
          if (sx >= dc) sx -= dc
          const t = s.clouds[src + sx]
          if (t === 0) continue
          let c: number = tones[t - 1]
          const d2 = r2 > 0 ? (x - litCol) * (x - litCol) + dy2 : Infinity
          if (L === 0) {
            // The distant layer: a far bolt glows round its column; a near strike lights it faintly.
            if (s.farLit[x] === 1 || d2 < far2) c = t === 3 ? C_FAR_LIT : C_FAR_L
          } else if (d2 < r2) {
            if (d2 < core2 && t >= 2) c = C_LIT_CORE
            else if (d2 < mid2 && t >= 2) c = C_LIT
            else c = t === 1 ? (L === 1 ? C_MID_L : C_NEAR_M) : C_LIT
          }
          buf[row + x] = c
        }
      }
    }
    if (!reuse) {
      // Keep this frame's clouds for the next ones, unless they were lit (that changes every frame of a strike).
      if (s.cloudCache.length !== cloudEnd) s.cloudCache = new Uint8Array(cloudEnd)
      const cache = s.cloudCache
      for (let j = 0; j < cloudEnd; j++) cache[j] = buf[j]!
      s.cloudKey = reach <= 0 && farLitAny === 0 ? offKey : -1
    }

    // Rain: slanted streaks, heavier with the music, each falling into the sea at its own depth (near or far) and splashing
    // there (the splash is drawn over the sea, further down).
    const drops = Math.min(MAX_RAIN, Math.round((dc * dr) / 150))
    const fall = dt * (34 + frame.energy * 30)
    const shown = sound ? drops : drops >> 2
    const seaTop = s.ground[0]!
    for (let i = 0; i < drops; i++) {
      s.ry[i] += fall
      s.rx[i] += fall * 0.3
      if (s.ry[i] >= landRow(i, seaTop, dr) + 3) {
        s.ry[i] = -ctx.rng.next() * dr * 0.3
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

    // The sea (behind the near bolts, which strike its horizon), its swell lifted by the bass.
    s.seaT += dt
    const beatNow = sound && (gridBeat || (!locked && frame.beat && s.bassAvg > MUSIC_BASS))
    // How rough the sea is: the loudness smoothed over about 3 s, so it eases up and down and never jumps with a beat.
    s.seaEnergy += (frame.energy - s.seaEnergy) * Math.min(1, dt / 3)
    const swell = Math.min(1.6, 0.35 + s.seaEnergy * 1.8)
    seaRows(s, dc, dr, swell, litCol, reach, Math.floor(frame.now / 70))
    // Rain splashing into the sea: a drop that reached its row shows a small splash there for a moment.
    for (let i = 0; i < shown; i++) {
      const land = landRow(i, seaTop, dr)
      if (s.ry[i] < land) continue
      const x = Math.floor(s.rx[i]) % dc
      if (x < 1 || x >= dc - 1) continue
      const j = land * dc + x
      buf[j] = C_SEA_TOP
      // Near the viewer the splash is wider: a crown of three dots.
      if (land > seaTop + (dr - seaTop) * 0.5 && s.ry[i] < land + 1.5) {
        buf[j - 1] = C_SEA_TOP
        buf[j + 1] = C_SEA_TOP
        if (land > 0) buf[j - dc] = C_FOAM
      }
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

    // Spray: on every grid beat drops leap from the water and fall back; a near bolt throws some where it hits.
    if (beatNow) spray(s, ctx.rng, -1, 6 + Math.round(frame.energy * 16), dc, dr)
    if (strikeNow) spray(s, ctx.rng, Math.round(s.col[(s.next + NEAR - 1) % NEAR]!), 10, dc, dr)
    for (let i = 0; i < MAX_SPRAY; i++) {
      if (!s.sOn[i]) continue
      s.svy[i] += 70 * dt // gravity, dots per second squared
      s.sx[i] += s.svx[i] * dt
      s.sy[i] += s.svy[i] * dt
      const x = Math.round(s.sx[i])
      const y = Math.round(s.sy[i])
      if (x < 0 || x >= dc || y >= dr || (s.svy[i] > 0 && s.sy[i] >= s.sFloor[i]!)) {
        s.sOn[i] = 0
        continue
      }
      if (y >= 0) buf[y * dc + x] = C_FOAM
    }

    // Draw: the colour indices become one image (a pixel per dot, the background see-through), scaled onto the grid in one
    // call; then the gap between dots is cut out, one clear per column and per row, so it still reads as a dot grid.
    const px = s.img.px32
    const table = s.colours
    const n = dc * dr
    for (let j = 0; j < n; j++) px[j] = table[buf[j]]
    s.img.blit(g, ox, oy, dc * dw, dr * dh)
    if (gap > 0) {
      // The gaps between dots, cut out in one draw: a mask made once per size (one clear per line would be hundreds of calls).
      const W = Math.ceil(dc * dw)
      const H = Math.ceil(dr * dh)
      const key = `${dc}x${dr}:${dw}:${dh}:${gap}`
      if (s.gapsKey !== key) {
        s.gapsKey = key
        const m = s.gaps ?? document.createElement('canvas')
        m.width = Math.max(1, W)
        m.height = Math.max(1, H)
        const mg = m.getContext('2d')
        if (mg) {
          mg.clearRect(0, 0, W, H)
          mg.fillStyle = '#000'
          for (let x = 1; x <= dc; x++) mg.fillRect(Math.round(x * dw) - gap, 0, gap, H)
          for (let y = 1; y <= dr; y++) mg.fillRect(0, Math.round(y * dh) - gap, W, gap)
        }
        s.gaps = m
      }
      if (s.gaps) {
        g.globalCompositeOperation = 'destination-out'
        g.drawImage(s.gaps, ox, oy)
        g.globalCompositeOperation = 'source-over'
      }
    }
  },
})
