import { describe, expect, it } from 'vitest'
import { ElapsedClock, MARQUEE_PAUSE_STEPS, MARQUEE_SEP, marqueeOffset, marqueePeriod } from './pbarMotion'

describe('marquee steps', () => {
  it('rests 2 s (10 steps at 5 a second) at the start, then moves one cell per step', () => {
    expect(MARQUEE_PAUSE_STEPS * 200).toBe(2000)
    const p = marqueePeriod('abcdef')
    expect(p).toBe(6 + MARQUEE_SEP.length)
    const seq = Array.from({ length: MARQUEE_PAUSE_STEPS + 4 }, (_, t) => marqueeOffset(t, p))
    expect(seq).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3])
  })

  it('wraps seamlessly: after one period it is back at 0 and rests again', () => {
    const p = marqueePeriod('abcdef')
    expect(marqueeOffset(MARQUEE_PAUSE_STEPS + p - 1, p)).toBe(p - 1)
    expect(marqueeOffset(MARQUEE_PAUSE_STEPS + p, p)).toBe(0)
    expect(marqueeOffset(2 * (MARQUEE_PAUSE_STEPS + p) - 1, p)).toBe(p - 1)
    expect(marqueeOffset(5 * (MARQUEE_PAUSE_STEPS + p) + 3, p)).toBe(0)
  })

  it('counts code points, not UTF-16 units', () => {
    expect(marqueePeriod('😀😀')).toBe(2 + MARQUEE_SEP.length)
  })
})

describe('ElapsedClock', () => {
  it('counts from startedAt, freezes while paused and resumes without the pause', () => {
    const c = new ElapsedClock()
    c.sync(1000, 'playing', 1000)
    expect(c.read(84000)).toBe(83000)
    c.sync(1000, 'paused', 84000)
    expect(c.read(90000)).toBe(83000)
    c.sync(1000, 'paused', 95000)
    expect(c.read(99000)).toBe(83000)
    c.sync(1000, 'playing', 100000)
    expect(c.read(102000)).toBe(85000)
  })

  it('resets on a new startedAt and is null before any', () => {
    const c = new ElapsedClock()
    expect(c.read(5)).toBeNull()
    c.sync(10, 'playing', 10)
    c.sync(500, 'playing', 600)
    expect(c.read(700)).toBe(200)
  })
})
