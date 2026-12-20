// First-time hints over the Stations list (user, 2026-12-20): one at a time, each until its close ✕, on PC and phone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, lastQuery, nowPlaying, results, settings } from '../core/store'

vi.mock('../search', async (orig) => ({ ...(await orig<object>()), runSearch: vi.fn(async () => {}) }))
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { DiscoverView } from './DiscoverView'
import { WORLD_VIEW, discoverView, leaveSearching, mapView, setMapSize, setSearching, settledView } from './map/state'
import { closedNotes } from '../ui/Note'
import { viewport } from '../ui/mobile'

describe('Discover hints', () => {
  let root: HTMLElement
  const note = () => root.querySelector('.mr-note')
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    closedNotes.value = []
    results.value = []
    lastQuery.value = ''
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    settings.value = { ...settings.value, socialEnabled: false }
    viewport.value = { w: 1280, h: 800, coarse: false }
    discoverView.value = 'search'
    leaveSearching()
    setMapSize(800, 600)
    mapView.value = WORLD_VIEW
    settledView.value = WORLD_VIEW
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<DiscoverView />, root))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    settledView.value = WORLD_VIEW
    mapView.value = WORLD_VIEW
    closedNotes.value = []
  })

  for (const phone of [false, true]) {
    it(`${phone ? 'phone' : 'PC'}: zoomed in, the area note says what the area does and how to leave it; its ✕ closes it for good`, () => {
      if (phone) act(() => void (viewport.value = { w: 390, h: 844, coarse: true }))
      expect(note()).toBeNull() // world view: nothing to explain
      act(() => void (settledView.value = { zoom: 20, lat: 52, lon: 19 }))
      expect(note()!.getAttribute('data-note')).toBe('area')
      expect(note()!.textContent).toContain('The map is zoomed in')
      expect(note()!.textContent).toContain('a search keeps this area')
      // Phone: the map is behind its tab, so the note offers it.
      expect(!!note()!.querySelector('.dc-guidelink')).toBe(phone)
      expect(note()!.textContent).toContain(phone ? '× reset' : '[ × reset ] or Esc')
      act(() => (note()!.querySelector('.mr-sheet__close') as HTMLButtonElement).click())
      expect(note()).toBeNull()
      expect(closedNotes.value).toEqual(['area'])
    })
  }

  it('typing: how suggestions work, and that Enter runs the words as typed', () => {
    act(() => setSearching(true))
    expect(note()!.getAttribute('data-note')).toBe('search')
    expect(note()!.textContent).toContain('Enter alone searches the words as typed')
  })
})
