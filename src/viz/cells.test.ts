import { describe, expect, it } from 'vitest'
import { barHeightPx, cellFromFont, dotDims, dotRect, layoutGrid, litSegments, snap } from './cells'
import { cssLut, gradientLut, mixRgb, packAbgr, parseColor, rgbCss, sampleStops } from './color'

describe('cell grid', () => {
  it('derives device-px cells from font metrics', () => {
    expect(cellFromFont(8.4, 14, 1.35, 1)).toEqual({ cw: 8, ch: 19 })
    expect(cellFromFont(8.4, 14, 1.35, 2)).toEqual({ cw: 17, ch: 38 })
    // A bad line height falls back to the default.
    expect(cellFromFont(8, 10, NaN, 1).ch).toBe(14)
  })

  it('fits whole cells and centres the remainder', () => {
    const g = layoutGrid(100, 50, 8, 16)
    expect(g.cols).toBe(12)
    expect(g.rows).toBe(3)
    expect(g.ox).toBe(2)
    expect(g.oy).toBe(1)
    expect(g.ox + g.cols * g.cw).toBeLessThanOrEqual(100)
    expect(g.oy + g.rows * g.ch).toBeLessThanOrEqual(50)
  })

  it('never returns an empty grid', () => {
    const g = layoutGrid(3, 3, 8, 16)
    expect(g.cols).toBe(1)
    expect(g.rows).toBe(1)
    expect(g.ox).toBe(0)
  })

  it('snaps to a step', () => {
    expect(snap(10, 4)).toBe(12)
    expect(snap(9, 4)).toBe(8)
  })

  it('has a 2 x 4 dot grid per cell', () => {
    const g = layoutGrid(80, 64, 8, 16)
    const d = dotDims(g)
    expect(d.dotCols).toBe(g.cols * 2)
    expect(d.dotRows).toBe(g.rows * 4)
    expect(d.dw).toBe(4)
    expect(d.dh).toBe(4)
    const [x, y, w, h] = dotRect(g, 3, 5, 1)
    expect([x, y, w, h]).toEqual([g.ox + 12, g.oy + 20, 3, 3])
  })

  it('sizes segmented bars in whole cells plus a partial top cell', () => {
    expect(barHeightPx(0, 10, 16)).toBe(0)
    expect(barHeightPx(1, 10, 16)).toBe(160)
    expect(barHeightPx(0.25, 4, 16)).toBe(16)
    expect(barHeightPx(0.375, 4, 16)).toBe(24)
    expect(barHeightPx(2, 4, 16)).toBe(64)
    expect(barHeightPx(-1, 4, 16)).toBe(0)
    expect(litSegments(0.5, 10)).toBe(5)
    expect(litSegments(0.51, 10)).toBe(6)
    expect(litSegments(0, 10)).toBe(0)
  })
})

describe('colour helpers', () => {
  it('parses hex forms and falls back', () => {
    expect(parseColor('#e6007a')).toEqual([230, 0, 122])
    expect(parseColor('#fff')).toEqual([255, 255, 255])
    expect(parseColor('nonsense')).toEqual([230, 0, 122])
  })
  it('mixes and samples gradients', () => {
    expect(mixRgb([0, 0, 0], [100, 200, 50], 0.5)).toEqual([50, 100, 25])
    expect(mixRgb([0, 0, 0], [10, 10, 10], 5)).toEqual([10, 10, 10])
    const stops: [number, number, number][] = [[0, 0, 0], [100, 0, 0], [100, 100, 0]]
    expect(sampleStops(stops, 0.5)).toEqual([100, 0, 0])
    expect(sampleStops(stops, 1)).toEqual([100, 100, 0])
  })
  it('formats css and packs ABGR', () => {
    expect(rgbCss([1.4, 2.6, 3])).toBe('rgb(1,3,3)')
    expect(rgbCss([0, 0, 0], 0.5)).toBe('rgba(0,0,0,0.5)')
    expect(packAbgr([1, 2, 3], 1)).toBe(0xff030201)
  })
  it('builds tables', () => {
    const lut = gradientLut([[0, 0, 0], [255, 255, 255]], 4, (t) => t)
    expect(lut.length).toBe(4)
    expect(lut[0] >>> 24).toBe(0)
    expect(lut[3] >>> 24).toBe(255)
    const css = cssLut([[0, 0, 0], [255, 0, 0]], 3)
    expect(css).toEqual(['rgb(0,0,0)', 'rgb(128,0,0)', 'rgb(255,0,0)'])
  })
})
