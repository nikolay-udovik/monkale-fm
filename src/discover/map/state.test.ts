// Zoom, pan and fly-to move the map at once: no easing (spec §18.7).
import { describe, expect, it } from 'vitest'
import { settings } from '../../core/store'
import { isZoomedIn } from './inview'
import { backToList, mapView, mobilePane, moveTo, panFraction, resetView, selectedUuid, setDiscoverView, setMapSize, settledView, setView, showOnMap, WORLD_VIEW, zoomBy } from './state'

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

describe('phone: a Station on the map and back', () => {
  it('showOnMap selects the Station, zooms to its region and shows the map; backToList brings the list back, the map stays put', () => {
    setMapSize(400, 600)
    resetView()
    showOnMap({ uuid: 'kyiv', geo: { lat: 50.45, lon: 30.52 } })
    expect(mobilePane.value).toBe('map')
    expect(selectedUuid.value).toBe('kyiv')
    expect(mapView.value.zoom).toBeGreaterThanOrEqual(6)
    backToList()
    expect(mobilePane.value).toBe('list')
    expect(mapView.value.zoom).toBeGreaterThanOrEqual(6) // zoomed in, the list is what the map shows; [ × ] zooms out
  })

  it('a Station without coordinates does not open the map', () => {
    mobilePane.value = 'list'
    showOnMap({ uuid: 'nowhere' })
    expect(mobilePane.value).toBe('list')
  })
})

describe('Search and Live keep their own map', () => {
  it('Live zooming into a Station does not move the Search map; each view comes back where it was left', () => {
    settings.value = { ...settings.value, socialEnabled: true }
    setMapSize(800, 600)
    setDiscoverView('search')
    resetView()
    setDiscoverView('live')
    moveTo({ zoom: 16, lat: 48.8, lon: 2.13 }) // Versailles, where a Listener plays
    setDiscoverView('search')
    expect(isZoomedIn(mapView.value)).toBe(false)
    expect(settledView.value).toEqual(mapView.value) // the list follows at once
    setView({ zoom: 4, lat: 50, lon: 10 })
    setDiscoverView('live')
    expect(mapView.value.lat).toBeCloseTo(48.8, 6)
    setDiscoverView('search')
    expect(mapView.value.zoom).toBeCloseTo(4, 6)
    settings.value = { ...settings.value, socialEnabled: false }
  })
})
