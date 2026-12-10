import { describe, expect, it } from 'vitest'
import { clampIndex, indexAt, isAtBottom, maxScrollTop, rowHeightAt, rowTop, rowsPerPage, scrollToReveal, scrollToRevealGap, totalHeight, windowRange, windowRangeGap } from './virtual'

describe('windowRange', () => {
  it('renders only the visible rows plus overscan', () => {
    const w = windowRange(0, 400, 20, 5000, 6)
    expect(w.start).toBe(0)
    expect(w.end).toBe(26)
    expect(w.total).toBe(100000)
    expect(w.offset).toBe(0)
  })
  it('scrolls', () => {
    const w = windowRange(2000, 400, 20, 5000, 6)
    expect(w.start).toBe(94)
    expect(w.end).toBe(126)
    expect(w.offset).toBe(94 * 20)
  })
  it('clamps at the end', () => {
    const w = windowRange(99_600, 400, 20, 5000, 6)
    expect(w.end).toBe(5000)
    expect(w.end - w.start).toBeLessThan(40)
  })
  it('handles empty and tiny lists', () => {
    expect(windowRange(0, 400, 20, 0)).toEqual({ start: 0, end: 0, offset: 0, total: 0 })
    const w = windowRange(0, 400, 20, 3)
    expect([w.start, w.end]).toEqual([0, 3])
  })
  it('5000 rows stay under 60 rendered', () => {
    for (const top of [0, 1234, 50_000, 99_999]) {
      const w = windowRange(top, 900, 20, 5000)
      expect(w.end - w.start).toBeLessThanOrEqual(60)
    }
  })
})

describe('scrollToReveal', () => {
  it('keeps scroll when visible', () => {
    expect(scrollToReveal(100, 200, 20, 8)).toBe(100)
  })
  it('scrolls up to a row above', () => {
    expect(scrollToReveal(100, 200, 20, 2)).toBe(40)
  })
  it('scrolls down to a row below', () => {
    expect(scrollToReveal(0, 200, 20, 12)).toBe(60)
  })
})

describe('helpers', () => {
  it('rowsPerPage', () => {
    expect(rowsPerPage(405, 20)).toBe(20)
    expect(rowsPerPage(5, 20)).toBe(1)
  })
  it('bottom detection', () => {
    expect(maxScrollTop(200, 20, 100)).toBe(1800)
    expect(isAtBottom(1800, 200, 20, 100)).toBe(true)
    expect(isAtBottom(1000, 200, 20, 100)).toBe(false)
    expect(isAtBottom(0, 200, 20, 5)).toBe(true)
  })
  it('clampIndex', () => {
    expect(clampIndex(-3, 10)).toBe(0)
    expect(clampIndex(30, 10)).toBe(9)
    expect(clampIndex(3, 0)).toBe(0)
  })
})

describe('one expanded row (gap)', () => {
  const rowH = 20
  const gap = { index: 3, extra: 40 }
  it('positions rows around the gap', () => {
    expect(rowTop(2, rowH, gap)).toBe(40)
    expect(rowTop(3, rowH, gap)).toBe(60)
    expect(rowTop(4, rowH, gap)).toBe(120)
    expect(rowHeightAt(3, rowH, gap)).toBe(60)
    expect(rowHeightAt(4, rowH, gap)).toBe(20)
    expect(totalHeight(rowH, 10, gap)).toBe(240)
    expect(totalHeight(rowH, 10)).toBe(200)
  })
  it('finds the row at a pixel, inside the expanded row too', () => {
    expect(indexAt(59, rowH, 10, gap)).toBe(2)
    expect(indexAt(60, rowH, 10, gap)).toBe(3)
    expect(indexAt(119, rowH, 10, gap)).toBe(3)
    expect(indexAt(120, rowH, 10, gap)).toBe(4)
    expect(indexAt(5000, rowH, 10, gap)).toBe(9)
    expect(indexAt(-5, rowH, 10, gap)).toBe(0)
  })
  it('windowRangeGap equals windowRange without a gap and covers the gap row with one', () => {
    expect(windowRangeGap(100, 200, rowH, 50)).toEqual(windowRange(100, 200, rowH, 50))
    const w = windowRangeGap(0, 100, rowH, 50, gap, 0)
    expect(w.start).toBe(0)
    expect(w.end).toBeGreaterThan(3)
    expect(w.total).toBe(50 * rowH + 40)
  })
  it('reveals the expanded row in full', () => {
    // row 3 spans 60..120; a 100px viewport at 0 must scroll to 20
    expect(scrollToRevealGap(0, 100, rowH, 3, gap)).toBe(20)
    expect(scrollToRevealGap(200, 100, rowH, 3, gap)).toBe(60)
    expect(scrollToRevealGap(40, 100, rowH, 3, gap)).toBe(40)
  })
})
