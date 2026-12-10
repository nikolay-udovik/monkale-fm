// Web-Mercator view maths for the Discover map. Pure, no DOM.
// World units: x in 0..1 west to east (wraps), y in 0..1 north to south, clamped at +-MAX_LAT.
import { haversineKm } from '../../search/geo'

export const MIN_ZOOM = 1
export const MAX_ZOOM = 256
export const MAX_LAT = 85.0511287798

export interface View {
  /** Multiplier over the world-fit scale, MIN_ZOOM..MAX_ZOOM. */
  zoom: number
  /** Centre of the view. */
  lat: number
  lon: number
}

export interface LatLon {
  lat: number
  lon: number
}

export interface Px {
  x: number
  y: number
}

const RAD = Math.PI / 180

export const clamp = (n: number, lo: number, hi: number): number => (n < lo ? lo : n > hi ? hi : n)

export function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180
}

export function lonToX(lon: number): number {
  return (lon + 180) / 360
}

export function xToLon(x: number): number {
  return x * 360 - 180
}

export function latToY(lat: number): number {
  const l = clamp(lat, -MAX_LAT, MAX_LAT) * RAD
  return 0.5 - Math.log(Math.tan(Math.PI / 4 + l / 2)) / (2 * Math.PI)
}

/** Inverse of latToY. Works outside 0..1 too (tends to +-90). */
export function yToLat(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
}

/** Pixels the whole world spans at zoom 1: the square that fits the canvas. */
export function baseScale(w: number, h: number): number {
  return Math.max(1, Math.min(w, h))
}

/** Pixels the world spans at this zoom. */
export function worldPx(zoom: number, w: number, h: number): number {
  return baseScale(w, h) * zoom
}

/** Screen position of a point, using the world copy nearest to the view centre. */
export function project(v: View, w: number, h: number, lat: number, lon: number): Px {
  const s = worldPx(v.zoom, w, h)
  let dx = lonToX(lon) - lonToX(v.lon)
  dx -= Math.round(dx)
  return { x: w / 2 + dx * s, y: h / 2 + (latToY(lat) - latToY(v.lat)) * s }
}

export function unproject(v: View, w: number, h: number, x: number, y: number): LatLon {
  const s = worldPx(v.zoom, w, h)
  return {
    lat: yToLat(latToY(v.lat) + (y - h / 2) / s),
    lon: wrapLon(v.lon + ((x - w / 2) / s) * 360),
  }
}

/** Keep zoom in range, wrap lon, and keep the view inside the world vertically (centred when it is taller). */
export function clampView(v: View, w: number, h: number): View {
  const zoom = clamp(v.zoom, MIN_ZOOM, MAX_ZOOM)
  const s = worldPx(zoom, w, h)
  const half = h / 2 / s
  const cy = latToY(v.lat)
  const y = half >= 0.5 ? 0.5 : clamp(cy, half, 1 - half)
  return { zoom, lat: yToLat(y), lon: wrapLon(v.lon) }
}

/** Zoom by `factor`, keeping the point under (px, py) where it is. */
export function zoomAt(v: View, w: number, h: number, px: number, py: number, factor: number): View {
  const zoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM)
  const s0 = worldPx(v.zoom, w, h)
  const s1 = worldPx(zoom, w, h)
  const ax = lonToX(v.lon) + (px - w / 2) / s0
  const ay = latToY(v.lat) + (py - h / 2) / s0
  const cx = ax - (px - w / 2) / s1
  const cy = ay - (py - h / 2) / s1
  return clampView({ zoom, lat: yToLat(cy), lon: xToLon(cx) }, w, h)
}

/** Pan by a screen offset in pixels (positive dx moves the content right, as a drag does). */
export function panBy(v: View, w: number, h: number, dx: number, dy: number): View {
  const s = worldPx(v.zoom, w, h)
  return clampView(
    { zoom: v.zoom, lat: yToLat(latToY(v.lat) - dy / s), lon: xToLon(lonToX(v.lon) - dx / s) },
    w,
    h,
  )
}

export interface Bounds {
  north: number
  south: number
  /** Unwrapped: east may exceed 180. */
  west: number
  east: number
}

export function viewBounds(v: View, w: number, h: number): Bounds {
  const tl = unproject(v, w, h, 0, 0)
  const br = unproject(v, w, h, w, h)
  const s = worldPx(v.zoom, w, h)
  const spanLon = Math.min(360, (w / s) * 360)
  return { north: tl.lat, south: br.lat, west: v.lon - spanLon / 2, east: v.lon + spanLon / 2 }
}

/** Is the point inside the view, shrunk by `margin` (0..0.5) of each side? */
export function inView(v: View, w: number, h: number, lat: number, lon: number, margin = 0): boolean {
  const p = project(v, w, h, lat, lon)
  return p.x >= w * margin && p.x <= w * (1 - margin) && p.y >= h * margin && p.y <= h * (1 - margin)
}

/** Km from the view centre to a corner. */
export function halfDiagonalKm(v: View, w: number, h: number): number {
  const c = unproject(v, w, h, 0, 0)
  return haversineKm({ lat: v.lat, lon: v.lon }, c)
}

/** Zoom at which a radius of `km` around lat fits as the view's half-diagonal. */
export function zoomForRadius(km: number, lat: number, w: number, h: number): number {
  // Pixels per km at the equator for zoom 1 is base/40075; mercator stretches by 1/cos(lat).
  const half = Math.hypot(w, h) / 2
  const pxPerKm = half / Math.max(0.1, km)
  const z = (pxPerKm * 40075 * Math.cos(clamp(lat, -MAX_LAT, MAX_LAT) * RAD)) / baseScale(w, h)
  return clamp(z, MIN_ZOOM, MAX_ZOOM)
}

