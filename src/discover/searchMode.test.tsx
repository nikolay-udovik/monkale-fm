// Discover search mode (spec §27): typing in or focusing the query swaps the map for the filter column; Esc brings the map back.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, activeTab, cursors, favorites, getCursor, history, lastQuery, listeners, mode, nowPlaying, results, search, settings } from '../core/store'
import type { Station } from '../core/types'

const runSearch = vi.hoisted(() => vi.fn(async (_q: string) => {}))
vi.mock('../search', async (orig) => ({ ...(await orig<object>()), runSearch }))
vi.mock('./lucky', async (orig) => ({ ...(await orig<object>()), feelLucky: vi.fn(async () => null) })) // L is lucky: no request here
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { DiscoverView } from './DiscoverView'
import { discoverTab } from './index'
import { nextRegion } from './logic'
import { dispatchKey, initKeymap } from '../ui/keymap'
import { discoverRegion, discoverView, filtersOpen, leaveSearching, searching, setDiscoverView, setRegion } from './map/state'
import { facetCursor } from '../ui/state'
import { DEFAULT_OPEN_SECTIONS, allTags, moreFilters, openFilterSections } from '../ui/facetItems'
import { canLoadMore } from '../search'

const ALL_OPEN = new Set(['sort', 'countries', 'tags', 'codecs', 'languages', 'bitrates'] as const)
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
    openFilterSections.value = ALL_OPEN // most tests read rows inside the sections; the collapsed default has its own test
    moreFilters.value = true // codec, language and bitrate shown (MORE has its own test)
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
    lastQuery.value = 'jazz' // a search ran: the filter counts are its results'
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
    expect(root.querySelector('.dc-filterbox .mr-box__title')?.textContent).toBe('[m] Map │ [f] Filters') // the map's tab is one click away
  })

  it('typing alone enters searching too', () => {
    act(() => {
      input().value = 'ja'
      input().dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(searching.value).toBe(true)
    expect(root.querySelector('.dc-fcol')).toBeTruthy()
  })

  it('the column lists Sort by first (plain names, votes on), then Country (flags) and Genre; Codec, Language and Bitrate under MORE; with counts', () => {
    act(() => void (moreFilters.value = false))
    act(() => setRegion('query'))
    const heads = () => [...root.querySelectorAll('.dc-fcol__h')].map((h) => h.textContent!.replace(/^[▸▾] /, '').replace(/ · .*$/, ''))
    expect(heads()).toEqual(['SORT BY', 'COUNTRY', 'TAGS', 'MORE: CODEC, LANGUAGE, BITRATE'])
    act(() => (root.querySelector('.dc-fcol__more') as HTMLButtonElement).click())
    expect(heads()).toEqual(['SORT BY', 'COUNTRY', 'TAGS', 'LESS', 'CODEC', 'LANGUAGE', 'BITRATE'])
    const sort = [...root.querySelectorAll('.dc-fcol__sec')[0]!.querySelectorAll('.dc-frow')].map((r) => rowText(r))
    expect(sort).toEqual(['●votes', 'plays', 'trending', 'bitrate', 'A–Z', 'shuffle'])
    expect(root.querySelector('.dc-fcol__sec .dc-frow.is-on')?.textContent).toContain('votes') // the default order shows as on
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

  it('[ × reset ] in the query bar clears the search; it shows only when there is something to clear', () => {
    lastQuery.value = ''
    act(() => void (lastQuery.value = 'jazz'))
    const clear = () => root.querySelector('.dc-query__clear') as HTMLButtonElement | null
    expect(clear()?.textContent).toBe('[ × reset ]')
    act(() => clear()!.click())
    expect(runSearch).toHaveBeenLastCalledWith('')
    expect(input().value).toBe('')
    act(() => void (lastQuery.value = ''))
    expect(clear()).toBeNull()
  })

  it('TAGS starts open; SORT BY, COUNTRY and the others start collapsed; a collapsed header names what is picked; a click opens it', () => {
    act(() => void (openFilterSections.value = DEFAULT_OPEN_SECTIONS))
    act(() => void (search.value = { query: 'jazz cc:DE', status: 'done' }))
    act(() => setRegion('query'))
    expect(root.querySelectorAll('.dc-frow[data-kind="countries"]')).toHaveLength(0)
    const head = [...root.querySelectorAll('.dc-fcol__toggle')].find((h) => h.textContent!.includes('COUNTRY')) as HTMLButtonElement
    expect(head.textContent).toBe('▸ COUNTRY · Germany')
    expect(head.getAttribute('aria-expanded')).toBe('false')
    act(() => head.click())
    expect(root.querySelectorAll('.dc-frow[data-kind="countries"]').length).toBeGreaterThan(0)
    expect(head.getAttribute('aria-expanded')).toBe('true')
    expect(root.querySelectorAll('.dc-frow[data-kind="tags"]').length).toBeGreaterThan(0) // TAGS is open
    const sort = [...root.querySelectorAll('.dc-fcol__toggle')].find((h) => h.textContent!.includes('SORT BY')) as HTMLButtonElement
    expect(sort.textContent).toBe('▸ SORT BY · votes') // collapsed, it says the order in use
    expect(root.querySelectorAll('.dc-frow[data-kind="sort"]')).toHaveLength(0)
    act(() => sort.click())
    expect(root.querySelectorAll('.dc-frow[data-kind="sort"]')).toHaveLength(6)
  })

  it('with pages still to load, no counts: they would count only the loaded Stations', () => {
    act(() => void (canLoadMore.value = true))
    act(() => setRegion('query'))
    const de = () => rows().find((r) => rowText(r)!.includes('Germany'))!
    expect(rowText(de())).toBe('🇩🇪 Germany')
    act(() => void (canLoadMore.value = false))
    expect(rowText(de())).toBe('🇩🇪 Germany2')
    act(() => void (search.value = { query: 'jazz', status: 'loading' })) // a new search: the list is still the old one
    expect(rowText(de())).toBe('🇩🇪 Germany')
    act(() => void (search.value = { query: 'jazz', status: 'done' }))
    expect(rowText(de())).toBe('🇩🇪 Germany2')
  })

  it('TAGS lists its first 10 genres and "+ N more"; the row shows them all, "fewer" goes back', () => {
    act(() => void (openFilterSections.value = DEFAULT_OPEN_SECTIONS))
    act(() => void (allTags.value = false))
    act(() => setRegion('query'))
    const tags = () => root.querySelectorAll('.dc-frow[data-kind="tags"]').length
    expect(tags()).toBe(10)
    const more = () => root.querySelector('.dc-frow--more') as HTMLButtonElement
    expect(more().textContent).toMatch(/^\s*\+ \d+ more$/)
    act(() => more().click())
    expect(tags()).toBeGreaterThan(10)
    expect(more().textContent!.trim()).toBe('fewer')
    act(() => more().click())
    expect(tags()).toBe(10)
  })

  it('→ from the Stations list goes to the filters (opening them over the map), ← goes back to the list', () => {
    act(() => leaveSearching())
    act(() => setRegion('list'))
    act(() => void dispatchKey(key('ArrowRight')))
    expect(searching.value).toBe(true)
    expect(discoverRegion.value).toBe('filters')
    act(() => void dispatchKey(key('ArrowLeft')))
    expect(discoverRegion.value).toBe('list')
    expect(searching.value).toBe(true) // the filters stay on screen; only the keys moved
    act(() => void dispatchKey(key('ArrowRight')))
    expect(discoverRegion.value).toBe('filters')
  })

  it('PgDn / PgUp (and Ctrl-d / Ctrl-u) page the filter column while it has the keys, not the Stations list', () => {
    act(() => setRegion('filters'))
    act(() => void (facetCursor.value = 0))
    const listBefore = getCursor('discover')
    act(() => void dispatchKey(key('PageDown')))
    expect(facetCursor.value).toBeGreaterThan(0)
    expect(getCursor('discover')).toBe(listBefore)
    act(() => void dispatchKey(key('PageUp')))
    expect(facetCursor.value).toBe(0)
    act(() => void dispatchKey(key('d', { ctrl: true })))
    expect(facetCursor.value).toBeGreaterThan(0)
    expect(getCursor('discover')).toBe(listBefore)
  })

  it('the keyboard reaches a collapsed section: j/k land on its header, Enter opens it', () => {
    act(() => void (openFilterSections.value = new Set()))
    act(() => setRegion('filters'))
    act(() => void (facetCursor.value = 1)) // the SORT BY header, then the COUNTRY header
    expect(root.querySelector('.dc-fcol__toggle.is-sel')?.textContent).toContain('COUNTRY')
    act(() => void dispatchKey(key('Enter')))
    expect(openFilterSections.value.has('countries')).toBe(true)
    expect(root.querySelectorAll('.dc-frow[data-kind="countries"]').length).toBeGreaterThan(0)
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

  it('a sort option sets sort:<key>; clicking the one that is on changes nothing; votes goes back to the default', () => {
    act(() => setRegion('query'))
    act(() => rows().find((r) => rowText(r) === 'A–Z')!.click())
    expect(runSearch).toHaveBeenLastCalledWith('jazz sort:name')
    act(() => void (search.value = { query: 'jazz sort:name', status: 'done' }))
    const on = rows().find((r) => rowText(r)!.endsWith('A–Z'))!
    expect(on.classList.contains('is-on')).toBe(true)
    const calls = (runSearch as unknown as { mock: { calls: unknown[] } }).mock.calls.length
    act(() => on.click())
    expect((runSearch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(calls)
    act(() => rows().find((r) => rowText(r)!.endsWith('votes'))!.click())
    expect(runSearch).toHaveBeenLastCalledWith('jazz')
  })

  it('Tab goes into the column; j/k move, Enter toggles the focused row', () => {
    act(() => setRegion('query'))
    act(() => setRegion('list'))
    act(() => void dispatchKey(key('Tab')))
    expect(discoverRegion.value).toBe('filters')
    expect(root.querySelector('.dc-filterbox')?.classList.contains('is-focused')).toBe(true)
    expect(root.querySelector('.dc-fcol .is-sel')?.textContent).toBe('▾ SORT BY · votes') // the order that is on
    act(() => void dispatchKey(key('j')))
    expect(root.querySelector('.dc-frow.is-sel')?.textContent).toBe('●votes')
    act(() => void dispatchKey(key('j')))
    act(() => void dispatchKey(key('j')))
    expect(facetCursor.value).toBe(3)
    expect(root.querySelector('.dc-frow.is-sel')?.textContent).toBe(' trending')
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

  describe('a wide window: Filters | Stations | Map', () => {
    beforeEach(() => {
      act(() => void (viewport.value = { w: 1440, h: 900, coarse: false }))
    })
    const titles = () => [...root.querySelectorAll('.dc-main > .mr-box > .mr-box__head .mr-box__title')].map((t) => t.textContent?.replace(/\s+/g, ' ').trim())
    it('three columns, filters on the left and the map on the right, also while typing', () => {
      expect(root.querySelector('.dc-main--three')).not.toBeNull()
      expect(titles()).toEqual(['[f] Filters', '[s] Stations', '[m] Map'])
      act(() => {
        input().focus()
        input().value = 'ja'
        input().dispatchEvent(new Event('input', { bubbles: true }))
      })
      expect(root.querySelector('.dc-mapbox .dc-map')).not.toBeNull() // typing no longer swaps the map away
      expect(root.querySelectorAll('.dc-fcol')).toHaveLength(1)
      expect(root.querySelector('.dc-panetabs')).toBeNull()
    })
    it('Tab walks the columns in screen order: query, filters, list, map', () => {
      expect(nextRegion('query', false, false, false, true, true)).toBe('filters')
      setRegion('filters')
      const order: string[] = []
      for (let i = 0; i < 3; i++) {
        act(() => void discoverTab.onKey!(key('Tab')))
        order.push(discoverRegion.value)
      }
      expect(order).toEqual(['list', 'map', 'query'])
    })
    it('← and → switch between the list and the filters, never to the map (it would keep the arrows)', () => {
      for (const arrow of ['ArrowLeft', 'ArrowRight']) {
        setRegion('list')
        act(() => void discoverTab.onKey!(key(arrow)))
        expect(discoverRegion.value).toBe('filters')
        act(() => void discoverTab.onKey!(key(arrow)))
        expect(discoverRegion.value).toBe('list')
      }
    })
    it('narrower than that: two columns with the Map │ Filters tabs, as before', () => {
      act(() => void (viewport.value = { w: 1280, h: 800, coarse: false }))
      expect(root.querySelector('.dc-main--three')).toBeNull()
      expect(root.querySelector('.dc-panetabs')).not.toBeNull()
    })
  })

  describe('phone', () => {
    beforeEach(() => {
      act(() => void (viewport.value = { w: 390, h: 844, coarse: true }))
    })

    const tab = (id: string) => root.querySelector(`[data-subtab="${id}"]`) as HTMLButtonElement
    it('List | Map | Filters: Filters shows the column in place of the list (no sheet over the page); Esc and List go back', () => {
      expect(tab('list').getAttribute('aria-selected')).toBe('true')
      act(() => tab('filters').click())
      expect(filtersOpen.value).toBe(true)
      expect(root.querySelector('.dc-mpane .dc-sheet--pane .dc-fcol')).toBeTruthy()
      expect(root.querySelector('.dc-sheet__x')).toBeNull()
      act(() => tab('list').click())
      expect(root.querySelector('.dc-sheet')).toBeNull()
      act(() => tab('filters').click())
      esc()
      expect(root.querySelector('.dc-sheet')).toBeNull()
      act(() => tab('map').click())
      expect(root.querySelector('.dc-mpane .dc-map')).toBeTruthy()
      expect(tab('map').getAttribute('aria-selected')).toBe('true')
      act(() => tab('list').click())
    })

    it('Filters says how it works, marks values [ ] / [x], and "N Stations ›" goes to the list', () => {
      act(() => tab('filters').click())
      expect(root.querySelector('.dc-sheet__how')!.textContent).toContain('tap again to remove')
      const marks = [...root.querySelectorAll('.dc-sheet .dc-frow:not([data-kind="sort"]):not(.dc-frow--more) .dc-frow__mark')].map((m) => m.textContent)
      for (const m of marks) expect(['[ ]', '[x]']).toContain(m)
      act(() => (root.querySelector('.dc-sheet__go') as HTMLButtonElement).click())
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
      act(() => tab('filters').click())
      act(() => rows().find((r) => rowText(r)!.includes('Germany'))!.click())
      expect(runSearch).toHaveBeenLastCalledWith('jazz cc:DE')
    })
  })
})
