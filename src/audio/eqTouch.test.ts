import { describe, expect, it } from 'vitest'
import { gainAtY } from './eqCurve'

describe('gainAtY (touch sliders)', () => {
  const H = 260
  const ROWS = 13
  it('the top is +12 and the bottom -12', () => {
    expect(gainAtY(0, H, ROWS)).toBe(12)
    expect(gainAtY(H, H, ROWS)).toBe(-12)
  })
  it('the middle is 0 dB', () => {
    expect(gainAtY(H / 2, H, ROWS)).toBe(0)
  })
  it('is clamped outside the slider', () => {
    expect(gainAtY(-50, H, ROWS)).toBe(12)
    expect(gainAtY(H + 50, H, ROWS)).toBe(-12)
  })
  it('moves down monotonically and rounds to whole dB', () => {
    let prev = 13
    for (let y = 0; y <= H; y += 5) {
      const g = gainAtY(y, H, ROWS)
      expect(Number.isInteger(g)).toBe(true)
      expect(g).toBeLessThanOrEqual(prev)
      prev = g
    }
  })
  it('a degenerate slider gives 0', () => {
    expect(gainAtY(10, 0, ROWS)).toBe(0)
    expect(gainAtY(10, H, 1)).toBe(0)
  })
})
