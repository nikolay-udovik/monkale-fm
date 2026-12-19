import { describe, expect, it } from 'vitest'
import { FMAX, FMIN, bandEdgeHz } from './analysis'
import { HZ_TICKS, dbLines, fitTicks, fracHz, hzFrac, hzLabel, hzTicks } from './axis'

describe('Hz axis', () => {
  it('puts 20 Hz at the left edge and 16 kHz at the right edge', () => {
    expect(hzFrac(20)).toBe(0)
    expect(hzFrac(16000)).toBe(1)
    expect(hzFrac(5)).toBe(0)
    expect(hzFrac(30000)).toBe(1)
  })
  it('is logarithmic: equal ratios are equal distances', () => {
    expect(hzFrac(200) - hzFrac(100)).toBeCloseTo(hzFrac(2000) - hzFrac(1000), 10)
    // 100 Hz is log(5)/log(800) of the way along
    expect(hzFrac(100)).toBeCloseTo(Math.log(5) / Math.log(800), 10)
  })
  it('agrees with the band edges the bars are drawn from', () => {
    for (const i of [0, 24, 48, 96]) expect(hzFrac(bandEdgeHz(i, 96))).toBeCloseTo(i / 96, 9)
    expect(fracHz(0)).toBe(FMIN)
    expect(fracHz(1)).toBeCloseTo(FMAX, 6)
    expect(fracHz(hzFrac(1000))).toBeCloseTo(1000, 6)
  })
  it('has the ten ticks the brief asks for, increasing, with k labels', () => {
    expect(HZ_TICKS).toEqual([20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 16000])
    expect(HZ_TICKS.map(hzLabel)).toEqual(['20', '50', '100', '200', '500', '1k', '2k', '5k', '10k', '16k'])
    const t = hzTicks(960)
    expect(t[0].x).toBe(0)
    expect(t[t.length - 1].x).toBe(960)
    for (let i = 1; i < t.length; i++) expect(t[i].x).toBeGreaterThan(t[i - 1].x)
  })
  it('half a screen: "16k", shifted inward to stay on the plot, never lands on "10k"', () => {
    for (const w of [300, 360, 420, 480, 560, 640]) {
      const kept = fitTicks(hzTicks(w), 8, 8 * 0.4, w)
      const at = (t: { x: number; label: string }) => Math.min(w - (t.label.length * 8) / 2, Math.max((t.label.length * 8) / 2, t.x))
      for (let i = 1; i < kept.length; i++) {
        const a = kept[i - 1]!
        const b = kept[i]!
        expect(at(b) - (b.label.length * 8) / 2, `${w}px: ${a.label} / ${b.label}`).toBeGreaterThanOrEqual(at(a) + (a.label.length * 8) / 2)
      }
    }
  })
  it('thins labels that would touch on a narrow plot, keeping the first', () => {
    const wide = fitTicks(hzTicks(900), 8)
    expect(wide.length).toBe(10)
    const narrow = fitTicks(hzTicks(200), 8)
    expect(narrow.length).toBeLessThan(10)
    expect(narrow[0].hz).toBe(20)
    for (let i = 1; i < narrow.length; i++) {
      const a = narrow[i - 1]
      const b = narrow[i]
      expect(b.x - (b.label.length * 8) / 2).toBeGreaterThanOrEqual(a.x + (a.label.length * 8) / 2)
    }
  })
})

describe('dB gridlines', () => {
  it('runs from the ceiling down in 10 dB steps on the bar scale', () => {
    const l = dbLines(10)
    expect(l.map((x) => x.db)).toEqual([-20, -30, -40, -50, -60, -70, -80])
    expect(l[0].level).toBe(1)
    expect(l[1].level).toBeCloseTo(60 / 70, 10) // -30 dB: 60 of 70 dB above the floor
    expect(l.every((x) => x.level > 0 && x.level <= 1)).toBe(true)
  })
})
