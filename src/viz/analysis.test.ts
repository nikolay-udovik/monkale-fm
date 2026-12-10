import { describe, expect, it } from 'vitest'
import {
  Analyzer,
  BANDS,
  BeatDetector,
  DB_CEIL,
  DB_FLOOR,
  bandEdgeHz,
  buildBandMap,
  buildTilt,
  dbToLevel,
  readBands,
  readBandsDb,
  resample,
  smoothBands,
  updatePeaks,
} from './analysis'

describe('band mapping', () => {
  const sr = 48000
  const bins = 1024
  const map = buildBandMap(BANDS, sr, bins)

  it('spans 20 Hz to 16 kHz with log spacing', () => {
    expect(bandEdgeHz(0, BANDS)).toBeCloseTo(20, 6)
    expect(bandEdgeHz(BANDS, BANDS)).toBeCloseTo(16000, 6)
    const r0 = bandEdgeHz(1, BANDS) / bandEdgeHz(0, BANDS)
    for (let i = 1; i < BANDS; i++) {
      expect(bandEdgeHz(i + 1, BANDS) / bandEdgeHz(i, BANDS)).toBeCloseTo(r0, 9)
    }
  })

  it('keeps every edge inside the bin range and non-decreasing', () => {
    for (let i = 0; i < BANDS; i++) {
      expect(map.a[i]).toBeGreaterThanOrEqual(0)
      expect(map.b[i]).toBeLessThanOrEqual(bins - 1)
      expect(map.b[i]).toBeGreaterThanOrEqual(map.a[i])
      if (i > 0) expect(map.a[i]).toBeGreaterThanOrEqual(map.a[i - 1])
    }
  })

  it('maps 20 Hz and 16 kHz to the right bins', () => {
    const binHz = sr / 2 / bins
    expect(map.a[0]).toBeCloseTo(20 / binHz, 4)
    expect(map.b[BANDS - 1]).toBeCloseTo(16000 / binHz, 3)
  })

  it('clamps to Nyquist at low sample rates', () => {
    const m = buildBandMap(BANDS, 22050, 512)
    expect(m.b[BANDS - 1]).toBeLessThanOrEqual(511)
  })

  it('reads a tone into the matching band only', () => {
    const data = new Uint8Array(bins)
    const bin = Math.round(1000 / (sr / 2 / bins))
    data[bin] = 255
    const out = new Float32Array(BANDS)
    readBands(map, data, out)
    let argmax = 0
    for (let i = 1; i < BANDS; i++) if (out[i] > out[argmax]) argmax = i
    const hz = bandEdgeHz(argmax, BANDS)
    const hzNext = bandEdgeHz(argmax + 1, BANDS)
    expect(1000).toBeGreaterThanOrEqual(hz * 0.95)
    expect(1000).toBeLessThanOrEqual(hzNext * 1.05)
    expect(out[0]).toBe(0)
    expect(out[BANDS - 1]).toBe(0)
    for (const v of out) expect(v).toBeLessThanOrEqual(1)
  })
})

describe('dB band reading', () => {
  const sr = 48000
  const bins = 2048 // fftSize 4096
  const binHz = sr / 2 / bins
  const map = buildBandMap(BANDS, sr, bins)
  const flat = (db: number) => new Float32Array(bins).fill(db)

  it('scales dB to 0..1 between the floor and the ceiling', () => {
    expect(dbToLevel(DB_FLOOR)).toBe(0)
    expect(dbToLevel(-Infinity)).toBe(0)
    expect(dbToLevel(DB_CEIL)).toBe(1)
    expect(dbToLevel(0)).toBe(1)
    expect(dbToLevel((DB_FLOOR + DB_CEIL) / 2)).toBeCloseTo(0.5, 6)
  })

  it('has no empty low band: a flat spectrum lights every band equally', () => {
    const out = new Float32Array(BANDS)
    readBandsDb(map, flat(-55), out)
    for (let i = 0; i < BANDS; i++) expect(out[i]).toBeCloseTo(dbToLevel(-55), 6)
  })

  it('has no duplicated low bands: a sloped low end gives strictly changing, in-order levels', () => {
    // 6 dB per bin, rising from bin 0: below ~80 Hz several bands sit inside one bin and must interpolate
    const db = new Float32Array(bins)
    for (let k = 0; k < bins; k++) db[k] = -85 + Math.min(k, 8) * 6
    const out = new Float32Array(BANDS)
    readBandsDb(map, db, out)
    let lastBand = 0
    while (map.b[lastBand] < 8) lastBand++
    for (let i = 1; i <= lastBand; i++) {
      if (map.a[i] < 1 || map.b[i] > 7.9) continue
      expect(out[i]).toBeGreaterThan(out[i - 1])
    }
    // the very lowest bands (20 Hz is about bin 1.7) are not empty either
    expect(out[0]).toBeGreaterThan(0)
  })

  it('puts a 1 kHz tone in the 1 kHz band and nowhere far from it', () => {
    const db = flat(-120)
    db[Math.round(1000 / binHz)] = -30
    const out = new Float32Array(BANDS)
    readBandsDb(map, db, out)
    let top = 0
    for (let i = 1; i < BANDS; i++) if (out[i] > out[top]) top = i
    expect(bandEdgeHz(top, BANDS)).toBeLessThanOrEqual(1000 * 1.06)
    expect(bandEdgeHz(top + 1, BANDS)).toBeGreaterThanOrEqual(1000 / 1.06)
    expect(out[top]).toBeCloseTo(dbToLevel(-30), 6)
    expect(out[0]).toBe(0)
    expect(out[BANDS - 1]).toBe(0)
  })

  it('copes with -Infinity bins (digital silence) without NaN', () => {
    const out = new Float32Array(BANDS)
    readBandsDb(map, flat(-Infinity), out)
    for (const v of out) expect(v).toBe(0)
  })

  it('tilts only above 1 kHz, by 3 dB per octave', () => {
    const t = buildTilt(BANDS)
    expect(t[0]).toBe(0)
    expect(t[BANDS >> 1]).toBeLessThan(1) // the 400 Hz region is untouched
    expect(t[BANDS - 1]).toBeGreaterThan(10)
    expect(t[BANDS - 1]).toBeLessThan(12.5)
    for (let i = 1; i < BANDS; i++) expect(t[i]).toBeGreaterThanOrEqual(t[i - 1])
  })
})

describe('resample', () => {
  it('shrinks by max', () => {
    const dst = new Float32Array(2)
    resample([0.1, 0.9, 0.2, 0.3], 4, dst, 2)
    expect(dst[0]).toBeCloseTo(0.9)
    expect(dst[1]).toBeCloseTo(0.3)
  })
  it('grows linearly and keeps endpoints', () => {
    const dst = new Float32Array(5)
    resample([0, 1], 2, dst, 5)
    expect(dst[0]).toBe(0)
    expect(dst[4]).toBe(1)
    expect(dst[2]).toBeCloseTo(0.5)
  })
  it('honours the source offset', () => {
    const dst = new Float32Array(2)
    resample([9, 9, 0.2, 0.4], 2, dst, 2, 2)
    expect(dst[0]).toBeCloseTo(0.2)
    expect(dst[1]).toBeCloseTo(0.4)
  })
})

describe('peak hold', () => {
  it('jumps up, holds, then decays slowly but not below the level', () => {
    const peaks = new Float32Array(1)
    const ages = new Float32Array(1)
    const lv = new Float32Array(1)
    lv[0] = 0.8
    updatePeaks(peaks, ages, lv, 1, 1 / 30)
    expect(peaks[0]).toBeCloseTo(0.8)
    lv[0] = 0.2
    // Within the hold time the peak stays.
    for (let i = 0; i < 5; i++) updatePeaks(peaks, ages, lv, 1, 1 / 30, 0.28, 0.5)
    expect(peaks[0]).toBeCloseTo(0.8)
    // After the hold it falls linearly.
    for (let i = 0; i < 15; i++) updatePeaks(peaks, ages, lv, 1, 1 / 30, 0.28, 0.5)
    expect(peaks[0]).toBeLessThan(0.8)
    expect(peaks[0]).toBeGreaterThan(0.2)
    // And bottoms out at the level.
    for (let i = 0; i < 300; i++) updatePeaks(peaks, ages, lv, 1, 1 / 30, 0.28, 0.5)
    expect(peaks[0]).toBeCloseTo(0.2)
  })
  it('a new higher level resets the hold', () => {
    const peaks = new Float32Array([0.5])
    const ages = new Float32Array([5])
    updatePeaks(peaks, ages, [0.9], 1, 0.03)
    expect(peaks[0]).toBeCloseTo(0.9)
    expect(ages[0]).toBe(0)
  })
})

describe('smoothing', () => {
  it('is frame-rate independent: two 1/60 s steps equal one 1/30 s step', () => {
    const a = new Float32Array([0])
    const b = new Float32Array([0])
    smoothBands(a, [1], 1, 1 / 30)
    smoothBands(b, [1], 1, 1 / 60)
    smoothBands(b, [1], 1, 1 / 60)
    expect(a[0]).toBeCloseTo(b[0], 6)
  })
  it('follows a rising level within about 100 ms and falls over several hundred ms', () => {
    const cur = new Float32Array([0])
    for (let i = 0; i < 3; i++) smoothBands(cur, [1], 1, 1 / 30)
    expect(cur[0]).toBeGreaterThan(0.9)
    cur[0] = 1
    for (let i = 0; i < 3; i++) smoothBands(cur, [0], 1, 1 / 30)
    expect(cur[0]).toBeGreaterThan(0.4)
    for (let i = 0; i < 30; i++) smoothBands(cur, [0], 1, 1 / 30)
    expect(cur[0]).toBeLessThan(0.01)
  })
  it('attacks faster than it releases', () => {
    const cur = new Float32Array([0])
    smoothBands(cur, [1], 1, 1 / 30)
    const up = cur[0]
    cur[0] = 1
    smoothBands(cur, [0], 1, 1 / 30)
    const down = 1 - cur[0]
    expect(up).toBeGreaterThan(down)
  })
})

describe('beat detector', () => {
  it('fires on a spike over a steady background', () => {
    const d = new BeatDetector({ minEnergy: 0.01 })
    let beats = 0
    let t = 0
    for (let i = 0; i < 40; i++, t += 33) if (d.push(0.1, t)) beats++
    expect(beats).toBe(0)
    expect(d.push(0.4, t)).toBe(true)
  })

  it('ignores a spike under the threshold, silence and early samples', () => {
    const d = new BeatDetector({ minEnergy: 0.05 })
    expect(d.push(5, 0)).toBe(false) // not enough history
    let t = 33
    for (let i = 0; i < 20; i++, t += 33) d.push(0.1, t)
    expect(d.push(0.12, t)).toBe(false) // under mean * 1.5
    const q = new BeatDetector({ minEnergy: 0.05 })
    for (let i = 0; i < 20; i++) q.push(0.001, i * 33)
    expect(q.push(0.01, 700)).toBe(false) // below the silence floor
  })

  it('enforces a minimum gap between beats', () => {
    const d = new BeatDetector({ minEnergy: 0.01, minGapMs: 200 })
    let t = 0
    for (let i = 0; i < 20; i++, t += 33) d.push(0.1, t)
    expect(d.push(0.5, t)).toBe(true)
    expect(d.push(0.5, t + 33)).toBe(false)
  })

  it('forgets samples older than the window', () => {
    const d = new BeatDetector({ minEnergy: 0.01, windowMs: 1000 })
    for (let i = 0; i < 30; i++) d.push(1, i * 33) // loud past
    let t = 5000
    for (let i = 0; i < 20; i++, t += 33) d.push(0.1, t)
    expect(d.mean).toBeCloseTo(0.1, 3)
    expect(d.push(0.4, t)).toBe(true)
  })

  it('survives more samples than its capacity', () => {
    const d = new BeatDetector({ capacity: 16, windowMs: 100000 })
    for (let i = 0; i < 100; i++) d.push(0.2, i)
    expect(d.mean).toBeCloseTo(0.2, 6)
  })
})

describe('Analyzer', () => {
  /** `level` is the dB of every bin. */
  function fakeAnalyser(level: number): AnalyserNode {
    return {
      frequencyBinCount: 1024,
      fftSize: 2048,
      minDecibels: -100,
      maxDecibels: -30,
      context: { sampleRate: 48000 },
      getFloatFrequencyData(a: Float32Array) {
        a.fill(level)
      },
      getByteTimeDomainData(a: Uint8Array) {
        for (let i = 0; i < a.length; i++) a[i] = 128 + Math.round(Math.sin(i / 10) * 60)
      },
    } as unknown as AnalyserNode
  }

  it('fills bands and wave, and is idempotent per timestamp', () => {
    const a = new Analyzer()
    const an = fakeAnalyser(-50)
    a.update(an, 1000)
    a.update(an, 1033)
    const before = a.bands[10]
    a.update(an, 1033)
    expect(a.bands[10]).toBe(before)
    expect(a.live).toBe(true)
    expect(before).toBeGreaterThan(0.1)
    expect(a.waveLen).toBe(1024)
    expect(a.vu).toBeGreaterThan(0)
  })

  it('decays to silence without an analyser', () => {
    const a = new Analyzer()
    const an = fakeAnalyser(-20)
    for (let i = 0; i < 10; i++) a.update(an, i * 33)
    expect(a.bands[20]).toBeGreaterThan(0.5)
    for (let i = 10; i < 80; i++) a.update(null, i * 33)
    expect(a.live).toBe(false)
    expect(a.bands[20]).toBeLessThan(0.01)
  })

  it('keeps a scrolling history', () => {
    const a = new Analyzer()
    const an = fakeAnalyser(-50)
    for (let i = 0; i < 60; i++) a.update(an, i * 33)
    expect(a.histCount).toBeGreaterThan(5)
    expect(a.histRow(0)).toBeGreaterThanOrEqual(0)
    expect(a.histRow(a.histCount)).toBe(-1)
  })
})
