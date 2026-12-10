import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAGIC_BORDERS, MAGIC_LAND, decodePaths, decodePlaces, encodePaths, encodePlaces, simplify } from './geobin'

describe('geobin', () => {
  it('round-trips paths, including negative deltas and large values', () => {
    const paths = [Int32Array.from([-18000, 8900, 17999, -8999, 0, 0]), Int32Array.from([5, 6, 7, 8])]
    const out = decodePaths(MAGIC_LAND, encodePaths(MAGIC_LAND, paths))
    expect(out.map((p) => [...p])).toEqual(paths.map((p) => [...p]))
  })
  it('rejects the wrong magic', () => {
    expect(() => decodePaths(MAGIC_BORDERS, encodePaths(MAGIC_LAND, []))).toThrow()
  })
  it('round-trips places, sorted by population', () => {
    const places = [
      { name: 'Small', lat: -12.34, lon: 56.78, pop: 10, country: 'Ruritania', capital: false },
      { name: 'Münster', lat: 51.96, lon: 7.63, pop: 300000, country: 'Germany', capital: true },
    ]
    const out = decodePlaces(encodePlaces(places))
    expect(out.map((p) => p.name)).toEqual(['Münster', 'Small'])
    expect(out[0]).toEqual(places[1])
    expect(out[1]).toEqual(places[0])
  })
  it('simplify keeps ends and drops collinear points', () => {
    const p = Int32Array.from([0, 0, 5, 0, 10, 0, 10, 10])
    expect([...simplify(p, 0.5)]).toEqual([0, 0, 10, 0, 10, 10])
  })
  it('shipped data decodes and stays small', () => {
    const read = (f: string) => readFileSync(resolve(process.cwd(), 'public/data', f))
    const land = read('land50.bin')
    const borders = read('borders50.bin')
    const places = read('places.bin')
    expect(land.length + borders.length + places.length).toBeLessThan(600 * 1024)
    expect(decodePaths(MAGIC_LAND, new Uint8Array(land)).length).toBeGreaterThan(1000)
    expect(decodePaths(MAGIC_BORDERS, new Uint8Array(borders)).length).toBeGreaterThan(300)
    expect(decodePlaces(new Uint8Array(places)).length).toBeGreaterThan(7000)
  })
})
