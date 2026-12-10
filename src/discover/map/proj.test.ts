import { describe, expect, it } from 'vitest'
import {
  MAX_ZOOM,
  clampView,
  halfDiagonalKm,
  latToY,
  panBy,
  project,
  unproject,
  viewBounds,
  worldPx,
  yToLat,
  zoomAt,
  zoomForRadius,
  type View,
} from './proj'

const W = 840
const H = 700

describe('mercator', () => {
  it('latToY and yToLat invert each other', () => {
    for (const lat of [-80, -42.5, 0, 12.34, 42.98, 84]) expect(yToLat(latToY(lat))).toBeCloseTo(lat, 9)
    expect(latToY(0)).toBeCloseTo(0.5, 12)
  })

  it('project and unproject round-trip at every zoom', () => {
    for (const zoom of [1, 3.7, 16, 100, MAX_ZOOM]) {
      const v: View = { zoom, lat: 42.98, lon: 47.5 }
      for (const [dx, dy] of [[0, 0], [100, -50], [-300, 200]] as const) {
        const x = W / 2 + dx
        const y = H / 2 + dy
        const p = unproject(v, W, H, x, y)
        const q = project(v, W, H, p.lat, p.lon)
        expect(q.x).toBeCloseTo(x, 4)
        expect(q.y).toBeCloseTo(y, 4)
      }
    }
  })

  it('puts the centre at the middle of the canvas', () => {
    const p = project({ zoom: 8, lat: 10, lon: 20 }, W, H, 10, 20)
    expect(p.x).toBeCloseTo(W / 2, 9)
    expect(p.y).toBeCloseTo(H / 2, 9)
  })

  it('uses the nearest copy of the world across the antimeridian', () => {
    const v: View = { zoom: 4, lat: 0, lon: 179 }
    expect(project(v, W, H, 0, -179).x).toBeGreaterThan(W / 2)
    expect(project(v, W, H, 0, 178).x).toBeLessThan(W / 2)
  })
})

describe('zoom at the cursor', () => {
  it('keeps the point under the cursor fixed', () => {
    const v: View = { zoom: 5, lat: 30, lon: 60 }
    for (const [px, py, f] of [[100, 80, 2], [700, 600, 0.5], [W / 2, H / 2, 3], [10, 690, 1.25]] as const) {
      const before = unproject(v, W, H, px, py)
      const z = zoomAt(v, W, H, px, py, f)
      expect(z.zoom).toBeCloseTo(v.zoom * f, 9)
      const p = project(z, W, H, before.lat, before.lon)
      expect(p.x).toBeCloseTo(px, 4)
      expect(p.y).toBeCloseTo(py, 4)
    }
  })

  it('clamps zoom to 1..256', () => {
    expect(zoomAt({ zoom: 200, lat: 0, lon: 0 }, W, H, 400, 300, 10).zoom).toBe(MAX_ZOOM)
    expect(zoomAt({ zoom: 2, lat: 0, lon: 0 }, W, H, 400, 300, 0.01).zoom).toBe(1)
  })

  it('zoom out all the way recentres vertically', () => {
    const z = zoomAt({ zoom: 2, lat: 60, lon: 10 }, W, H, 400, 100, 0.5)
    expect(z.zoom).toBe(1)
    expect(z.lat).toBeCloseTo(0, 6)
  })
})

describe('pan, clamp, bounds', () => {
  it('drag right moves the view west', () => {
    const v: View = { zoom: 8, lat: 20, lon: 30 }
    expect(panBy(v, W, H, 100, 0).lon).toBeLessThan(30)
    expect(panBy(v, W, H, 0, 100).lat).toBeGreaterThan(20)
  })
  it('wraps longitude and keeps the view inside the poles', () => {
    expect(clampView({ zoom: 4, lat: 0, lon: 190 }, W, H).lon).toBeCloseTo(-170, 9)
    const c = clampView({ zoom: 4, lat: 89, lon: 0 }, W, H)
    const b = viewBounds(c, W, H)
    expect(b.north).toBeLessThanOrEqual(85.06)
  })
  it('viewBounds spans the expected degrees', () => {
    const v: View = { zoom: 16, lat: 0, lon: 0 }
    const b = viewBounds(v, W, H)
    expect(b.east - b.west).toBeCloseTo((W / worldPx(16, W, H)) * 360, 6)
  })
  it('halfDiagonalKm and zoomForRadius agree', () => {
    const z = zoomForRadius(100, 42.98, W, H)
    const km = halfDiagonalKm({ zoom: z, lat: 42.98, lon: 47.5 }, W, H)
    expect(km).toBeGreaterThan(80)
    expect(km).toBeLessThan(125)
  })
})
