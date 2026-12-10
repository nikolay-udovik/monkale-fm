import { describe, expect, it } from 'vitest'
import { nightLevel, nightLevelFromSin, subsolarPoint, sunAltitude, terminatorLat } from './sun'

describe('subsolarPoint', () => {
  it('J2000 noon: declination about -23.0, longitude about +0.8', () => {
    const p = subsolarPoint(new Date('2000-01-01T12:00:00Z'))
    expect(p.lat).toBeCloseTo(-23.0, 0)
    expect(Math.abs(p.lon - 0.8)).toBeLessThan(1)
  })
  it('June solstice noon UTC: near the Tropic of Cancer, near Greenwich', () => {
    const p = subsolarPoint(new Date('2024-06-21T12:00:00Z'))
    expect(Math.abs(p.lat - 23.44)).toBeLessThan(0.5)
    expect(Math.abs(p.lon - 0.5)).toBeLessThan(1)
  })
  it('March equinox 03:06 UTC: on the equator, near 135 E', () => {
    const p = subsolarPoint(new Date('2024-03-20T03:06:00Z'))
    expect(Math.abs(p.lat)).toBeLessThan(0.5)
    expect(Math.abs(p.lon - 135.4)).toBeLessThan(1)
  })
  it('moves west 15 degrees per hour', () => {
    const a = subsolarPoint(new Date('2024-09-01T10:00:00Z'))
    const b = subsolarPoint(new Date('2024-09-01T11:00:00Z'))
    let d = a.lon - b.lon
    if (d < 0) d += 360
    expect(d).toBeGreaterThan(14.9)
    expect(d).toBeLessThan(15.2)
  })
})

describe('altitude and terminator', () => {
  const sun = subsolarPoint(new Date('2024-06-21T12:00:00Z'))
  it('is 90 under the Sun and -90 opposite', () => {
    expect(sunAltitude(sun.lat, sun.lon, sun)).toBeCloseTo(90, 6)
    expect(sunAltitude(-sun.lat, sun.lon + 180, sun)).toBeCloseTo(-90, 6)
  })
  it('terminator latitude has altitude zero', () => {
    for (const lon of [-150, -60, 0, 45, 120]) {
      const lat = terminatorLat(lon, sun)!
      expect(Math.abs(sunAltitude(lat, lon, sun))).toBeLessThan(1e-6)
    }
  })
  it('terminator is within 1 degree of a hand-computed point', () => {
    // On the meridian 90 degrees from the Sun the terminator crosses the equator? No: tan(lat) = -cos(H)/tan(dec), H=90 -> lat 0.
    expect(Math.abs(terminatorLat(sun.lon + 90, sun)!)).toBeLessThan(1)
  })
  it('classifies night levels', () => {
    expect(nightLevelFromSin(0.3)).toBe(0)
    expect(nightLevelFromSin(-0.05)).toBe(1)
    expect(nightLevelFromSin(-0.15)).toBe(2)
    expect(nightLevelFromSin(-0.5)).toBe(3)
    expect(nightLevel(sun.lat, sun.lon, sun)).toBe(0)
    expect(nightLevel(-sun.lat, sun.lon + 180, sun)).toBe(3)
  })
})
