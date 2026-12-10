import { describe, expect, it } from 'vitest'
import { inPolygon, rasterise } from '../../scripts/gen-landmask'

const square = (a: number, b: number): [number, number][] => [
  [a, a],
  [b, a],
  [b, b],
  [a, b],
  [a, a],
]

describe('gen-landmask rasteriser', () => {
  it('honours holes', () => {
    const poly = [square(0, 10), square(4, 6)]
    expect(inPolygon(2, 2, poly)).toBe(true)
    expect(inPolygon(5, 5, poly)).toBe(false)
    expect(inPolygon(11, 5, poly)).toBe(false)
  })
  it('rasterises multipolygons at 1 degree', () => {
    const bits = rasterise([[square(0, 10)], [square(-20, -10)]])
    const at = (lat: number, lon: number) => {
      const idx = Math.floor(90 - lat) * 360 + Math.floor(lon + 180)
      return (bits[idx >> 3] & (0x80 >> (idx & 7))) !== 0
    }
    expect(at(5.5, 5.5)).toBe(true)
    expect(at(-15, -15)).toBe(true)
    expect(at(30, 30)).toBe(false)
    expect(bits.length).toBe(8100)
  })
})
