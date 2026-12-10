// Pure maths for the classic desktop-player style Visualizers (analyzer, oscillo, warp). Original code: no artwork or names
// from any real player. Nothing here allocates per call; the modes own the buffers and pass them in.

/** The bar grid for a canvas `cols` cells wide: one-cell bars with one-cell gaps, as many as fit up to `maxBars`, centred. */
export function barLayout(cols: number, maxBars: number): { n: number; x0: number } {
  const fit = Math.max(1, Math.floor((Math.max(1, cols) + 1) / 2))
  const n = Math.max(1, Math.min(fit, Math.max(1, maxBars)))
  const used = 2 * n - 1
  return { n, x0: Math.max(0, Math.floor((cols - used) / 2)) }
}

/**
 * Bar levels from the 96 log-spaced Visualizer bands. The bands are already log-spaced in frequency, so a linear walk over the
 * band index is a log walk over Hz: every bar gets an equal slice of the octaves. Fewer bars than bands: loudest band of the
 * slice. More bars than bands: linear blend between neighbours. Every band belongs to some bar.
 */
export function mapBars(bands: ArrayLike<number>, bandCount: number, out: Float32Array, n: number): void {
  if (bandCount <= 0 || n <= 0) return
  if (n <= bandCount) {
    const r = bandCount / n
    for (let j = 0; j < n; j++) {
      const lo = Math.floor(j * r)
      let hi = Math.floor((j + 1) * r)
      if (hi <= lo) hi = lo + 1
      if (hi > bandCount) hi = bandCount
      let m = 0
      for (let k = lo; k < hi; k++) if (bands[k] > m) m = bands[k]
      out[j] = m
    }
  } else {
    const r = (bandCount - 1) / Math.max(1, n - 1)
    for (let j = 0; j < n; j++) {
      const x = j * r
      const i0 = Math.floor(x)
      const i1 = i0 + 1 < bandCount ? i0 + 1 : i0
      const f = x - i0
      out[j] = bands[i0] * (1 - f) + bands[i1] * f
    }
  }
}

/** Time constants of a bar: it jumps to a louder level almost at once and falls back with a smooth exponential decay. */
export const BAR_RISE_TAU = 0.02
export const BAR_FALL_TAU = 0.22

/** One step of a bar level toward `target`. Frame-rate independent; always between `cur` and `target`. */
export function stepBar(cur: number, target: number, dt: number): number {
  const tau = target >= cur ? BAR_RISE_TAU : BAR_FALL_TAU
  return cur + (target - cur) * (1 - Math.exp(-dt / tau))
}

/** A peak dot holds for this long after it is set, then falls under gravity (level units per second squared). */
export const PEAK_HOLD = 0.55
export const PEAK_GRAVITY = 3.2

/**
 * Peak dots under gravity. A dot that the bar reaches jumps to it and holds for PEAK_HOLD seconds; after that its speed grows
 * with time, so it falls slowly first and then faster. It never sinks below the bar (and then stops and holds again).
 * `peak`, `vel` and `hold` are per-bar arrays; only the first `n` entries are touched.
 */
export function stepPeaks(peak: Float32Array, vel: Float32Array, hold: Float32Array, level: ArrayLike<number>, n: number, dt: number): void {
  for (let i = 0; i < n; i++) {
    const lv = level[i]
    if (lv >= peak[i]) {
      peak[i] = lv
      vel[i] = 0
      hold[i] = PEAK_HOLD
    } else if (hold[i] > 0) {
      hold[i] -= dt
    } else {
      vel[i] += PEAK_GRAVITY * dt
      peak[i] -= vel[i] * dt
      if (peak[i] <= lv) {
        peak[i] = lv
        vel[i] = 0
        hold[i] = PEAK_HOLD * 0.5
      }
    }
  }
}

/** A 0..1 level as a whole number of steps, 0..steps. */
export function quantise(level: number, steps: number): number {
  const l = level < 0 ? 0 : level > 1 ? 1 : level
  return Math.round(l * steps)
}

/** Vertical steps per text row so a canvas `rows` tall has at least `minLevels` levels. At least 4 per row. */
export function stepsPerRow(rows: number, minLevels: number): number {
  return Math.max(4, Math.ceil(minLevels / Math.max(1, rows)))
}

// ---------- warp (feedback tunnel) ----------

/**
 * One feedback step. `dst` becomes `src` zoomed outward by `zoom` and rotated by `ang` radians about the centre, times `decay`.
 * The buffers hold `cols` x `rows` cell intensities; `aspect` is cell height over cell width, so a turn is a real turn and not
 * a squashed one. For each destination cell the source position is found by the inverse transform and read with a bilinear
 * blend (or the nearest cell when `smooth` is false). Anything that would read outside the buffer reads as 0, so what zooms
 * off the edge is gone. Values never exceed `decay` times the largest source value.
 */
export function warpStep(src: Float32Array, dst: Float32Array, cols: number, rows: number, aspect: number, zoom: number, ang: number, decay: number, smooth: boolean): void {
  const cosA = Math.cos(ang) / zoom
  const sinA = Math.sin(ang) / zoom
  const hx = cols / 2 - 0.5
  const hy = rows / 2 - 0.5
  for (let r = 0; r < rows; r++) {
    const y = (r - hy) * aspect
    // Source position of column 0 in this row, then one step per column.
    let sx = cosA * -hx + sinA * y
    let sy = -sinA * -hx + cosA * y
    const row = r * cols
    for (let c = 0; c < cols; c++) {
      const u = sx + hx
      const v = sy / aspect + hy
      let val = 0
      if (smooth) {
        if (u > -1 && v > -1 && u < cols && v < rows) {
          const i0 = Math.floor(u)
          const j0 = Math.floor(v)
          const fx = u - i0
          const fy = v - j0
          const i1 = i0 + 1
          const j1 = j0 + 1
          const a = i0 >= 0 && j0 >= 0 ? src[j0 * cols + i0] : 0
          const b = i1 < cols && j0 >= 0 ? src[j0 * cols + i1] : 0
          const cc = i0 >= 0 && j1 < rows ? src[j1 * cols + i0] : 0
          const d = i1 < cols && j1 < rows ? src[j1 * cols + i1] : 0
          val = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy
        }
      } else {
        const i = Math.round(u)
        const j = Math.round(v)
        if (i >= 0 && j >= 0 && i < cols && j < rows) val = src[j * cols + i]
      }
      dst[row + c] = val * decay
      sx += cosA
      sy -= sinA
    }
  }
}

/** Rotation direction after `beats` beats: flips every `every` beats. 1 or -1. */
export function spinDirection(beats: number, every: number): 1 | -1 {
  return Math.floor(beats / Math.max(1, every)) % 2 === 0 ? 1 : -1
}

/** Cell-block size (1, 2, 3 ...) so the feedback buffer for `cols` x `rows` cells holds at most `maxCells` blocks. */
export function warpBlock(cols: number, rows: number, maxCells: number): number {
  let k = 1
  while (Math.ceil(cols / k) * Math.ceil(rows / k) > maxCells) k++
  return k
}

/** Colour-ramp bucket for an intensity 0..1: 0 is background (not drawn), 1..levels-1 are ramp steps. */
export function rampBucket(v: number, levels: number, floor: number): number {
  if (!(v > floor)) return 0
  const t = (v - floor) / (1 - floor)
  const k = 1 + Math.floor((t > 1 ? 1 : t) * (levels - 1.0001))
  return k < levels ? k : levels - 1
}

// ---------- shared helpers for the feedback and particle modes ----------

/** The user's prefers-reduced-motion query, or null where there is no matchMedia (tests, old engines). Call once, in `init`. */
export function reducedMotionQuery(): MediaQueryList | null {
  return typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
}

/**
 * Sort `cells` intensities into colour-ramp buckets by counting sort, with no allocation: `bucket[i]` is the ramp step of cell i,
 * `start[b]..start[b + 1]` is the slice of `order` that holds the cells of bucket b. `start` and `fill` are `levels + 1` and
 * `levels` long, `order` and `bucket` at least `cells` long. `square` ramps the intensity first (a squashed trail, as in warp).
 */
export function bucketCells(buf: Float32Array, cells: number, levels: number, floor: number, square: boolean, bucket: Uint8Array, start: Uint32Array, fill: Uint32Array, order: Uint32Array): void {
  start.fill(0)
  for (let i = 0; i < cells; i++) {
    const v = buf[i]
    const b = rampBucket(square ? v * v : v, levels, floor)
    bucket[i] = b
    start[b + 1]++
  }
  for (let b = 0; b < levels; b++) {
    start[b + 1] += start[b]
    fill[b] = start[b]
  }
  for (let i = 0; i < cells; i++) order[fill[bucket[i]]++] = i
}

/** One flat fill per ramp bucket (1..levels-1) of a block grid. Block (c, r) covers `block` x `block` text cells. */
export function fillBuckets(g: CanvasRenderingContext2D, ox: number, oy: number, cw: number, ch: number, cols: number, rows: number, block: number, bc: number, levels: number, start: Uint32Array, order: Uint32Array, css: readonly string[]): void {
  const bw = block * cw
  const bh = block * ch
  const gw = cols * cw
  const gh = rows * ch
  for (let b = 1; b < levels; b++) {
    const from = start[b]
    const to = start[b + 1]
    if (to === from) continue
    g.fillStyle = css[b]
    g.beginPath()
    for (let k = from; k < to; k++) {
      const idx = order[k]
      const c = idx % bc
      const r = (idx - c) / bc
      const x = c * bw
      const y = r * bh
      g.rect(ox + x, oy + y, Math.min(bw, gw - x), Math.min(bh, gh - y))
    }
    g.fill()
  }
}

/** Raise one cell of an intensity buffer to at least `level`. Off-buffer positions are ignored; positions round to the nearest cell. */
export function stampCell(buf: Float32Array, bc: number, br: number, x: number, y: number, level: number): void {
  const u = Math.round(x)
  const v = Math.round(y)
  if (u < 0 || v < 0 || u >= bc || v >= br) return
  const i = v * bc + u
  if (buf[i] < level) buf[i] = level
}

// ---------- vu (twin analog meters) ----------

/** Needle response: a damped second-order system. With these, it reaches 99% of a step in about 300 ms and overshoots by 1.5%. */
export const VU_OMEGA = 13
export const VU_ZETA = 0.8
/** The needle can swing a little past full scale, as a real one does before it hits its stop. */
export const VU_MAX_POS = 1.06
/** Reference level: 0 VU is this RMS level, in dB below digital full scale. A full-scale sine is -3 dBFS RMS, so it reads +9 VU. */
export const VU_REF_DBFS = -12
/** The scale runs from -20 VU to +3 VU; the arc is linear in voltage, as on a real meter, so 0 VU sits at about 71%. */
export const VU_MIN_DB = -20
export const VU_MAX_DB = 3
/** Tick marks, in VU. The labelled ones are the majors. */
export const VU_TICKS: readonly number[] = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3]
export const VU_MAJOR: readonly number[] = [-20, -10, -5, 0, 3]
/** A peak lamp lights on a sample this close to full scale and stays lit this long. */
export const VU_CLIP = 0.97
export const VU_LAMP_HOLD = 1

/** Needle position 0..1 along the arc for a level in VU (0 VU = reference). Linear in voltage, so it does not reach 0 until silence. */
export function vuPosition(db: number): number {
  return Math.pow(10, (db - VU_MAX_DB) / 20)
}

/** Needle target 0..VU_MAX_POS for an RMS level (0..1 of full scale). */
export function rmsToVuPos(rms: number): number {
  if (!(rms > 0)) return 0
  const t = (rms / Math.pow(10, VU_REF_DBFS / 20)) * Math.pow(10, -VU_MAX_DB / 20)
  return t > VU_MAX_POS ? VU_MAX_POS : t
}

/** A needle with VU ballistics. `step` advances it exactly (closed form), so it is stable and frame-rate independent at any dt. */
export class VuNeedle {
  pos = 0
  vel = 0
  step(target: number, dt: number, omega = VU_OMEGA, zeta = VU_ZETA): void {
    if (!(dt > 0)) return
    const e0 = this.pos - target
    const v0 = this.vel
    let e: number
    let v: number
    if (zeta >= 1) {
      // Critically damped: no overshoot.
      const ex = Math.exp(-omega * dt)
      const c = v0 + omega * e0
      e = ex * (e0 + c * dt)
      v = ex * (v0 - omega * c * dt)
    } else {
      const a = zeta * omega
      const wd = omega * Math.sqrt(1 - zeta * zeta)
      const ex = Math.exp(-a * dt)
      const cs = Math.cos(wd * dt)
      const sn = Math.sin(wd * dt)
      const b = (v0 + a * e0) / wd
      e = ex * (e0 * cs + b * sn)
      v = ex * (-a * e0 * cs - a * b * sn - e0 * wd * sn + b * wd * cs)
    }
    let p = target + e
    if (p < 0) {
      p = 0
      v = 0
    } else if (p > VU_MAX_POS) {
      p = VU_MAX_POS
      v = 0
    }
    this.pos = p
    this.vel = v
  }
  reset(): void {
    this.pos = 0
    this.vel = 0
  }
}

/** Seconds a peak lamp stays lit after this frame: `hold` again on a hit, otherwise counting down to 0. */
export function lampStep(remaining: number, hit: boolean, dt: number, hold = VU_LAMP_HOLD): number {
  if (hit) return hold
  return remaining > dt ? remaining - dt : 0
}

/** Needle angle in radians from straight up, -sweep (pos 0) to +sweep (pos 1). */
export function vuAngle(pos: number, sweep: number): number {
  return (pos * 2 - 1) * sweep
}

// ---------- superscope (rotating 3D point shape) ----------

export const SHAPE_COUNT = 4
export const SHAPE_NAMES: readonly string[] = ['sphere', 'torus', 'spiral', 'ribbon']
/** Every base shape stays inside the unit sphere. */
export const SHAPE_RADIUS = 1
/** Bass can swell the radius by up to this fraction, and the ripple adds up to this fraction on top: the largest radius is bounded. */
export const SWELL_MAX = 0.3
export const RIPPLE_MAX = 0.15
export const MAX_RADIUS = SHAPE_RADIUS * (1 + SWELL_MAX) * (1 + RIPPLE_MAX)
/** Camera distance from the centre of the shape, in shape radii. Larger than MAX_RADIUS, so no point is ever behind the camera. */
export const CAMERA_DIST = 4

/**
 * Fill `out` (3 floats per point: x, y, z) with `n` points of shape `kind` (0 sphere, 1 torus, 2 spiral, 3 twisted ribbon).
 * Point i is the same "slot" in every shape, so a morph is a straight blend of the arrays. `n` should be 960 for the grid shapes
 * (torus 48 x 20, ribbon 120 x 8) to tile exactly; other counts still work and just leave a partial last row.
 */
export function fillShape(kind: number, out: Float32Array, n: number): void {
  const GOLDEN = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < n; i++) {
    let x = 0
    let y = 0
    let z = 0
    if (kind === 0) {
      // Fibonacci sphere: even coverage.
      y = 1 - (2 * (i + 0.5)) / n
      const r = Math.sqrt(Math.max(0, 1 - y * y))
      const a = i * GOLDEN
      x = Math.cos(a) * r
      z = Math.sin(a) * r
    } else if (kind === 1) {
      // Torus: 48 points around the tube, then the next ring.
      const NU = 48
      const NV = Math.max(1, Math.round(n / NU))
      const a = (2 * Math.PI * (i % NU)) / NU
      const b = (2 * Math.PI * Math.floor(i / NU)) / NV
      const rho = 0.7 + 0.3 * Math.cos(a)
      x = rho * Math.cos(b)
      z = rho * Math.sin(b)
      y = 0.3 * Math.sin(a)
    } else if (kind === 2) {
      // Spindle spiral: five turns from the bottom to the top, widest in the middle.
      const t = n > 1 ? i / (n - 1) : 0
      const a = t * 2 * Math.PI * 5
      const r = 0.7 * Math.sin(Math.PI * t)
      x = r * Math.cos(a)
      z = r * Math.sin(a)
      y = (2 * t - 1) * 0.95
    } else {
      // Ribbon with three half twists: 120 steps around, 8 across.
      const NU = 120
      const NV = Math.max(1, Math.round(n / NU))
      const u = (2 * Math.PI * (i % NU)) / NU
      const w = NV > 1 ? (Math.floor(i / NU) / (NV - 1) - 0.5) * 0.6 : 0
      const tw = 1.5 * u
      const rho = 0.68 + w * Math.cos(tw)
      x = rho * Math.cos(u)
      y = rho * Math.sin(u)
      z = w * Math.sin(tw)
    }
    out[i * 3] = x
    out[i * 3 + 1] = y
    out[i * 3 + 2] = z
  }
}

/** Perspective scale for a point at depth `z` (positive is away from the camera): 1 at z = 0, bigger when nearer. */
export function perspectiveScale(z: number, dist: number = CAMERA_DIST): number {
  const d = dist + z
  return d > 0.05 ? dist / d : dist / 0.05
}

/** Pixels per unit of x and y so the largest possible radius, at its nearest, still fits `half` (the smaller half-extent of the canvas). */
export function fitFocal(half: number, rMax: number = MAX_RADIUS, dist: number = CAMERA_DIST): number {
  return half / (rMax * perspectiveScale(-rMax, dist))
}

/** Nearness 0..1 of a point at depth `z` among depths -zr..zr: 1 is the nearest. */
export function depthShade(z: number, zr: number): number {
  const t = 0.5 - z / (2 * zr)
  return t < 0 ? 0 : t > 1 ? 1 : t
}

/** Seconds a shape takes to morph into the next one, and the whole cycle (the morph at its end). */
export const MORPH_SECONDS = 3
export const CYCLE_SECONDS = 8
/** Beats that cut a cycle short and start the next morph at once (never within MIN_DWELL seconds of the last one). */
export const MORPH_BEATS = 16
export const MIN_DWELL = 2

/** The shape cycle: holds a shape, morphs into the next about every 8 s or on every 16th beat. `t` is the blend 0..1 from `from` to `to`. */
export class ShapeCycle {
  from = 0
  to = 0
  /** Blend between `from` and `to`, 0..1; 0 while holding a shape. */
  t = 0
  morphing = false
  age = 0
  beats = 0
  step(dt: number, beat: boolean, instant = false): void {
    if (beat) this.beats++
    if (this.morphing) {
      this.t += instant ? 1 : dt / MORPH_SECONDS
      if (this.t >= 1) {
        this.from = this.to
        this.t = 0
        this.morphing = false
        this.age = 0
        this.beats = 0
      }
      return
    }
    this.age += dt
    if (this.age >= CYCLE_SECONDS - MORPH_SECONDS || (this.beats >= MORPH_BEATS && this.age >= MIN_DWELL)) {
      this.to = (this.from + 1) % SHAPE_COUNT
      this.morphing = true
      this.t = 0
    }
  }
}

/** Smooth ease for a morph blend: slow start and end. */
export function smooth01(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t
  return x * x * (3 - 2 * x)
}

// ---------- kaleido (mirrored wedges) ----------

/** Wedge count: 6, then 8 after 24 beats, back to 6 after 48. */
export function wedgeCount(beats: number): 6 | 8 {
  return Math.floor(beats / 24) % 2 === 0 ? 6 : 8
}

/** Fold any angle into the first wedge, 0..2π/n, by reflection: the angle every one of the n mirrored wedges maps back to. */
export function foldAngle(theta: number, n: number): number {
  const w = (2 * Math.PI) / n
  const p = 2 * w
  let t = theta % p
  if (t < 0) t += p
  return t <= w ? t : p - t
}

/** The angle of `phi` (0..2π/n, as drawn in the first wedge) in wedge `k`: even wedges copy it, odd ones mirror it. */
export function wedgeAngle(phi: number, k: number, n: number): number {
  const w = (2 * Math.PI) / n
  return k & 1 ? (k + 1) * w - phi : k * w + phi
}

// ---------- burst (beat-triggered particles) ----------

/** How strong a beat is, 0.3..1: bass above its own slow average counts most, loudness the rest. */
export function beatStrength(bass: number, bassAvg: number, energy: number): number {
  const kick = Math.max(0, bass - bassAvg * 1.05) * 4
  const s = 0.3 + 0.5 * Math.min(1, kick) + 0.2 * Math.min(1, energy * 1.5)
  return s > 1 ? 1 : s
}

/**
 * A fixed pool of particles in struct-of-arrays form. Nothing is ever allocated after the constructor: a spawn takes a dead slot,
 * and when the pool is full it takes over the oldest slot, so `count` never exceeds `cap`. `life` is the seconds left (0 = dead),
 * `span` the life it started with, `amp` the brightness the particle starts at.
 */
export class ParticlePool {
  readonly cap: number
  readonly x: Float32Array
  readonly y: Float32Array
  readonly vx: Float32Array
  readonly vy: Float32Array
  readonly life: Float32Array
  readonly span: Float32Array
  readonly amp: Float32Array
  /** Live particles. */
  count = 0
  private cursor = 0
  constructor(cap: number) {
    this.cap = cap
    this.x = new Float32Array(cap)
    this.y = new Float32Array(cap)
    this.vx = new Float32Array(cap)
    this.vy = new Float32Array(cap)
    this.life = new Float32Array(cap)
    this.span = new Float32Array(cap)
    this.amp = new Float32Array(cap)
  }
  /** Add one particle and return its slot. A full pool recycles the slot after the last one taken. */
  spawn(x: number, y: number, vx: number, vy: number, life: number, amp: number): number {
    const cap = this.cap
    let slot = this.cursor
    if (this.count < cap) {
      for (let k = 0; k < cap; k++) {
        const j = (this.cursor + k) % cap
        if (this.life[j] <= 0) {
          slot = j
          break
        }
      }
    }
    if (this.life[slot] <= 0) this.count++
    this.cursor = (slot + 1) % cap
    this.x[slot] = x
    this.y[slot] = y
    this.vx[slot] = vx
    this.vy[slot] = vy
    this.life[slot] = life > 0 ? life : 1e-3
    this.span[slot] = this.life[slot]
    this.amp[slot] = amp
    return slot
  }
  /** Move every live particle by `dt`: drag (1/s) slows it, gravity (units/s², +y is down) pulls it, and its life runs out. */
  step(dt: number, gravity: number, drag: number): void {
    const k = Math.exp(-drag * dt)
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) continue
      this.life[i] -= dt
      if (this.life[i] <= 0) {
        this.life[i] = 0
        this.count--
        continue
      }
      this.vx[i] *= k
      this.vy[i] = this.vy[i] * k + gravity * dt
      this.x[i] += this.vx[i] * dt
      this.y[i] += this.vy[i] * dt
    }
  }
  clear(): void {
    this.life.fill(0)
    this.count = 0
    this.cursor = 0
  }
}
