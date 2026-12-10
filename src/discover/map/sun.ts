// Day/night maths: subsolar point from a UTC instant, solar altitude, terminator.
// Low-precision solar position (Meeus / NOAA), good to about 0.1 degree.
import type { LatLon } from './proj'

const RAD = Math.PI / 180

/** The point on Earth where the Sun is overhead at `date`. */
export function subsolarPoint(date: Date): LatLon {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0 // days since J2000.0
  const L = (280.46 + 0.9856474 * n) % 360
  const g = (357.528 + 0.9856003 * n) * RAD
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD
  const eps = (23.439 - 0.0000004 * n) * RAD
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda))
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda))
  const gmst = ((18.697374558 + 24.06570982441908 * n) % 24 + 24) % 24
  let lon = ((ra / RAD - gmst * 15) % 360 + 540) % 360 - 180
  if (lon <= -180) lon += 360
  return { lat: dec / RAD, lon }
}

/** Sun altitude above the horizon in degrees at a place. */
export function sunAltitude(lat: number, lon: number, sun: LatLon): number {
  const s =
    Math.sin(lat * RAD) * Math.sin(sun.lat * RAD) +
    Math.cos(lat * RAD) * Math.cos(sun.lat * RAD) * Math.cos((lon - sun.lon) * RAD)
  return Math.asin(Math.max(-1, Math.min(1, s))) / RAD
}

/** Latitude of the day/night boundary at a longitude (null when the Sun is on the equator and the line is a meridian). */
export function terminatorLat(lon: number, sun: LatLon): number | null {
  const t = Math.tan(sun.lat * RAD)
  if (Math.abs(t) < 1e-9) return null
  return Math.atan(-Math.cos((lon - sun.lon) * RAD) / t) / RAD
}

/** sin(altitude) thresholds: 0 day, 1 twilight (0 to -6 deg), 2 deep twilight (-6 to -12), 3 night. */
export const NIGHT_SIN = [0, Math.sin(-6 * RAD), Math.sin(-12 * RAD)] as const

export type NightLevel = 0 | 1 | 2 | 3

export function nightLevelFromSin(s: number): NightLevel {
  return s >= NIGHT_SIN[0] ? 0 : s >= NIGHT_SIN[1] ? 1 : s >= NIGHT_SIN[2] ? 2 : 3
}

export function nightLevel(lat: number, lon: number, sun: LatLon): NightLevel {
  return nightLevelFromSin(Math.sin(sunAltitude(lat, lon, sun) * RAD))
}
