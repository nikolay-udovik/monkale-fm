import { describe, expect, it } from 'vitest'
import type { Station } from '../../core/types'
import { DOUBLE_MS, backingSize, hitAt, isDoubleClick, syncCanvas, wheelFactor } from './pointer'
import type { Hit } from './render'

const st = (uuid: string): Station => ({ uuid, name: uuid, url: `https://${uuid}`, tags: [] })
const fakeCanvas = () => ({ width: 300, height: 150, style: { width: '', height: '' } }) as unknown as HTMLCanvasElement

describe('canvas backing size (the pointer bug: pixel ratio changed with no resize)', () => {
  it('is css size times the pixel ratio', () => {
    expect(backingSize(819, 578, 2)).toEqual({ w: 1638, h: 1156 })
    expect(backingSize(819, 578, 1.25)).toEqual({ w: 1024, h: 723 })
    expect(backingSize(819, 578, 0)).toEqual({ w: 819, h: 578 })
  })
  it('syncCanvas resizes the backing store when only the ratio changed, and reports it so the map is redrawn', () => {
    const cv = fakeCanvas()
    expect(syncCanvas(cv, 819, 578, 1)).toBe(true)
    expect([cv.width, cv.height, cv.style.width, cv.style.height]).toEqual([819, 578, '819px', '578px'])
    expect(syncCanvas(cv, 819, 578, 1)).toBe(false) // nothing to do: the canvas is not cleared again
    expect(syncCanvas(cv, 819, 578, 2)).toBe(true) // same css size, new ratio
    expect([cv.width, cv.height, cv.style.width]).toEqual([1638, 1156, '819px'])
  })
})

describe('hit testing', () => {
  const hits: Hit[] = [
    { x: 100, y: 100, st: st('a'), label: { x0: 110, y0: 92, x1: 190, y1: 108 } },
    { x: 300, y: 100, st: st('b') },
    { x: 304, y: 100, st: st('c') },
  ]
  it('picks the nearest marker within the radius', () => {
    expect(hitAt(hits, 301, 100)!.st.uuid).toBe('b')
    expect(hitAt(hits, 303, 100)!.st.uuid).toBe('c')
    expect(hitAt(hits, 100, 109)!.st.uuid).toBe('a')
    expect(hitAt(hits, 100, 150)).toBeNull()
  })
  it('a click on a Station name selects the Station, like its marker', () => {
    expect(hitAt(hits, 150, 100)!.st.uuid).toBe('a')
    expect(hitAt(hits, 150, 120)).toBeNull()
  })
  it('a finger has a bigger radius', () => {
    expect(hitAt(hits, 100, 120, 10)).toBeNull()
    expect(hitAt(hits, 100, 120, 24)!.st.uuid).toBe('a')
  })
})

describe('double click', () => {
  const at = (t: number, uuid: string | null, x = 10, y = 10) => ({ x, y, t, uuid })
  it('two clicks on the same Station in time', () => {
    expect(isDoubleClick(at(0, 'a'), at(DOUBLE_MS - 1, 'a'))).toBe(true)
    expect(isDoubleClick(at(0, 'a'), at(DOUBLE_MS + 1, 'a'))).toBe(false)
    expect(isDoubleClick(at(0, 'a'), at(100, 'b'))).toBe(false)
    expect(isDoubleClick(null, at(0, 'a'))).toBe(false)
  })
  it('on empty map the two clicks must also be close', () => {
    expect(isDoubleClick(at(0, null, 10, 10), at(100, null, 14, 12))).toBe(true)
    expect(isDoubleClick(at(0, null, 10, 10), at(100, null, 60, 12))).toBe(false)
  })
})

describe('wheel', () => {
  it('a notch zooms a little; a pinch (ctrl+wheel) counts more per pixel', () => {
    expect(wheelFactor(-100, 0, false)).toBeCloseTo(Math.exp(0.16), 6)
    expect(wheelFactor(-5, 0, true)).toBeGreaterThan(wheelFactor(-5, 0, false))
    expect(wheelFactor(100, 0, false)).toBeLessThan(1)
    expect(wheelFactor(-3, 1, false)).toBeCloseTo(Math.exp(3 * 16 * 0.0016), 6) // lines
  })
})
