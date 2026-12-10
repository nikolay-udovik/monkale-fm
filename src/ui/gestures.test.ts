import { describe, expect, it } from 'vitest'
import { DOUBLE_TAP_MS, DOUBLE_TAP_PX, SWIPE_MIN, TAP_MS, TAP_SLOP, isDoubleTap, isTap, pinchStep, swipeDir } from './gestures'

describe('isTap', () => {
  it('short and still', () => {
    expect(isTap(2, 3, 120)).toBe(true)
    expect(isTap(0, 0, TAP_MS)).toBe(true)
  })
  it('not when the finger travelled or stayed too long', () => {
    expect(isTap(TAP_SLOP + 1, 0, 100)).toBe(false)
    expect(isTap(0, 0, TAP_MS + 1)).toBe(false)
  })
})

describe('swipeDir', () => {
  it('detects the four directions', () => {
    expect(swipeDir(-120, 10, 200)).toBe('left')
    expect(swipeDir(120, -10, 200)).toBe('right')
    expect(swipeDir(5, -150, 200)).toBe('up')
    expect(swipeDir(-5, 150, 200)).toBe('down')
  })
  it('needs the minimum travel', () => {
    expect(swipeDir(SWIPE_MIN - 1, 0, 100)).toBeNull()
    expect(swipeDir(SWIPE_MIN, 0, 100)).toBe('right')
  })
  it('needs a mostly straight move', () => {
    expect(swipeDir(100, 80, 200)).toBeNull()
    expect(swipeDir(100, 60, 200)).toBe('right')
  })
  it('a slow drag is not a swipe', () => {
    expect(swipeDir(200, 0, 2000)).toBeNull()
  })
})

describe('isDoubleTap', () => {
  const a = { x: 100, y: 100, t: 1000 }
  it('needs a previous tap', () => expect(isDoubleTap(null, a)).toBe(false))
  it('close in time and place', () => {
    expect(isDoubleTap(a, { x: 110, y: 104, t: 1000 + DOUBLE_TAP_MS })).toBe(true)
  })
  it('too late or too far', () => {
    expect(isDoubleTap(a, { x: 100, y: 100, t: 1000 + DOUBLE_TAP_MS + 1 })).toBe(false)
    expect(isDoubleTap(a, { x: 100 + DOUBLE_TAP_PX + 1, y: 100, t: 1100 })).toBe(false)
  })
})

describe('pinchStep', () => {
  it('spreading the fingers zooms in around their midpoint', () => {
    const d = pinchStep({ x: 90, y: 100 }, { x: 110, y: 100 }, { x: 80, y: 100 }, { x: 120, y: 100 })!
    expect(d.factor).toBeCloseTo(2)
    expect(d.mid).toEqual({ x: 100, y: 100 })
    expect(d.pan).toEqual({ x: 0, y: 0 })
  })
  it('pinching in gives a factor below 1', () => {
    const d = pinchStep({ x: 50, y: 0 }, { x: 150, y: 0 }, { x: 75, y: 0 }, { x: 125, y: 0 })!
    expect(d.factor).toBeCloseTo(0.5)
  })
  it('moving both fingers together pans by the midpoint travel', () => {
    const d = pinchStep({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 10, y: 20 }, { x: 110, y: 20 })!
    expect(d.factor).toBeCloseTo(1)
    expect(d.pan).toEqual({ x: 10, y: 20 })
  })
  it('is null when the fingers coincide', () => {
    expect(pinchStep({ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeNull()
  })
})
