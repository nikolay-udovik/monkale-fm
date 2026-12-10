// Zoom, pan and fly-to move the map at once: no easing (spec §18.7).
import { describe, expect, it } from 'vitest'
import { mapView, moveTo, panFraction, resetView, setMapSize, setView, WORLD_VIEW, zoomBy } from './state'

describe('map view changes', () => {
  it('zoomBy changes the view synchronously, with no animation frames', () => {
    setMapSize(800, 600)
    setView({ zoom: 4, lat: 50, lon: 10 })
    zoomBy(2)
    expect(mapView.value.zoom).toBeCloseTo(8, 6)
  })

  it('pans by a fraction of the viewport at once', () => {
    setMapSize(800, 600)
    setView({ zoom: 4, lat: 50, lon: 10 })
    const lon0 = mapView.value.lon
    panFraction(0.2, 0)
    expect(mapView.value.lon).toBeGreaterThan(lon0)
  })

  it('moveTo and resetView jump straight to the target', () => {
    setMapSize(800, 600)
    moveTo({ zoom: 16, lat: 52.5, lon: 13.4 })
    expect(mapView.value.zoom).toBeCloseTo(16, 6)
    expect(mapView.value.lat).toBeCloseTo(52.5, 6)
    resetView()
    expect(mapView.value).toEqual(expect.objectContaining({ zoom: WORLD_VIEW.zoom }))
  })
})
