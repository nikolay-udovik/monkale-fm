// The map's own controls (spec §29): buttons instead of instruction text, and the symbol legend.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'

vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { results, settings } from '../../core/store'
import { viewport } from '../../ui/mobile'
import { MapCanvas } from './MapCanvas'
import { WORLD_VIEW, discoverRegion, mapView, setRegion, settledView } from './state'

let root: HTMLElement
beforeEach(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  viewport.value = { w: 1280, h: 800, coarse: false }
  mapView.value = WORLD_VIEW
  settledView.value = WORLD_VIEW
  results.value = []
  setRegion('list')
  root = document.createElement('div')
  document.body.appendChild(root)
  act(() => render(<MapCanvas />, root))
})
afterEach(() => {
  act(() => render(null, root))
  root.remove()
  mapView.value = WORLD_VIEW
  settledView.value = WORLD_VIEW
  viewport.value = { w: 1280, h: 800, coarse: false }
})

const btns = () => [...root.querySelectorAll('.dc-map__b')] as HTMLButtonElement[]
const clean = (t: string | null) => (t ?? '').replace(/\s+/g, ' ').trim()

describe('map buttons and legend', () => {
  it('shows [+] zoom, [-] out, [0] reset and [s] list as buttons that name their keys, whether or not the map has the keys', () => {
    const want = ['[+] zoom', '[-] out', '[0] reset', '[s] list']
    expect(btns().map((b) => clean(b.textContent))).toEqual(want)
    expect(btns().map((b) => b.getAttribute('aria-label'))).toEqual(['Zoom in', 'Zoom out', 'Show the whole world', 'Focus the list of Stations (those in view while zoomed in)'])
    expect(btns().map((b) => b.querySelector('[data-winkey]')!.getAttribute('data-winkey'))).toEqual(['+', '-', '0', 's'])
    act(() => setRegion('map'))
    expect(btns().map((b) => clean(b.textContent))).toEqual(want)
    // same bracket style as the window titles: muted brackets, accent letter
    expect(btns()[0]!.querySelector('.mr-wk__b')!.textContent).toBe('[')
    expect(btns()[0]!.querySelector('.mr-wk__k')!.textContent).toBe('+')
  })

  it('the buttons zoom in, zoom out and reset the view', () => {
    const [plus, minus, reset] = btns()
    const z0 = mapView.value.zoom
    act(() => plus!.click())
    expect(mapView.value.zoom).toBeGreaterThan(z0)
    act(() => plus!.click())
    const z2 = mapView.value.zoom
    act(() => minus!.click())
    expect(mapView.value.zoom).toBeLessThan(z2)
    act(() => reset!.click())
    expect(mapView.value.zoom).toBe(WORLD_VIEW.zoom) // (the tiny test canvas clamps the latitude)
  })

  it('[s] list is always there, and gives the list the keys', () => {
    const list = () => btns().find((b) => clean(b.textContent) === '[s] list')!
    expect(list()).toBeTruthy() // world view
    act(() => {
      mapView.value = { zoom: 8, lat: 52, lon: 13 }
      settledView.value = { zoom: 8, lat: 52, lon: 13 }
      setRegion('map')
    })
    expect(list()).toBeTruthy() // zoomed
    expect(discoverRegion.value).toBe('map')
    act(() => list().click())
    expect(discoverRegion.value).toBe('list')
  })

  it('the instruction text is gone', () => {
    const t = clean(root.textContent)
    for (const gone of ['wheel zoom', 'drag pan', 'click select', 'double-click play', 'pinch or double-tap', 'zoom out zoom in', 'to zoom']) expect(t, gone).not.toContain(gone)
  })

  it('the symbol legend is restored, with the Listeners symbol whether or not Social mode is on', () => {
    const want = '● Stations ♥ Favorites ▶ playing ◆ Listeners [n] cluster'
    settings.value = { ...settings.value, socialEnabled: false }
    expect(clean(root.querySelector('.dc-map__bl')!.textContent)).toBe(want)
    act(() => void (settings.value = { ...settings.value, socialEnabled: true }))
    expect(clean(root.querySelector('.dc-map__bl')!.textContent)).toBe(want)
  })

  it('the keys are window-style brackets, not `?` badges (no data-key), and none on a phone', () => {
    expect(root.querySelectorAll('.dc-map__b[data-key]').length).toBe(0)
    act(() => void (viewport.value = { w: 390, h: 800, coarse: true }))
    expect(root.querySelectorAll('.dc-map__b').length).toBe(0) // the touch map has no key hints
    expect(root.querySelector('.dc-map__zoom')).toBeNull() // and on a phone no zoom buttons: pinch and double tap zoom
    act(() => void (viewport.value = { w: 760, h: 840, coarse: true }))
    expect(root.querySelector('.dc-map__zoom')).not.toBeNull() // a tablet keeps them
    act(() => void (viewport.value = { w: 390, h: 800, coarse: true }))
    expect(clean(root.querySelector('.dc-map__bl')!.textContent)).toContain('◆ Listeners')
  })
})
