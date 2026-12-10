import { describe, expect, it } from 'vitest'
import { miniBarCount, miniBarRect } from './render-bars'
import { MAX_CANVAS_PX, dprFor } from './scheduler'
import { BANDS } from './analysis'
import { LITE_COST_MS, MINI_FPS, Painter } from './painter'

describe('mini Visualizer layout', () => {
  it('tiles the canvas edge to edge in whole pixels, with the gap between bars only', () => {
    for (const [w, px] of [[220, 1], [440, 2], [331, 1.5], [660, 3], [97, 1]] as const) {
      const gap = Math.max(1, Math.round(px))
      const n = miniBarCount(w, px, false)
      let prevEnd = -1
      for (let i = 0; i < n; i++) {
        const [x, bw] = miniBarRect(i, n, w, gap)
        expect(Number.isInteger(x) && Number.isInteger(bw)).toBe(true)
        expect(bw).toBeGreaterThanOrEqual(1)
        if (i === 0) expect(x).toBe(0)
        else expect(x).toBeGreaterThanOrEqual(prevEnd) // no overlap
        prevEnd = x + bw
      }
      expect(prevEnd).toBe(w) // fills the box to the right edge
    }
  })

  it('draws 4 CSS px bars, never more than the band count, and halves them when lite', () => {
    expect(miniBarCount(220, 1, false)).toBe(Math.floor(220 / 5))
    expect(miniBarCount(5000, 1, false)).toBe(BANDS)
    expect(miniBarCount(220, 1, true)).toBeLessThan(miniBarCount(220, 1, false))
    expect(miniBarCount(10, 1, false)).toBeGreaterThanOrEqual(6)
  })
})

describe('canvas DPR', () => {
  it('keeps the real DPR for small canvases, even 3x', () => {
    expect(dprFor(240, 72, 3)).toBe(3)
    expect(dprFor(240, 72, 1.25)).toBe(1.25)
  })
  it('lowers it only to stay under the pixel budget, never below 1', () => {
    const d = dprFor(2560, 1440, 2)
    expect(d).toBeLessThan(2)
    expect(2560 * 1440 * d * d).toBeLessThanOrEqual(MAX_CANVAS_PX * 1.001)
    expect(dprFor(20000, 20000, 2)).toBe(1)
  })
})

describe('mini cadence and cost cap', () => {
  it('runs at 30 fps and goes lite past the cost budget, with hysteresis', () => {
    expect(MINI_FPS).toBeGreaterThanOrEqual(30)
    const canvas = document.createElement('canvas')
    const ctx = { font: '', measureText: () => ({ width: 8 }) } as unknown as CanvasRenderingContext2D
    canvas.getContext = (() => ctx) as unknown as typeof canvas.getContext
    const p = new Painter({ canvas, mini: true, hint: false, what: { kind: 'viz', mode: () => 'spectrum' } })
    expect(p.fps()).toBe(MINI_FPS)
    for (let i = 0; i < 40; i++) p.cost(LITE_COST_MS * 2)
    expect((p as unknown as { lite: boolean }).lite).toBe(true)
    for (let i = 0; i < 12; i++) p.cost(LITE_COST_MS * 0.8) // between the thresholds: stays lite
    expect((p as unknown as { lite: boolean }).lite).toBe(true)
    for (let i = 0; i < 80; i++) p.cost(0.5)
    expect((p as unknown as { lite: boolean }).lite).toBe(false)
  })
})
