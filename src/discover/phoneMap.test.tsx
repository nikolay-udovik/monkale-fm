// Phone, Search view: the map is one thumb-tap away (user, 2026-12-19: "why no map on Android?"). A filled pill at the
// bottom centre: `◎ map` over the list, `☰ list` over the map.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, nowPlaying, results } from '../core/store'
import type { Station } from '../core/types'
import { DiscoverView } from './DiscoverView'
import { WORLD_VIEW, mobilePane, setDiscoverView, setView } from './map/state'
import { viewport } from '../ui/mobile'

const st = (i: number): Station => ({ uuid: `s${i}`, name: `Station ${i}`, url: `https://s${i}.example/`, tags: [], geo: { lat: 40 + i, lon: 10 + i } })

let root: HTMLElement
beforeEach(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  setDiscoverView('search')
  mobilePane.value = 'list'
  results.value = [st(1), st(2)]
  root = document.createElement('div')
  document.body.appendChild(root)
  act(() => void (viewport.value = { w: 390, h: 844, coarse: true }))
  act(() => render(<DiscoverView />, root))
})
afterEach(() => {
  act(() => render(null, root))
  root.remove()
  act(() => void (viewport.value = { w: 1280, h: 800, coarse: false }))
  mobilePane.value = 'list'
  results.value = []
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  setView(WORLD_VIEW)
})

describe('phone: the map pill', () => {
  const pill = () => root.querySelector('.dc-pill') as HTMLButtonElement | null
  it('◎ map over the list opens the map; ☰ list brings the list back, no second back bar', () => {
    expect(pill()?.textContent).toBe('◎ map')
    act(() => pill()!.click())
    expect(mobilePane.value).toBe('map')
    expect(root.querySelector('.dc-mapwrap .dc-map')).not.toBeNull()
    expect(root.querySelector('.dc-mbar__back')).toBeNull() // the pill is the way back
    expect(pill()?.textContent).toBe('☰ list')
    act(() => pill()!.click())
    expect(mobilePane.value).toBe('list')
    expect(root.querySelector('.dc-mapwrap')).toBeNull()
  })
  it('back from the map shows the whole world again, so the list is the results', () => {
    act(() => pill()!.click())
    setView({ zoom: 24, lat: 41, lon: 11 })
    act(() => pill()!.click())
    expect(root.querySelectorAll('.mr-row').length).toBeGreaterThan(0)
  })
})
