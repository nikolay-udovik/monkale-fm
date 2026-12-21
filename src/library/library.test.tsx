import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, activeTab, cursors, favorites, history, listeners, nowPlaying, results, settings } from '../core/store'
import type { Station } from '../core/types'

import { LIBRARY_FILTERS, libraryFilters, defaultFilter, defaultPage, filterStations, libraryFilter, libraryFindOpen, libraryList, libraryQuery, matchStations, stepFilter } from './state'
import { libraryTab } from '.'
import { LibraryView } from './LibraryView'
import { dispatchKey } from '../ui/keymap'
import { songLog } from './songlog'


const st = (uuid: string, extra: Partial<Station> = {}): Station => ({ uuid, name: `Station ${uuid}`, url: `https://${uuid}.example/s`, tags: ['jazz'], countrycode: 'DE', ...extra })
const key = (k: string, extra: object = {}) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1, ...extra })

describe('filter helpers', () => {
  it('offers Favorites, Recent and Songs: no Live; Songs only while the Song log is on', () => {
    expect(LIBRARY_FILTERS.map((f) => `${f.glyph} ${f.label}`)).toEqual(['★ Favorites', '⟲ Recent', '♪ Songs'])
    expect(libraryFilters(false).map((f) => f.id)).toEqual(['favorites', 'recent'])
    expect(libraryFilters(true).map((f) => f.id)).toEqual(['favorites', 'recent', 'tracks'])
  })
  it('steps and wraps', () => {
    expect(stepFilter('favorites', 1, true)).toBe('recent')
    expect(stepFilter('recent', 1, true)).toBe('tracks')
    expect(stepFilter('tracks', 1, true)).toBe('favorites')
    expect(stepFilter('favorites', -1, true)).toBe('tracks')
    expect(stepFilter('recent', 1, false)).toBe('favorites')
    expect(stepFilter('favorites', -1, false)).toBe('recent')
  })
  it('opens on Library only when there is something in it', () => {
    expect(defaultPage(0, 0)).toBe('discover')
    expect(defaultPage(1, 0)).toBe('library')
    expect(defaultPage(0, 3)).toBe('library')
    expect(defaultFilter(2, 5)).toBe('favorites')
    expect(defaultFilter(0, 5)).toBe('recent')
    expect(defaultFilter(0, 0)).toBe('favorites')
  })
})

describe('filterStations', () => {
  const favs = [{ station: st('f1'), addedAt: 1 }, { station: st('f2'), addedAt: 2 }]
  const hist = [{ station: st('h2'), playedAt: 20 }, { station: st('h1'), playedAt: 10 }]
  it('Favorites keeps the saved order', () => {
    expect(filterStations('favorites', favs, hist).map((s) => s.uuid)).toEqual(['f1', 'f2'])
  })
  it('Recent keeps History order, newest first', () => {
    expect(filterStations('recent', favs, hist).map((s) => s.uuid)).toEqual(['h2', 'h1'])
  })
})

describe('Library page', () => {
  let root: HTMLElement
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    cursors.value = {}
    activeTab.value = 'library'
    libraryFilter.value = 'favorites'
    favorites.value = [{ station: st('f1'), addedAt: 1 }, { station: st('f2'), addedAt: 2 }]
    history.value = [{ station: st('h1'), playedAt: Date.now() - 5 * 60_000 }]
    listeners.value = []
    results.value = []
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    settings.value = { ...settings.value, socialEnabled: false, trackLog: true }
    songLog.value = []
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<LibraryView />, root))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
  })

  const chips = () => [...root.querySelectorAll('.mr-subtab')]
  const bar = () => root.querySelector('.mr-subtabs')!
  it('has the shared sub-tab bar with counts, Favorites on, and no Live tab', () => {
    expect(chips().map((c) => c.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['[ ★ Favorites 2 ]', '[ ⟲ Recent 1 ]', '[ ♪ Songs 0 ]'])
    expect(root.textContent).not.toContain('Live')
    expect(chips()[0]!.getAttribute('aria-selected')).toBe('true')
    expect(chips()[0]!.classList.contains('is-on')).toBe(true)
    expect(root.querySelectorAll('.mr-row').length).toBe(2)
  })
  it('the bar is the first thing on the page, with the [ and ] keys declared on its arrows', () => {
    expect(root.querySelector('.lib')!.firstElementChild).toBe(bar())
    expect([...bar().querySelectorAll('[data-key]')].map((k) => k.getAttribute('data-key'))).toEqual(['[', ']'])
    expect(bar().querySelector('.mr-kbd')).toBeNull()
  })
  it('clicking a tab switches the list; Recent shows relative time', () => {
    act(() => (chips()[1] as HTMLButtonElement).click())
    expect(libraryFilter.value).toBe('recent')
    expect([...root.querySelectorAll('.mr-row .c-name')].map((n) => n.textContent)).toEqual(['Station h1'])
    expect(root.querySelector('.c-extra')?.textContent).toBe('5m ago')
  })
  it('] and [ step the tabs and reset the cursor; h/l no longer switch', () => {
    act(() => void dispatchKey(key(']')))
    expect(libraryFilter.value).toBe('recent')
    act(() => void dispatchKey(key(']')))
    expect(libraryFilter.value).toBe('tracks')
    act(() => void dispatchKey(key(']')))
    expect(libraryFilter.value).toBe('favorites')
    act(() => void dispatchKey(key('[')))
    expect(libraryFilter.value).toBe('tracks')
    act(() => void dispatchKey(key('[')))
    expect(libraryFilter.value).toBe('recent')
    act(() => void dispatchKey(key('l')))
    expect(libraryFilter.value).toBe('recent')
    act(() => void dispatchKey(key('h')))
    expect(libraryFilter.value).toBe('recent')
  })
  it('libraryList follows the filter', () => {
    expect(libraryList.value.map((s) => s.uuid)).toEqual(['f1', 'f2'])
    libraryFilter.value = 'recent'
    expect(libraryList.value.map((s) => s.uuid)).toEqual(['h1'])
  })

  it('an empty Favorites list says how to add one', () => {
    favorites.value = []
    act(() => render(<LibraryView />, root))
    expect(root.textContent).toContain('No Favorites yet')
  })
})

describe('filtering the Library (/ on desktop)', () => {
  it('matchStations: every word in the name, tags, country or language, case and accents aside', () => {
    const a = { uuid: 'a', name: 'Café Jazz', url: 'https://a', tags: ['lounge'], country: 'France', countrycode: 'FR', language: 'french' } as Station
    const b = { uuid: 'b', name: 'Rock Antenne', url: 'https://b', tags: ['rock'], country: 'Germany', countrycode: 'DE' } as Station
    expect(matchStations([a, b], 'cafe').map((s) => s.uuid)).toEqual(['a'])
    expect(matchStations([a, b], 'lounge fr').map((s) => s.uuid)).toEqual(['a'])
    expect(matchStations([a, b], 'germany rock').map((s) => s.uuid)).toEqual(['b'])
    expect(matchStations([a, b], '  ').map((s) => s.uuid)).toEqual(['a', 'b'])
    expect(matchStations([a, b], 'nothing')).toEqual([])
  })

  it('/ in the Library opens its filter (it does not jump to Discover), and the list narrows', () => {
    activeTab.value = 'library'
    libraryQuery.value = ''
    libraryFindOpen.value = false
    favorites.value = [
      { station: { uuid: 'x1', name: 'Jazz One', url: 'https://x1', tags: [] } as Station, addedAt: 1 },
      { station: { uuid: 'x2', name: 'Metal Two', url: 'https://x2', tags: [] } as Station, addedAt: 2 },
    ]
    libraryFilter.value = 'favorites'
    expect(libraryTab.onKey!({ key: '/', ctrl: false, shift: false, alt: false, meta: false, count: 1 })).toBe(true)
    expect(activeTab.value).toBe('library')
    expect(libraryFindOpen.value).toBe(true)
    libraryQuery.value = 'metal'
    expect(libraryList.value.map((s) => s.uuid)).toEqual(['x2'])
    libraryQuery.value = ''
    libraryFindOpen.value = false
  })

  it('/ filters the Library in the phone layout too (a narrow desktop window has a keyboard)', async () => {
    const { viewport } = await import('../ui/mobile')
    viewport.value = { w: 340, h: 800, coarse: false }
    activeTab.value = 'library'
    libraryFindOpen.value = false
    expect(libraryTab.onKey!({ key: '/', ctrl: false, shift: false, alt: false, meta: false, count: 1 })).toBe(true)
    expect(activeTab.value).toBe('library')
    expect(libraryFindOpen.value).toBe(true)
    libraryFindOpen.value = false
    viewport.value = { w: 1280, h: 800, coarse: false }
  })
})
