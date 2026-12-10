import { describe, expect, it } from 'vitest'
import { CLIP_DB, PEAK_FALL_PER_S, PEAK_HOLD_S, StereoMeter, ampToDb, ballistic, channelStat, clipping, dbToUnit, newChannel, stepChannel, unitToDb, vuTicks } from './stereo'

const sine = (n: number, amp: number, cycles = 8): Float32Array => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * cycles * i) / n))

describe('stereo VU maths', () => {
  it('RMS of a sine is amp / sqrt 2 and the peak is amp', () => {
    const o = { rms: 0, peak: 0 }
    channelStat(sine(1024, 0.5), 1024, o)
    expect(o.rms).toBeCloseTo(0.5 / Math.SQRT2, 3)
    expect(o.peak).toBeCloseTo(0.5, 3)
  })
  it('a full-scale square wave is 0 dBFS RMS', () => {
    const sq = Float32Array.from({ length: 512 }, (_, i) => (i % 2 ? 1 : -1))
    const o = { rms: 0, peak: 0 }
    channelStat(sq, 512, o)
    expect(ampToDb(o.rms)).toBeCloseTo(0, 6)
  })
  it('silence is finite and empty', () => {
    const o = { rms: 1, peak: 1 }
    channelStat(new Float32Array(256), 256, o)
    expect(o).toEqual({ rms: 0, peak: 0 })
    expect(ampToDb(0)).toBe(-120)
    expect(dbToUnit(-120)).toBe(0)
  })
  it('maps -60..0 dBFS onto 0..1 and back', () => {
    expect(dbToUnit(-60)).toBe(0)
    expect(dbToUnit(0)).toBe(1)
    expect(dbToUnit(6)).toBe(1)
    expect(dbToUnit(-30)).toBeCloseTo(0.5, 10)
    expect(unitToDb(dbToUnit(-18))).toBeCloseTo(-18, 10)
    expect(vuTicks().map((t) => t.db)).toEqual([-60, -40, -30, -20, -10, -6, -3, 0])
  })
  it('rises faster than it falls', () => {
    const up = ballistic(0, 1, 0.05)
    const down = 1 - ballistic(1, 0, 0.05)
    expect(up).toBeGreaterThan(down * 3)
    expect(ballistic(0.4, 0.4, 0.1)).toBeCloseTo(0.4, 10)
  })
  it('holds the peak, then lets it fall, never below the level', () => {
    const c = newChannel()
    stepChannel(c, 0.1, 1, 0.03) // loud transient
    const top = c.peak
    expect(top).toBe(1)
    for (let t = 0; t < PEAK_HOLD_S - 0.1; t += 0.05) stepChannel(c, 0.01, 0.01, 0.05)
    expect(c.peak).toBe(top) // still held
    for (let t = 0; t < 1; t += 0.05) stepChannel(c, 0.01, 0.01, 0.05)
    expect(c.peak).toBeLessThan(top)
    expect(c.peak).toBeGreaterThanOrEqual(dbToUnit(ampToDb(0.01)))
    expect(top - c.peak).toBeLessThanOrEqual(PEAK_FALL_PER_S * 1.1)
  })
  it('flags a clip for a couple of seconds', () => {
    const c = newChannel()
    stepChannel(c, 0.5, 10 ** (CLIP_DB / 20) + 0.01, 0.03)
    expect(clipping(c)).toBe(true)
    for (let i = 0; i < 100; i++) stepChannel(c, 0.1, 0.1, 0.05)
    expect(clipping(c)).toBe(false)
  })
  it('keeps the channels apart: a left-only signal leaves the right meter empty', () => {
    const m = new StereoMeter()
    const fake = (buf: Float32Array) => ({ fftSize: buf.length, getFloatTimeDomainData: (a: Float32Array) => a.set(buf) })
    const left = fake(sine(1024, 0.5))
    const right = fake(new Float32Array(1024))
    for (let i = 1; i <= 30; i++) m.update(left, right, i * 33)
    expect(m.l.rmsDb).toBeCloseTo(20 * Math.log10(0.5 / Math.SQRT2), 1)
    expect(m.l.rms).toBeGreaterThan(0.6)
    expect(m.r.rms).toBeLessThan(0.01)
    expect(m.r.rmsDb).toBe(-120)
    // no analysers: both fall back to silence
    for (let i = 31; i <= 90; i++) m.update(null, null, i * 33)
    expect(m.l.rms).toBeLessThan(0.05)
  })
  it('update is idempotent per timestamp', () => {
    const m = new StereoMeter()
    let reads = 0
    const a = { fftSize: 256, getFloatTimeDomainData: (b: Float32Array) => (reads++, b.fill(0.2)) }
    m.update(a, a, 100)
    m.update(a, a, 100)
    expect(reads).toBe(2)
  })
})
