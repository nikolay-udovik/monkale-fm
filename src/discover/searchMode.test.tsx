// Discover search mode (spec §27): typing in or focusing the query swaps the map for the filter column; Esc brings the map back.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, activeTab, cursors, favorites, history, lastQuery, listeners, mode, nowPlaying, results, search, settings } from '../core/store'
import type { Station } from '../core/types'

const runSearch = vi.hoisted(() => vi.fn(async (_q: string) => {}))
vi.mock('../search', async (orig) => ({ ...(await orig<object>()), runSearch }))
vi.mock('./lucky', async (orig) => ({ ...(await orig<object>()), feelLucky: vi.fn(async () => null) })) // L is lucky: no request here
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { DiscoverView } from './DiscoverView'
import { discoverTab } from './index'
import { dispatchKey, initKeymap } from '../ui/keymap'
import { discoverRegion, discoverView, filtersOpen, leaveSearching, searching, setDiscoverView, setRegion } from './map/state'
import { facetCursor } from '../ui/state'
import { viewport } from '../ui/mobile'

const st = (uuid: string, extra: Partial<Station> = {}): Station => ({ uuid, name: `Station ${uuid}`, url: `https://${uuid}.example/s`, tags: ['jazz'], countrycode: 'DE', country: 'Germany', codec: 'MP3', bitrate: 128, ...extra })
const key = (k: string, extra: object = {}) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1, ...extra })

describe('Discover search mode', () => {
  let root: HTMLElement
  beforeAll(() => {
    initKeymap()
  })
  const mount = () => act(() => render(<DiscoverView />, root))
  const input = () => root.querySelector('.dc-query__input') as HTMLInputElement
  const rows = () => [...root.querySelectorAll('.dc-fcol .dc-frow')] as HTMLButtonElement[]
  const rowText = (r: Element) => r.textContent?.replace(/\s+/g, ' ').trim()
  const esc = (target: EventTarget = window) => act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))

  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    runSearch.mockClear()
    cursors.value = {}
    facetCursor.value = 0
    results.value = [st('a'), st('b', { countrycode: 'AT', country: 'Austria', codec: 'AAC', tags: ['rock'] }), st('c', { language: 'german' })]
    search.value = { query: 'jazz', status: 'done' }
    favorites.value = []
    history.value = []
    listeners.value = []
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    settings.value = { ...settings.value, socialEnabled: false }
    viewport.value = { w: 1280, h: 800, coarse: false }
    activeTab.value = 'discover'
    discoverView.value = 'search'
    leaveSearching()
    setRegion('list')
    mode.value = 'normal'
    root = document.createElement('div')
    document.body.appendChild(root)
    mount()
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    leaveSearching()
    setRegion('list')
    mode.value = 'normal'
  })

  it('browsing: the map is on the right, no filter column, no horizontal Facet rows', () => {
    expect(root.querySelector('.dc-mapbox')).toBeTruthy()
    expect(root.querySelector('.dc-fcol')).toBeNull()
    expect(root.querySelector('.dc-facets')).toBeNull()
    expect(root.querySelector('.dc-chip')).toBeNull()
    expect(searching.value).toBe(false)
  })

  it('focusing the query (/) enters searching: the filter column replaces the map', () => {
    act(() => setRegion('query'))
    expect(document.activeElement).toBe(input())
    expect(searching.value).toBe(true)
    expect(root.querySelector('.dc-fcol')).toBeTruthy()
    expect(root.querySelector('.dc-mapbox')).toBeNull()
    expect(root.querySelector('.dc-filterbox .mr-box__title')?.textContent).toBe('[Tab] Filters')
  })

  it('typing alone enters searching too', () => {
    act(() => {
      input().value = 'ja'
      input().dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(searching.value).toBe(true)
    expect(root.querySelector('.dc-fcol')).toBeTruthy()
  })

  it('the column lists Sort first, then Country (flags), Tags, Codec, Language and Bitrate, with counts', () => {
    act(() => setRegion('query'))
    const heads = [...root.querySelectorAll('.dc-fcol__h')].map((h) => h.textContent)
    expect(heads).toEqual(['SORT', 'COUNTRY', 'TAGS', 'CODEC', 'LANGUAGE', 'BITRATE'])
    const sort = [...root.querySelectorAll('.dc-fcol__sec')[0]!.querySelectorAll('.dc-frow')].map((r) => rowText(r))
    expect(sort).toEqual(['votes', 'clicks', 'trend', 'bitrate', 'name', 'country', 'codec', 'random'])
    const country = rows().find((r) => rowText(r)!.includes('Germany'))!
    expect(rowText(country)).toBe('🇩🇪 Germany2')
    expect(rowText(rows().find((r) => rowText(r)!.startsWith('jazz'))!)).toBe('jazz2')
    expect(rowText(rows().find((r) => rowText(r)!.startsWith('AAC'))!)).toBe('AAC1')
  })

  it('Esc: the input blurs, the column closes, the map returns, the results stay', () => {
    act(() => setRegion('query'))
    expect(root.querySelector('.dc-fcol')).toBeTruthy()
    esc(input())
    expect(document.activeElement).not.toBe(input())
    expect(searching.value).toBe(false)
    expect(root.querySelector('.dc-fcol')).toBeNull()
    expect(root.querySelector('.dc-mapbox')).toBeTruthy()
    expect(root.querySelectorAll('.mr-row').length).toBe(3) // the list kept the results
  })

  it('Esc on the list (after Enter) leaves searching; the second Esc clears the search and the top-voted list returns', () => {
    lastQuery.value = 'jazz'
    act(() => setRegion('query'))
    act(() => setRegion('list')) // what Enter does
    expect(searching.value).toBe(true)
    esc()
    expect(searching.value).toBe(false)
    expect(root.querySelector('.dc-mapbox')).toBeTruthy()
    expect(runSearch).not.toHaveBeenCalled()
    esc()
    expect(runSearch).toHaveBeenLastCalledWith('')
    expect(discoverRegion.value).toBe('list')
    expect(root.querySelector('.dc-mapbox')).toBeTruthy()
  })

  it('with no search to clear, a further Esc does nothing', () => {
    lastQuery.value = ''
    esc()
    esc()
    expect(runSearch).not.toHaveBeenCalled()
  })

  it('Esc on the Live view never clears the search', () => {
    settings.value = { ...settings.value, socialEnabled: true } // Live exists only with Social mode on
    lastQuery.value = 'jazz'
    act(() => setDiscoverView('live'))
    esc()
    esc()
    expect(runSearch).not.toHaveBeenCalledWith('')
    act(() => setDiscoverView('search'))
    settings.value = { ...settings.value, socialEnabled: false }
  })

  it('[ × ] in the query bar clears the search; it shows only when there is something to clear', () => {
    lastQuery.value = ''
    act(() => void (lastQuery.value = 'jazz'))
    const clear = () => root.querySelector('.dc-query__clear') as HTMLButtonElement | null
    expect(clear()?.textContent).toBe('[ × ]')
    act(() => clear()!.click())
    expect(runSearch).toHaveBeenLastCalledWith('')
    expect(input().value).toBe('')
    act(() => void (lastQuery.value = ''))
    expect(clear()).toBeNull()
  })

  it('a click on a row toggles its token in the query', () => {
    act(() => setRegion('query'))
    act(() => rows().find((r) => rowText(r)!.includes('Germany'))!.click())
    expect(runSearch).toHaveBeenLastCalledWith('jazz cc:DE')
    act(() => rows().find((r) => rowText(r)!.startsWith('aac') || rowText(r)!.startsWith('AAC'))!.click())
    expect(runSearch).toHaveBeenLastCalledWith('jazz codec:aac')
  })

  it('an active token shows as on, and a click on it removes it', () => {
    act(() => void (search.value = { query: 'jazz cc:DE', status: 'done' }))
    act(() => setRegion('query'))
    const on = rows().find((r) => rowText(r)!.includes('Germany'))!
    expect(on.classList.contains('is-on')).toBe(true)
    act(() => on.click())
    expect(runSearch).toHaveBeenLastCalledWith('jazz')
  })

  it('a sort key sets sort:<key>, and clicking the active one removes it', () => {
    act(() => setRegion('query'))
    act(() => rows().find((r) => rowText(r) === 'name')!.click())
    expect(runSearch).toHaveBeenLastCalledWith('jazz sort:name')
    act(() => void (search.value = { query: 'jazz sort:name', status: 'done' }))
    const on = rows().find((r) => rowText(r)!.endsWith('name'))!
    expect(on.classList.contains('is-on')).toBe(true)
    act(() => on.click())
    expect(runSearch).toHaveBeenLastCalledWith('jazz')
  })

  it('Tab goes into the column; j/k move, Enter toggles the focused row', () => {
    act(() => setRegion('query'))
    act(() => setRegion('list'))
    act(() => void dispatchKey(key('Tab')))
    expect(discoverRegion.value).toBe('filters')
    expect(root.querySelector('.dc-filterbox')?.classList.contains('is-focused')).toBe(true)
    expect(root.querySelector('.dc-frow.is-sel')?.textContent).toBe(' votes')
    act(() => void dispatchKey(key('j')))
    act(() => void dispatchKey(key('j')))
    expect(facetCursor.value).toBe(2)
    expect(root.querySelector('.dc-frow.is-sel')?.textContent).toBe(' trend')
    act(() => void dispatchKey(key('k')))
    act(() => void dispatchKey(key('Enter')))
    expect(runSearch).toHaveBeenLastCalledWith('jazz sort:clicks')
  })

  it('Esc from the column hands the keys to the list and brings the map back', () => {
    act(() => setRegion('filters'))
    expect(searching.value).toBe(true)
    esc()
    expect(searching.value).toBe(false)
    expect(discoverRegion.value).toBe('list')
    expect(root.querySelector('.dc-mapbox')).toBeTruthy()
  })

  it('m focuses the map and leaves searching', () => {
    act(() => setRegion('query'))
    act(() => void dispatchKey(key('m')))
    expect(searching.value).toBe(false)
    expect(discoverRegion.value).toBe('map')
    expect(root.querySelector('.dc-mapbox')).toBeTruthy()
  })

  it('the Live view has no filter column', () => {
    settings.value = { ...settings.value, socialEnabled: true } // Live exists only with Social mode on
    act(() => setRegion('query'))
    act(() => setDiscoverView('live'))
    expect(searching.value).toBe(false)
    expect(root.querySelector('.dc-fcol')).toBeNull()
    act(() => setDiscoverView('search'))
    settings.value = { ...settings.value, socialEnabled: false }
  })

  it('L is lucky, not a view switch, and there is no h/l chip switching: [ ] only', () => {
    expect(discoverTab.onKey!(key('L', { shift: true }))).toBe(true)
    expect(discoverView.value).toBe('search')
  })

  describe('phone', () => {
    beforeEach(() => {
      act(() => void (viewport.value = { w: 390, h: 844, coarse: true }))
    })

    it('shows a [ filters ] toggle; it opens the column as a sheet, ✕ and Esc close it', () => {
      expect(root.querySelector('.dc-sheet')).toBeNull()
      const toggle = root.querySelector('.dc-filtertoggle') as HTMLButtonElement
      expect(toggle.textContent).toBe('[ filters ]')
      act(() => toggle.click())
      expect(filtersOpen.value).toBe(true)
      expect(root.querySelector('.dc-sheet .dc-fcol')).toBeTruthy()
      act(() => (root.querySelector('.dc-sheet__x') as HTMLButtonElement).click())
      expect(root.querySelector('.dc-sheet')).toBeNull()
      act(() => toggle.click())
      expect(root.querySelector('.dc-sheet')).toBeTruthy()
      esc()
      expect(root.querySelector('.dc-sheet')).toBeNull()
    })

    it('typing in the query does not open the sheet; a row in the sheet toggles the token', () => {
      act(() => {
        input().focus()
        input().value = 'ja'
        input().dispatchEvent(new Event('input', { bubbles: true }))
      })
      expect(searching.value).toBe(false)
      expect(root.querySelector('.dc-sheet')).toBeNull()
      act(() => (root.querySelector('.dc-filtertoggle') as HTMLButtonElement).click())
      act(() => rows().find((r) => rowText(r)!.includes('Germany'))!.click())
      expect(runSearch).toHaveBeenLastCalledWith('jazz cc:DE')
    })
  })
})
