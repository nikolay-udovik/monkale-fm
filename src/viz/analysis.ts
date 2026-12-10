// Audio analysis for the Visualizers. Pure maths plus one Analyzer that owns preallocated buffers.
// Nothing here allocates per frame.

export const BANDS = 96
export const FMIN = 20
export const FMAX = 16000
/** The dB range one bar spans: -90 dB is an empty bar, -20 dB a full one (a loud mastered track peaks near it). */
export const DB_FLOOR = -90
export const DB_CEIL = -20
/** Treble tilt: music loses about 3 dB per octave towards the highs, so bars above 1 kHz get this much back per octave. */
export const TILT_DB_PER_OCT = 3
export const TILT_FROM_HZ = 1000
/** Terrain history rows (sampled at HIST_HZ). */
export const HIST_ROWS = 64
export const HIST_HZ = 15

// ---------- band mapping ----------

export interface BandMap {
  n: number
  binCount: number
  sampleRate: number
  /** Fractional bin position of each band's lower / upper edge. */
  a: Float32Array
  b: Float32Array
}

export function bandEdgeHz(i: number, n: number, fmin = FMIN, fmax = FMAX): number {
  return fmin * Math.pow(fmax / fmin, i / n)
}

/** Log-spaced band edges mapped onto FFT bins. Edges clamp to [0, binCount-1]. */
export function buildBandMap(n: number, sampleRate: number, binCount: number, fmin = FMIN, fmax = FMAX): BandMap {
  const a = new Float32Array(n)
  const b = new Float32Array(n)
  const last = Math.max(0, binCount - 1)
  const toBin = (f: number) => Math.min(last, Math.max(0, (f * 2 * binCount) / sampleRate))
  for (let i = 0; i < n; i++) {
    a[i] = toBin(bandEdgeHz(i, n, fmin, fmax))
    b[i] = toBin(bandEdgeHz(i + 1, n, fmin, fmax))
  }
  return { n, binCount, sampleRate, a, b }
}

/** dB (any real, -Infinity allowed) to a 0..1 bar level between DB_FLOOR and DB_CEIL. */
export function dbToLevel(db: number, floor = DB_FLOOR, ceil = DB_CEIL): number {
  if (!(db > floor)) return 0
  return db >= ceil ? 1 : (db - floor) / (ceil - floor)
}

/** Centre frequency of each band in Hz (geometric mean of its edges). */
export function bandCentreHz(i: number, n: number, fmin = FMIN, fmax = FMAX): number {
  return fmin * Math.pow(fmax / fmin, (i + 0.5) / n)
}

/** Per-band dB added for the treble tilt (0 up to 1 kHz). */
export function buildTilt(n: number, fmin = FMIN, fmax = FMAX): Float32Array {
  const t = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const f = bandCentreHz(i, n, fmin, fmax)
    t[i] = f > TILT_FROM_HZ ? TILT_DB_PER_OCT * Math.log2(f / TILT_FROM_HZ) : 0
  }
  return t
}

/**
 * Read bands from a dB spectrum (`getFloatFrequencyData`) into `out` (0..1 levels).
 * A band narrower than one FFT bin (the lowest octaves) is read by interpolating between the two bins around its
 * centre, in dB, so neighbouring low bands differ smoothly and none is empty or a copy of the next. A band that
 * spans several bins takes the loudest of them. `tilt` is added in dB before the 0..1 scaling.
 */
export function readBandsDb(map: BandMap, db: ArrayLike<number>, out: Float32Array, tilt?: Float32Array): void {
  const last = map.binCount - 1
  for (let i = 0; i < map.n; i++) {
    const a = map.a[i]
    const b = map.b[i]
    let v: number
    if (b - a < 1) {
      const c = (a + b) * 0.5
      const i0 = Math.floor(c)
      const f = c - i0
      const i1 = i0 + 1 > last ? last : i0 + 1
      const d0 = db[i0] > DB_FLOOR - 40 ? db[i0] : DB_FLOOR - 40 // -Infinity (digital silence) would poison the blend
      const d1 = db[i1] > DB_FLOOR - 40 ? db[i1] : DB_FLOOR - 40
      v = d0 * (1 - f) + d1 * f
    } else {
      const lo = Math.ceil(a)
      const hi = Math.min(last, Math.floor(b))
      v = -Infinity
      for (let k = lo; k <= hi; k++) if (db[k] > v) v = db[k]
    }
    out[i] = dbToLevel(v + (tilt ? tilt[i] : 0))
  }
}

/** The same for byte data (`getByteFrequencyData`): bytes scale linearly over the analyser's min/max dB. */
export function readBands(map: BandMap, data: Uint8Array, out: Float32Array, minDb = -100, maxDb = -30): void {
  const last = map.binCount - 1
  const toDb = (x: number) => minDb + (x / 255) * (maxDb - minDb)
  for (let i = 0; i < map.n; i++) {
    const a = map.a[i]
    const b = map.b[i]
    let v: number
    if (b - a < 1) {
      const c = (a + b) * 0.5
      const i0 = Math.floor(c)
      const f = c - i0
      const i1 = i0 + 1 > last ? last : i0 + 1
      v = data[i0] * (1 - f) + data[i1] * f
    } else {
      const lo = Math.ceil(a)
      const hi = Math.min(last, Math.floor(b))
      v = 0
      for (let k = lo; k <= hi; k++) if (data[k] > v) v = data[k]
    }
    out[i] = dbToLevel(toDb(v))
  }
}

/** Resample `src[0..srcLen)` to `dst[0..dstLen)`: max over ranges when shrinking, linear when growing. */
export function resample(src: ArrayLike<number>, srcLen: number, dst: Float32Array, dstLen: number, srcOff = 0): void {
  if (srcLen <= 0 || dstLen <= 0) return
  if (dstLen <= srcLen) {
    const r = srcLen / dstLen
    for (let j = 0; j < dstLen; j++) {
      const lo = Math.floor(j * r)
      let hi = Math.floor((j + 1) * r)
      if (hi <= lo) hi = lo + 1
      if (hi > srcLen) hi = srcLen
      let m = 0
      for (let k = lo; k < hi; k++) if (src[srcOff + k] > m) m = src[srcOff + k]
      dst[j] = m
    }
  } else {
    const r = (srcLen - 1) / Math.max(1, dstLen - 1)
    for (let j = 0; j < dstLen; j++) {
      const x = j * r
      const i0 = Math.floor(x)
      const i1 = i0 + 1 < srcLen ? i0 + 1 : i0
      const f = x - i0
      dst[j] = src[srcOff + i0] * (1 - f) + src[srcOff + i1] * f
    }
  }
}

// ---------- smoothing and peak hold ----------

/** Time constants, seconds: bars jump up quickly and fall back about 5x slower. */
export const ATTACK_TAU = 0.035
export const RELEASE_TAU = 0.18

/** Attack/release smoothing as exponential approach with time constants, so it looks the same at any frame rate. */
export function smoothBands(cur: Float32Array, target: ArrayLike<number>, n: number, dt: number, attackTau = ATTACK_TAU, releaseTau = RELEASE_TAU): void {
  const ka = 1 - Math.exp(-dt / attackTau)
  const kr = 1 - Math.exp(-dt / releaseTau)
  for (let i = 0; i < n; i++) {
    const t = target[i]
    cur[i] += (t - cur[i]) * (t >= cur[i] ? ka : kr)
  }
}

export const PEAK_HOLD_S = 0.45
export const PEAK_FALL_PER_S = 0.5

/** Peaks jump up with the level, hold for `hold` seconds, then fall linearly, never below the level. */
export function updatePeaks(
  peaks: Float32Array,
  ages: Float32Array,
  levels: ArrayLike<number>,
  n: number,
  dt: number,
  hold = PEAK_HOLD_S,
  fall = PEAK_FALL_PER_S,
): void {
  for (let i = 0; i < n; i++) {
    const l = levels[i]
    if (l >= peaks[i]) {
      peaks[i] = l
      ages[i] = 0
    } else {
      ages[i] += dt
      if (ages[i] > hold) {
        const p = peaks[i] - fall * dt
        peaks[i] = p > l ? p : l
      }
    }
  }
}

// ---------- beat detection ----------

export interface BeatOptions {
  windowMs?: number
  /** Beat when energy exceeds mean * threshold. */
  threshold?: number
  minGapMs?: number
  /** Ignore energies below this (silence). */
  minEnergy?: number
  /** Samples needed in the window before beats can fire. */
  minSamples?: number
  capacity?: number
}

/** Low-band energy against a rolling mean over `windowMs`. Ring buffer, no allocation after construction. */
export class BeatDetector {
  private readonly t: Float64Array
  private readonly e: Float64Array
  private head = 0
  private size = 0
  private sum = 0
  private lastBeat = -Infinity
  readonly windowMs: number
  readonly threshold: number
  readonly minGapMs: number
  readonly minEnergy: number
  readonly minSamples: number

  constructor(o: BeatOptions = {}) {
    const cap = o.capacity ?? 256
    this.t = new Float64Array(cap)
    this.e = new Float64Array(cap)
    this.windowMs = o.windowMs ?? 1000
    this.threshold = o.threshold ?? 1.5
    this.minGapMs = o.minGapMs ?? 200
    this.minEnergy = o.minEnergy ?? 1e-4
    this.minSamples = o.minSamples ?? 8
  }

  get mean(): number {
    return this.size > 0 ? this.sum / this.size : 0
  }

  reset(): void {
    this.head = 0
    this.size = 0
    this.sum = 0
    this.lastBeat = -Infinity
  }

  /** Feed one energy sample; true when it is a beat. */
  push(energy: number, nowMs: number): boolean {
    const cap = this.t.length
    const cutoff = nowMs - this.windowMs
    while (this.size > 0) {
      const tail = (this.head - this.size + cap) % cap
      if (this.t[tail] >= cutoff) break
      this.sum -= this.e[tail]
      this.size--
    }
    if (this.size === 0) this.sum = 0
    const mean = this.size > 0 ? this.sum / this.size : 0
    const beat =
      this.size >= this.minSamples &&
      energy > this.minEnergy &&
      energy > mean * this.threshold &&
      nowMs - this.lastBeat >= this.minGapMs
    if (beat) this.lastBeat = nowMs
    if (this.size === cap) {
      const tail = (this.head - this.size + cap) % cap
      this.sum -= this.e[tail]
      this.size--
    }
    this.t[this.head] = nowMs
    this.e[this.head] = energy
    this.head = (this.head + 1) % cap
    this.size++
    this.sum += energy
    return beat
  }
}

// ---------- Analyzer ----------

export const BEAT_PULSE_MS = 180
const LOW_HZ = 150

function dbToUnit(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}


/** Shared per-frame analysis state. One instance serves every canvas; `update` is idempotent per timestamp. */
export class Analyzer {
  readonly bands = new Float32Array(BANDS)
  readonly raw = new Float32Array(BANDS)
  readonly peaks = new Float32Array(BANDS)
  private readonly ages = new Float32Array(BANDS)
  /** Terrain history ring: HIST_ROWS rows of BANDS, newest at histHead-1. */
  readonly hist = new Float32Array(HIST_ROWS * BANDS)
  histHead = 0
  histCount = 0
  /** Normalised time-domain wave (-1..1). Use wave[waveStart + i], i < waveLen. */
  wave = new Float32Array(0)
  waveStart = 0
  waveLen = 0
  /** Slowly tracked wave amplitude, for auto-gain. */
  waveAmp = 0.2
  /**
   * The same bands without the treble tilt, so a bar's height is the true dB level (what the dB gridlines of the
   * Visualizer panel say). Only computed while someone holds `retainFlat()`.
   */
  readonly flatBands = new Float32Array(BANDS)
  readonly flatPeaks = new Float32Array(BANDS)
  private readonly flatRaw = new Float32Array(BANDS)
  private readonly flatAges = new Float32Array(BANDS)
  private flatUsers = 0
  /** Smoothed average level 0..1. */
  energy = 0
  /** 0..1 VU values: RMS in dB mapped to 0..1, and a held sample peak. */
  vu = 0
  vuPeak = 0
  beat = false
  beatAt = -Infinity
  live = false
  now = -1

  private freq = new Float32Array(0)
  private readonly tilt = buildTilt(BANDS)
  private time = new Uint8Array(0)
  private map: BandMap | null = null
  private mapKey = ''
  private histAcc = 0
  private readonly detector = new BeatDetector()
  private readonly lowBands: number

  constructor() {
    this.lowBands = Math.max(1, Math.round((BANDS * Math.log(LOW_HZ / FMIN)) / Math.log(FMAX / FMIN)))
  }

  /** Ask for the flat (untilted) bands. Returns the release function. */
  retainFlat(): () => void {
    this.flatUsers++
    let held = true
    return () => {
      if (!held) return
      held = false
      this.flatUsers--
    }
  }

  /** 1 right after a beat, fading to 0 over BEAT_PULSE_MS. */
  pulse(now: number): number {
    const p = 1 - (now - this.beatAt) / BEAT_PULSE_MS
    return p <= 0 ? 0 : p > 1 ? 1 : p
  }

  /** Index into `hist` of the row `age` steps back (0 = newest), or -1. */
  histRow(age: number): number {
    if (age < 0 || age >= this.histCount) return -1
    return ((this.histHead - 1 - age + HIST_ROWS * 2) % HIST_ROWS) * BANDS
  }

  update(analyser: AnalyserNode | null, now: number): void {
    if (now === this.now) return
    const dt = this.now < 0 ? 1 / 30 : Math.min(0.25, Math.max(0.001, (now - this.now) / 1000))
    this.now = now
    this.beat = false

    if (!analyser) {
      this.live = false
      this.decay(dt)
      return
    }
    this.live = true

    const binCount = analyser.frequencyBinCount
    if (this.freq.length !== binCount) this.freq = new Float32Array(binCount)
    const fft = analyser.fftSize
    if (this.time.length !== fft) {
      this.time = new Uint8Array(fft)
      this.wave = new Float32Array(fft)
    }
    const sr = analyser.context.sampleRate
    const key = `${binCount}:${sr}`
    if (key !== this.mapKey || !this.map) {
      this.map = buildBandMap(BANDS, sr, binCount)
      this.mapKey = key
    }

    analyser.getFloatFrequencyData(this.freq)
    analyser.getByteTimeDomainData(this.time)

    readBandsDb(this.map, this.freq, this.raw, this.tilt)

    // Beat: linear power of the low bands (below 150 Hz the tilt is 0, so `raw` is the plain level).
    let low = 0
    for (let i = 0; i < this.lowBands; i++) low += Math.pow(10, ((this.raw[i] - 1) * (DB_CEIL - DB_FLOOR)) / 10)
    low /= this.lowBands
    if (this.detector.push(low, now)) {
      this.beat = true
      this.beatAt = now
    }

    smoothBands(this.bands, this.raw, BANDS, dt)
    updatePeaks(this.peaks, this.ages, this.bands, BANDS, dt)
    if (this.flatUsers > 0) {
      readBandsDb(this.map, this.freq, this.flatRaw)
      smoothBands(this.flatBands, this.flatRaw, BANDS, dt)
      updatePeaks(this.flatPeaks, this.flatAges, this.flatBands, BANDS, dt)
    }

    let sum = 0
    for (let i = 0; i < BANDS; i++) sum += this.bands[i]
    this.energy = sum / BANDS

    this.readWave(dt)
    this.pushHistory(dt)
  }

  private readWave(dt: number): void {
    const t = this.time
    const w = this.wave
    const n = t.length
    let sq = 0
    let pk = 0
    for (let i = 0; i < n; i++) {
      const v = (t[i] - 128) / 128
      w[i] = v
      sq += v * v
      const av = v < 0 ? -v : v
      if (av > pk) pk = av
    }
    const rms = Math.sqrt(sq / n)
    const toUnit = (x: number) => dbToUnit((20 * Math.log10(x + 1e-6) + 54) / 54)
    const target = toUnit(rms)
    this.vu += (target - this.vu) * (target > this.vu ? 0.6 : 0.12)
    const pu = toUnit(pk)
    this.vuPeak = pu >= this.vuPeak ? pu : Math.max(pu, this.vuPeak - 0.7 * dt)
    this.waveAmp += (pk - this.waveAmp) * (pk > this.waveAmp ? 0.3 : 0.02)

    // Rising zero crossing in the first half keeps the scope steady.
    const half = n >> 1
    let s = 0
    for (let i = 1; i < half; i++) {
      if (w[i - 1] < 0 && w[i] >= 0) {
        s = i
        break
      }
    }
    this.waveStart = s
    this.waveLen = half
  }

  private pushHistory(dt: number): void {
    this.histAcc += dt
    const step = 1 / HIST_HZ
    let pushes = 0
    while (this.histAcc >= step && pushes < 2) {
      this.histAcc -= step
      pushes++
      this.hist.set(this.bands, this.histHead * BANDS)
      this.histHead = (this.histHead + 1) % HIST_ROWS
      if (this.histCount < HIST_ROWS) this.histCount++
    }
    if (this.histAcc > step) this.histAcc = 0
  }

  private decay(dt: number): void {
    const target = this.raw
    target.fill(0)
    smoothBands(this.bands, target, BANDS, dt, ATTACK_TAU, 0.12)
    updatePeaks(this.peaks, this.ages, this.bands, BANDS, dt)
    if (this.flatUsers > 0) {
      this.flatRaw.fill(0)
      smoothBands(this.flatBands, this.flatRaw, BANDS, dt, ATTACK_TAU, 0.12)
      updatePeaks(this.flatPeaks, this.flatAges, this.flatBands, BANDS, dt)
    }
    this.energy *= 0.8
    this.vu *= 0.8
    this.vuPeak = Math.max(0, this.vuPeak - 0.7 * dt)
    this.waveLen = 0
    this.pushHistory(dt)
  }
}

/** Singleton the scheduler-driven painters share. */
export const analysis = new Analyzer()
