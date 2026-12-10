// True stereo level maths: per-channel RMS and sample peak from time-domain buffers, VU ballistics, dB scale. Pure plus
// one small class that owns its buffers (nothing allocates per frame).

/** The meter spans -60 dBFS (empty) to 0 dBFS (full). */
export const VU_FLOOR_DB = -60
export const VU_ATTACK_TAU = 0.06
export const VU_RELEASE_TAU = 0.35
export const PEAK_HOLD_S = 1.2
/** Peak marker fall after the hold, in meter units per second (0.4 of 60 dB = 24 dB/s). */
export const PEAK_FALL_PER_S = 0.4
/** At or above this sample peak the channel clipped. */
export const CLIP_DB = 0
export const CLIP_HOLD_S = 2

export const VU_TICKS_DB: readonly number[] = [-60, -40, -30, -20, -10, -6, -3, 0]

/** Linear amplitude to dBFS. Silence is -Infinity, floored at -120 so maths stays finite. */
export function ampToDb(x: number): number {
  return x > 1e-6 ? 20 * Math.log10(x) : -120
}

/** dBFS to a 0..1 meter position. */
export function dbToUnit(db: number, floor = VU_FLOOR_DB): number {
  if (!(db > floor)) return 0
  return db >= 0 ? 1 : (db - floor) / -floor
}

/** The inverse: a 0..1 meter position back to dBFS. */
export function unitToDb(u: number, floor = VU_FLOOR_DB): number {
  return floor + Math.min(1, Math.max(0, u)) * -floor
}

export interface ChannelStat {
  rms: number
  peak: number
}

/** RMS and absolute sample peak of `buf[0..n)` (-1..1 floats). Writes into `out`. */
export function channelStat(buf: ArrayLike<number>, n: number, out: ChannelStat): ChannelStat {
  let sq = 0
  let pk = 0
  const len = Math.min(n, buf.length)
  for (let i = 0; i < len; i++) {
    const v = buf[i]
    sq += v * v
    const a = v < 0 ? -v : v
    if (a > pk) pk = a
  }
  out.rms = len > 0 ? Math.sqrt(sq / len) : 0
  out.peak = pk
  return out
}

/** Exponential approach to `target` with separate attack and release time constants (same look at any frame rate). */
export function ballistic(cur: number, target: number, dt: number, attackTau = VU_ATTACK_TAU, releaseTau = VU_RELEASE_TAU): number {
  const k = 1 - Math.exp(-dt / (target >= cur ? attackTau : releaseTau))
  return cur + (target - cur) * k
}

export interface Channel {
  /** Smoothed RMS meter position 0..1. */
  rms: number
  /** Held sample peak, meter position 0..1. */
  peak: number
  /** Latest RMS and sample peak in dBFS, for readouts. */
  rmsDb: number
  peakDb: number
  /** Seconds the peak marker has been held. */
  age: number
  /** Seconds since the last clip, or Infinity. */
  sinceClip: number
}

export function newChannel(): Channel {
  return { rms: 0, peak: 0, rmsDb: -120, peakDb: -120, age: 0, sinceClip: Infinity }
}

/** Advance one channel by `dt` seconds with this frame's RMS and sample peak (linear). Pure on its argument. */
export function stepChannel(c: Channel, rmsLin: number, peakLin: number, dt: number): void {
  c.rmsDb = ampToDb(rmsLin)
  c.peakDb = ampToDb(peakLin)
  c.rms = ballistic(c.rms, dbToUnit(c.rmsDb), dt)
  const pu = dbToUnit(c.peakDb)
  if (pu >= c.peak) {
    c.peak = pu
    c.age = 0
  } else {
    c.age += dt
    if (c.age > PEAK_HOLD_S) c.peak = Math.max(pu, c.peak - PEAK_FALL_PER_S * dt)
  }
  c.sinceClip = c.peakDb >= CLIP_DB ? 0 : c.sinceClip + dt
}

export function clipping(c: Channel): boolean {
  return c.sinceClip < CLIP_HOLD_S
}

type Reader = Pick<AnalyserNode, 'getFloatTimeDomainData' | 'fftSize'>

/** Two channels fed from a pair of analysers. */
export class StereoMeter {
  readonly l = newChannel()
  readonly r = newChannel()
  private buf = new Float32Array(0)
  private readonly stat: ChannelStat = { rms: 0, peak: 0 }
  private last = -1

  /** Read both analysers. Idempotent per timestamp. With null analysers the meters fall back to silence. */
  update(left: Reader | null, right: Reader | null, now: number): void {
    if (now === this.last) return
    const dt = this.last < 0 ? 1 / 30 : Math.min(0.25, Math.max(0.001, (now - this.last) / 1000))
    this.last = now
    this.feed(this.l, left, dt)
    this.feed(this.r, right, dt)
  }

  private feed(c: Channel, a: Reader | null, dt: number): void {
    if (!a) {
      stepChannel(c, 0, 0, dt)
      return
    }
    if (this.buf.length !== a.fftSize) this.buf = new Float32Array(a.fftSize)
    a.getFloatTimeDomainData(this.buf)
    channelStat(this.buf, this.buf.length, this.stat)
    stepChannel(c, this.stat.rms, this.stat.peak, dt)
  }

  reset(): void {
    Object.assign(this.l, newChannel())
    Object.assign(this.r, newChannel())
    this.last = -1
  }
}

export interface VuTick {
  db: number
  label: string
  /** 0..1 along the meter. */
  unit: number
}

export function vuTicks(ticks: readonly number[] = VU_TICKS_DB): VuTick[] {
  return ticks.map((db) => ({ db, label: String(db), unit: dbToUnit(db) }))
}
