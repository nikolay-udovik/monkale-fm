// The shared sub-tab bar, and `[` / `]` on every page that has one (spec §27).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'

vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), stationsByUuid: vi.fn(async () => []), vote: vi.fn(async () => true) }))
vi.mock('../social/nostr', () => ({ createNostrTransport: vi.fn() }))
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, activeTab, favorites, history, nowPlaying, settings } from '../core/store'
import type { Station } from '../core/types'
import { SubTabs, subTabText } from './SubTabs'
import { dispatchKey, resolveGlobal } from './keymap'
import { stepPageSubTab, stepSubTab } from './subtabs'
import { viewport } from './mobile'
import { DiscoverView } from '../discover/DiscoverView'
import { discoverView, setDiscoverView } from '../discover/map/state'
import { LibraryView } from '../library/LibraryView'
import { libraryFilter } from '../library'
import { StationView } from '../station/StationView'

const key = (k: string, extra: object = {}) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1, ...extra })
const ST: Station = { uuid: 'u1', name: 'Jazz FM', url: 'https://x.example/s', tags: [], countrycode: 'DE' }

let root: HTMLElement
beforeEach(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  viewport.value = { w: 1280, h: 800, coarse: false }
  root = document.createElement('div')
  document.body.appendChild(root)
})
afterEach(() => {
  act(() => render(null, root))
  root.remove()
  activeTab.value = 'library'
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  settings.value = { ...DEFAULT_SETTINGS }
  setDiscoverView('search')
  libraryFilter.value = 'favorites'
})

describe('SubTabs component', () => {
  const items = [
    { id: 'a', label: 'Search' },
    { id: 'b', label: '◉ Live', count: 3 },
    { id: 'c', label: 'Quiet', badge: 'new' },
  ]
  const tabs = () => [...root.querySelectorAll('.mr-subtab')] as HTMLButtonElement[]

  it('a tab with a glyph: the same text, the label in its own span; too narrow, the bar is is-tight and shows glyph and count', () => {
    const glyphs = [
      { id: 'f', glyph: '★', label: 'Favorites', count: 12 },
      { id: 'r', glyph: '⟲', label: 'Recent', count: 3 },
    ]
    // happy-dom has no layout: a bar whose content is wider than its box is what the browser reports when it does not fit.
    const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth')
    const cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 400 })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 300 })
    try {
      act(() => render(<SubTabs items={glyphs} active="f" onChange={() => {}} />, root))
      expect(tabs().map((t) => t.textContent)).toEqual(['[ ★ Favorites 12 ]', '[ ⟲ Recent 3 ]'])
      expect(tabs()[0]!.querySelector('.mr-subtab__label')?.textContent).toBe(' Favorites')
      expect(tabs()[0]!.getAttribute('aria-label')).toBe('Favorites 12')
      expect(root.querySelector('.mr-subtabs')!.classList.contains('is-tight')).toBe(true)
    } finally {
      for (const [k, d] of [['scrollWidth', sw], ['clientWidth', cw]] as const) {
        if (d) Object.defineProperty(HTMLElement.prototype, k, d)
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k]
      }
    }
  })

  it('subTabText joins label, count and badge', () => {
    expect(subTabText({ id: 'x', label: '◉ Live', count: 3 })).toBe('◉ Live 3')
    expect(subTabText({ id: 'x', label: 'Live', count: 0 })).toBe('Live 0')
    expect(subTabText({ id: 'x', label: 'Live', badge: '· off' })).toBe('Live · off')
    expect(subTabText({ id: 'x', label: 'Search' })).toBe('Search')
  })

  it('renders `‹[ Search ] [ ◉ Live 3 ] [ Quiet new ]›` with the [ and ] keys declared on the arrows (data-key), flat', () => {
    const onChange = vi.fn()
    act(() => render(<SubTabs items={items} active="a" onChange={onChange} />, root))
    const bar = root.querySelector('.mr-subtabs')!
    expect(bar.getAttribute('role')).toBe('tablist')
    expect(tabs().map((t) => t.textContent)).toEqual(['[ Search ]', '[ ◉ Live 3 ]', '[ Quiet new ]'])
    expect(bar.textContent!.startsWith('‹[ Search ]')).toBe(true) // no inline key text: the badges come from data-key
    expect(bar.textContent).toContain('›')
    expect(bar.querySelector('.mr-kbd')).toBeNull()
    expect([...bar.querySelectorAll('[data-key]')].map((k) => k.getAttribute('data-key'))).toEqual(['[', ']'])
    expect(bar.firstElementChild!.classList.contains('mr-subtabs__edge')).toBe(true)
    expect(bar.firstElementChild!.getAttribute('data-key')).toBe('[') // the [ key sits on the left arrow
    expect(bar.lastElementChild!.getAttribute('data-key')).toBe(']')
  })

  it('reverse video (is-on, aria-selected) for the active tab only', () => {
    act(() => render(<SubTabs items={items} active="b" onChange={() => {}} />, root))
    expect(tabs().map((t) => t.classList.contains('is-on'))).toEqual([false, true, false])
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
    expect(tabs().some((t) => t.hasAttribute('data-hint'))).toBe(false) // hint mode is gone
  })

  it('a click calls onChange with the id', () => {
    const onChange = vi.fn()
    act(() => render(<SubTabs items={items} active="a" onChange={onChange} />, root))
    act(() => tabs()[2]!.click())
    expect(onChange).toHaveBeenCalledWith('c')
  })

  it('on a phone the key labels never show (no keys-on on the app root)', () => {
    act(() => void (viewport.value = { w: 390, h: 800, coarse: true }))
    act(() => render(<SubTabs items={items} active="a" onChange={() => {}} />, root))
    expect(root.querySelector('.mr-kbd')).toBeNull()
    expect(tabs().length).toBe(3)
  })
})

describe('stepSubTab', () => {
  it('steps and wraps, and starts at the first when the current one is unknown', () => {
    expect(stepSubTab(['a', 'b'], 'a', 1)).toBe('b')
    expect(stepSubTab(['a', 'b'], 'b', 1)).toBe('a')
    expect(stepSubTab(['a', 'b'], 'a', -1)).toBe('b')
    expect(stepSubTab(['a', 'b', 'c'], 'b', -1)).toBe('a')
    expect(stepSubTab([], 'a', 1)).toBeNull()
  })
})

describe('[ and ] are global keys', () => {
  it('resolve to the sub-tab actions (L and h are not bound; l likes the song)', () => {
    expect(resolveGlobal(key('['))).toBe('subtab.prev')
    expect(resolveGlobal(key(']'))).toBe('subtab.next')
    expect(resolveGlobal(key('L', { shift: true }))).toBeNull()
    expect(resolveGlobal(key('h'))).toBeNull()
    expect(resolveGlobal(key('l'))).toBe('song.like')
  })

  it('Settings has no sub-tabs: the keys do nothing there', () => {
    expect(stepPageSubTab('settings', 1)).toBe(false)
    activeTab.value = 'settings'
    expect(dispatchKey(key(']'))).toBe(true) // swallowed, no effect
  })

  it('Discover: ] and [ switch Search and Live; the bar sits first on the page', () => {
    settings.value = { ...settings.value, socialEnabled: true } // Live exists only with Social mode on
    activeTab.value = 'discover'
    act(() => render(<DiscoverView />, root))
    expect(root.querySelector('.dc')!.firstElementChild!.classList.contains('mr-subtabs')).toBe(true)
    act(() => void dispatchKey(key(']')))
    expect(discoverView.value).toBe('live')
    expect(root.querySelector('.mr-subtab.is-on')!.textContent).toContain('Live')
    act(() => void dispatchKey(key(']')))
    expect(discoverView.value).toBe('search')
    act(() => void dispatchKey(key('[')))
    expect(discoverView.value).toBe('live')
  })

  it('Discover with Social mode off: no sub-tab bar, no Live tab, and [ and ] do nothing', () => {
    expect(settings.value.socialEnabled).toBe(false)
    activeTab.value = 'discover'
    act(() => render(<DiscoverView />, root))
    expect(root.querySelector('.mr-subtabs')).toBeNull()
    expect(root.querySelector('.mr-subtab')).toBeNull()
    expect(root.querySelector('.dc')!.firstElementChild!.classList.contains('mr-subtabs')).toBe(false)
    expect(stepPageSubTab('discover', 1)).toBe(false)
    act(() => void dispatchKey(key(']')))
    act(() => void dispatchKey(key('[')))
    expect(discoverView.value).toBe('search')
  })

  it('Library: ] and [ switch Favorites and Recent, and a click does too', () => {
    activeTab.value = 'library'
    favorites.value = [{ station: ST, addedAt: 1 }]
    history.value = []
    act(() => render(<LibraryView />, root))
    expect(root.querySelector('.lib')!.firstElementChild!.classList.contains('mr-subtabs')).toBe(true)
    act(() => void dispatchKey(key(']')))
    expect(libraryFilter.value).toBe('recent')
    expect(root.querySelector('.mr-subtab.is-on')!.textContent).toContain('Recent')
    act(() => void dispatchKey(key('[')))
    expect(libraryFilter.value).toBe('favorites')
    act(() => (root.querySelectorAll('.mr-subtab')[1] as HTMLButtonElement).click())
    expect(libraryFilter.value).toBe('recent')
  })

  it('Station has no sub-tabs any more (the panel is a Visualizer mode): [ and ] do nothing there', () => {
    activeTab.value = 'station'
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    act(() => render(<StationView />, root))
    expect(root.querySelector('.mr-subtabs')).toBeNull()
    expect(stepPageSubTab('station', 1)).toBe(false)
    expect(settings.value.vizMode).toBe('panel')
    act(() => void dispatchKey(key('w')))
    expect(settings.value.vizMode).toBe('panel') // w no longer does anything on the Station page
  })

  it('every page with sub-tabs uses the same bar markup', () => {
    settings.value = { ...settings.value, socialEnabled: true } // the Discover bar exists only with Social mode on
    const shapes: string[] = []
    const shape = () => root.querySelector('.mr-subtabs')!.outerHTML.replace(/<button[^>]*>.*?<\/button>/g, '<b/>').replace(/(<b\/>)+/g, '<b/>').replace(/aria-label="[^"]*"/, '') // any number of tabs
    activeTab.value = 'discover'
    act(() => render(<DiscoverView />, root))
    shapes.push(shape())
    favorites.value = [{ station: ST, addedAt: 1 }]
    act(() => render(<LibraryView />, root))
    shapes.push(shape())
    expect(new Set(shapes).size).toBe(1)
  })
})
