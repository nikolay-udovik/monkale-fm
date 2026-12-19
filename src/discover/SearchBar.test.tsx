// The query bar: autocomplete, chips, history, saved searches (spec §26).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { activeTab, lastQuery, savedSearches, results, search } from '../core/store'
import { settingsSection } from '../ui/state'

const runSearch = vi.hoisted(() => vi.fn(async (_q: string) => {}))
vi.mock('../search', async (orig) => ({ ...(await orig<object>()), runSearch }))
vi.hoisted(() => {
  globalThis.fetch = () => Promise.reject(new TypeError('offline'))
})

import { SearchBar, chipsToShow } from './SearchBar'
import { queryHistory } from './searches'
import { leaveSearching, queryFocus, searching, setRegion } from './map/state'
import { vocab } from '../search/vocab'
import type { Vocab } from '../search/suggest'

const e = (value: string, count: number, label = value) => ({ value, label, count })
const V: Vocab = {
  tags: [e('jazz', 1423), e('jalisco', 74), e('smooth jazz', 245)],
  countries: [e('DE', 6642, 'Germany'), e('AT', 400, 'Austria')],
  languages: [e('german', 5000)],
  codecs: [e('mp3', 20000), e('aac', 8000)],
}

describe('SearchBar', () => {
  let root: HTMLElement
  const input = () => root.querySelector('.dc-query__input') as HTMLInputElement
  const sugs = () => [...root.querySelectorAll('.dc-sug:not(.dc-sug--guide)')].map((b) => b.textContent)
  const chips = () => [...root.querySelectorAll('.dc-chips__set .dc-fchip')].map((c) => c.textContent)
  const key = (k: string, extra: KeyboardEventInit = {}) => act(() => void input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra })))
  const type = (text: string) =>
    act(() => {
      input().value = text
      input().setSelectionRange(text.length, text.length)
      input().dispatchEvent(new Event('input', { bubbles: true }))
    })
  const focus = () => act(() => setRegion('query'))

  beforeEach(() => {
    localStorage.clear()
    runSearch.mockClear()
    vocab.value = V
    lastQuery.value = ''
    savedSearches.value = []
    queryHistory.value = []
    results.value = []
    leaveSearching()
    setRegion('list')
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<SearchBar />, root))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    setRegion('list')
    queryFocus.value = false
  })

  describe('autocomplete', () => {
    it('#ja lists genres with their counts, each row saying what it is; none is marked: Enter does not complete #ja', () => {
      focus()
      type('#ja')
      expect(sugs()).toEqual(['♪ genrejazz1,423', '♪ genrejalisco74', '♪ genresmooth jazz245'])
    })

    it('a plain word: the filters it may be, and the search in Station names; the exact one on top, never marked for Enter', () => {
      focus()
      type('germ')
      expect(sugs()).toEqual(['⌕ name“germ”in Station names', '⚑ country🇩🇪 Germany6,642', '¶ languagegerman · deutsch5,000'])
      type('jazz')
      expect(sugs()[0]).toBe('♪ genrejazz1,423') // suggested on top, but Enter runs the words (user, 2026-12-19)
      expect(sugs()[1]).toBe('⌕ name“jazz”in Station names')
    })

    it('Enter runs the words as typed, never a completion: "jazz" and "radio" stay words; Tab or ↓ picks the genre', () => {
      focus()
      type('jazz')
      key('Enter')
      expect(runSearch).toHaveBeenLastCalledWith('jazz')
      focus()
      type('radio')
      key('Enter')
      expect(runSearch).toHaveBeenLastCalledWith('radio')
      focus()
      type('jazz')
      key('ArrowDown')
      key('Enter')
      expect(runSearch).toHaveBeenLastCalledWith('#jazz')
      focus()
      type('germ')
      key('Enter')
      expect(runSearch).toHaveBeenLastCalledWith('germ')
    })

    it('"rock" is the genre rock (2,942 Stations); the stray language "rock" (4) is not offered at all', () => {
      act(() => void (vocab.value = { ...vocab.value, languages: [...vocab.value.languages, { value: 'rock', label: 'rock', count: 4 }], tags: [...vocab.value.tags, { value: 'rock', label: 'rock', count: 2942 }] }))
      focus()
      type('rock')
      expect(sugs()[0]).toBe('♪ genrerock2,942')
      expect(sugs().some((t) => t.startsWith('¶ language'))).toBe(false)
      key('Enter')
      expect(runSearch).toHaveBeenLastCalledWith('rock')
    })

    it('a Station name that ends in a genre word runs as a name: "radio swiss jazz" stays words', () => {
      focus()
      type('radio swiss jazz')
      key('Enter')
      expect(runSearch).toHaveBeenLastCalledWith('radio swiss jazz')
    })

    it('the last row opens the search guide; where a syntax word is offered (r:), at the part that explains it', () => {
      focus()
      type('germ')
      expect(root.querySelector('.dc-sug--guide')!.textContent).toBe('? guidehow to search')
      type('r')
      expect(sugs().some((s) => s!.startsWith('keywordr:distance in km, with near:'))).toBe(true)
      const g = root.querySelector('.dc-sug--guide') as HTMLButtonElement
      expect(g.textContent).toBe('? guidewhat these mean · how to search')
      act(() => g.click())
      expect(activeTab.value).toBe('settings')
      expect(settingsSection.value).toBe('search')
      activeTab.value = 'discover'
    })

    it('the guide row is a row like the others: ↓ reaches it, Enter opens the guide; Tab never takes it', () => {
      focus()
      type('germ')
      const n = root.querySelectorAll('.dc-sug').length
      for (let i = 0; i < n; i++) key('ArrowDown')
      expect(root.querySelector('.dc-sug.is-sel')!.classList.contains('dc-sug--guide')).toBe(true)
      key('Tab')
      expect(activeTab.value).not.toBe('settings') // Tab adds filters, it does not open the guide
      focus()
      type('germ')
      for (let i = 0; i < n; i++) key('ArrowDown')
      key('Enter')
      expect(activeTab.value).toBe('settings')
      expect(settingsSection.value).toBe('search')
      activeTab.value = 'discover'
    })

    it('typing ? offers the guide alone, and Enter opens it; an empty box says so', () => {
      focus()
      expect(root.querySelector('.dc-guidehint')!.textContent).toBe('type ? for the search guide')
      type('?')
      expect(root.querySelector('.dc-guidehint')).toBeNull()
      expect([...root.querySelectorAll('.dc-sug')].map((b) => b.textContent)).toEqual(['? guidehow to search↵'])
      key('Enter')
      expect(activeTab.value).toBe('settings')
      expect(settingsSection.value).toBe('search')
      expect(runSearch).not.toHaveBeenCalled()
      activeTab.value = 'discover'
    })

    it('words the search ignores come with a link to the guide', () => {
      act(() => void (search.value = { query: 'jazz r:abc', status: 'done' }))
      const link = root.querySelector('.dc-query__echo .dc-guidelink') as HTMLButtonElement
      expect(root.querySelector('.dc-query__echo')!.textContent).toContain('ignored: r:abc')
      act(() => link.click())
      expect(settingsSection.value).toBe('search')
      activeTab.value = 'discover'
    })

    it('Tab puts a filter in and stays, so countries add up: Germany, then Austria', () => {
      focus()
      type('germ')
      key('Tab')
      expect(input().value).toBe('cc:DE ')
      type('cc:DE aus')
      key('Tab')
      expect(input().value).toBe('cc:DE cc:AT ')
      expect(runSearch).not.toHaveBeenCalled()
    })

    it('shows nothing while the input is not focused', () => {
      type('#ja')
      expect(sugs()).toEqual([])
    })

    it('↓ highlights, Tab and Enter accept the highlighted one', () => {
      focus()
      type('#ja')
      key('ArrowDown')
      expect(root.querySelector('.dc-sug.is-sel')?.textContent).toContain('jazz')
      key('ArrowDown')
      key('Tab')
      expect(input().value).toBe('#jalisco ')
      expect(runSearch).not.toHaveBeenCalled()
      type('#jalisco cc:a')
      expect(sugs()[0]).toContain('Austria')
      key('ArrowDown')
      key('Enter') // Enter puts the highlighted one in and runs the search
      expect(input().value).toBe('#jalisco cc:AT ')
      expect(runSearch).toHaveBeenCalledWith('#jalisco cc:AT')
    })

    it('Tab with nothing highlighted accepts the first suggestion', () => {
      focus()
      type('#ja')
      key('Tab')
      expect(input().value).toBe('#jazz ')
    })

    it('Enter with nothing highlighted runs what is typed: #ja is not turned into #jazz', () => {
      focus()
      type('#ja')
      key('Enter')
      expect(runSearch).toHaveBeenCalledWith('#ja')
    })

    it('Enter with no suggestions runs what is typed', () => {
      focus()
      type('kiss fm')
      key('Enter')
      expect(runSearch).toHaveBeenCalledWith('kiss fm')
    })

    it('Esc leaves the input at once (the list closes with it)', () => {
      focus()
      type('#ja')
      key('Escape')
      expect(sugs()).toEqual([])
      expect(queryFocus.value).toBe(false)
    })

    it('clicking a suggestion accepts it', () => {
      focus()
      type('codec:')
      act(() => void (root.querySelectorAll('.dc-sug')[1] as HTMLButtonElement).click())
      expect(input().value).toBe('codec:aac ')
    })

    it('Tab with no suggestions still moves to the next pane', () => {
      focus()
      type('qxzv') // no keyword, country, language or genre starts like this
      key('Tab')
      expect(queryFocus.value).toBe(false)
    })
  })

  describe('filter chips', () => {
    it('show the parsed filters, not the plain words', () => {
      focus()
      type('jazz fm #lounge cc:DE ')
      expect(chips()).toEqual(['♪ lounge×', '🇩🇪 cc:DE×'])
    })

    it('at rest (the box not focused) no chips repeat the query under it', () => {
      act(() => void (lastQuery.value = '#jazz cc:DE'))
      expect(chips()).toEqual([])
    })

    it('the token being typed is not a chip yet', () => {
      focus()
      type('#lounge #ja')
      expect(chips()).toEqual(['♪ lounge×'])
    })

    it('× removes the chip from the query and searches again', () => {
      lastQuery.value = ''
      focus()
      type('jazz #lounge cc:DE ')
      act(() => void (root.querySelectorAll('.dc-fchip__x')[0] as HTMLButtonElement).click())
      expect(runSearch).toHaveBeenCalledWith('jazz cc:DE')
      expect(input().value).toBe('jazz cc:DE')
    })

    it('Backspace on an empty input removes the last chip of the query that is showing', () => {
      act(() => void (lastQuery.value = '#jazz cc:DE'))
      focus()
      type('')
      expect(chips()).toEqual(['♪ jazz×', '🇩🇪 cc:DE×'])
      key('Backspace')
      expect(runSearch).toHaveBeenLastCalledWith('#jazz')
      expect(input().value).toBe('#jazz')
    })

    it('Backspace in a non-empty input is just editing', () => {
      focus()
      type('#a')
      key('Backspace')
      expect(runSearch).not.toHaveBeenCalled()
    })

    it('chipsToShow: the draft while there is one, else the query that is showing', () => {
      expect(chipsToShow('#a', '#b').chips.map((c) => c.raw)).toEqual(['#a'])
      expect(chipsToShow('', '#b').source).toBe('active')
      expect(chipsToShow('  ', '#b').chips.map((c) => c.raw)).toEqual(['#b'])
    })
  })

  describe('history', () => {
    it('↑ and ↓ on an empty input walk the last queries', () => {
      queryHistory.value = ['a', 'b', 'c']
      focus()
      type('')
      key('ArrowUp')
      expect(input().value).toBe('c')
      key('ArrowUp')
      expect(input().value).toBe('b')
      key('ArrowDown')
      expect(input().value).toBe('c')
      key('ArrowDown')
      expect(input().value).toBe('')
    })

    it('does nothing on a non-empty input, and ↓ on an empty one that is not walking', () => {
      queryHistory.value = ['a']
      focus()
      type('x')
      key('ArrowUp')
      expect(input().value).toBe('x')
      type('')
      key('ArrowDown')
      expect(input().value).toBe('')
    })

    it('a search is remembered (newest last, no repeats)', () => {
      focus()
      type('kiss')
      key('Enter')
      focus()
      type('rock')
      key('Enter')
      focus()
      type('kiss')
      key('Enter')
      expect(queryHistory.value).toEqual(['rock', 'kiss'])
      expect(JSON.parse(localStorage.getItem('mr:v1:qhist') ?? '[]')).toEqual(['rock', 'kiss'])
    })
  })

  describe('saved searches', () => {
    it('show as a saved: row; clicking one runs it', () => {
      savedSearches.value = [
        { name: 'german jazz', query: '#jazz cc:DE' },
        { name: 'hi-fi', query: 'br>=256' },
      ]
      act(() => render(<SearchBar />, root))
      expect(root.querySelector('.dc-chips__saved')?.textContent).toBe('saved:german jazzhi-fi')
      act(() => void (root.querySelectorAll('.dc-fchip--saved')[0] as HTMLButtonElement).click())
      expect(runSearch).toHaveBeenCalledWith('#jazz cc:DE')
      expect(input().value).toBe('#jazz cc:DE')
    })

    it('no row while there are none', () => {
      expect(root.querySelector('.dc-chips')).toBeNull()
    })
  })

  describe('searching mode (spec §27)', () => {
    it('focusing or typing enters it; Esc leaves it and keeps the results', () => {
      expect(searching.value).toBe(false)
      focus()
      expect(searching.value).toBe(true)
      results.value = [{ uuid: 'a', name: 'A', url: 'https://a.example/s', tags: [] }]
      key('Escape')
      expect(searching.value).toBe(false)
      expect(queryFocus.value).toBe(false)
      expect(results.value.length).toBe(1)
    })

    it('typing alone enters it', () => {
      type('jazz')
      expect(searching.value).toBe(true)
    })

    it('Enter runs the search and stays in searching mode (the column stays for filtering)', () => {
      focus()
      type('kiss')
      key('Enter')
      expect(runSearch).toHaveBeenCalledWith('kiss')
      expect(searching.value).toBe(true)
      expect(queryFocus.value).toBe(false)
    })
  })
})
