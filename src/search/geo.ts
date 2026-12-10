// Geo helpers for the query language, and the signal that tells the Discover map where to fly.
import { signal } from '@preact/signals'

export interface LatLon {
  lat: number
  lon: number
}

const R_KM = 6371

export function haversineKm(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLon = (b.lon - a.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

export interface MapTarget extends LatLon {
  /** Km the view should span as a radius, when known (`near:` with `r:`). */
  radiusKm?: number
  label?: string
  /** Increases on every request so the same target can be asked for again. */
  seq: number
}

let seq = 0

/** Set by `near:` searches and `:goto`; the Discover map watches it. */
export const mapTarget = signal<MapTarget | null>(null)

export function flyMapTo(lat: number, lon: number, radiusKm?: number, label?: string): void {
  mapTarget.value = { lat, lon, radiusKm, label, seq: ++seq }
}
