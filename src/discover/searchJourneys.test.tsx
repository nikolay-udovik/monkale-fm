// End-to-end journeys through search: the real query bar (type, Tab, Enter), the real search pipeline (plan, requests, merge,
// client filter, sort), against a fake Radio Browser that answers the way the real API does (name by substring, tags exactly,
// a country code, a language as an element of the Station's list, votes order, limit and offset). The vocabulary mirrors the
// directory's quirks seen in December 2026: one genre in three spellings, a stray language value, a Cyrillic "рок" next to
// "rock". Each journey checks what the Listener sees: the query that ran and the Stations listed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import type { Station } from '../core/types'
import type { RBSearchParams } from '../api'

// ---------- the fake directory ----------

const mk = (uuid: string, name: string, o: Partial<Station> = {}): Station => ({ uuid, name, url: `https://${uuid}.example/s`, tags: [], votes: 100, ...o })

const DB: Station[] = [
  // hip hop in its three spellings, and a station that only mentions it in its name
  mk('hh1', 'Beat Street', { tags: ['hiphop'], countrycode: 'US', language: 'english', votes: 900 }),
  mk('hh2', 'Boom Bap FM', { tags: ['hip hop', 'rap'], countrycode: 'US', language: 'english', votes: 800 }),
  mk('hh3', 'Kyiv Flow', { tags: ['hip-hop'], countrycode: 'UA', language: 'ukrainian', votes: 300 }),
  mk('hh4', 'Warszawa Rap', { tags: ['Hip-Hop', 'polish'], countrycode: 'PL', language: 'polish', votes: 250 }),
  mk('hh5', 'Hip Hop Classics Radio', { tags: ['oldies'], countrycode: 'GB', language: 'english', votes: 50 }),
  mk('ch1', 'Chip Shop', { tags: ['chiptune'], countrycode: 'SE', votes: 40 }), // "chip" is not "hip": no substring tricks
  // jazz across countries
  mk('jz1', 'Kyiv Jazz', { tags: ['jazz'], countrycode: 'UA', language: 'ukrainian', votes: 500 }),
  mk('jz2', 'Krakow Jazz', { tags: ['jazz', 'smooth jazz'], countrycode: 'PL', language: 'polish', votes: 450 }),
  mk('jz3', 'Berlin Jazz', { tags: ['jazz'], countrycode: 'DE', language: 'german', votes: 700 }),
  mk('jz4', 'Lviv Blues', { tags: ['blues'], countrycode: 'UA', language: 'ukrainian', votes: 200 }),
  mk('jz5', 'Smooth Only', { tags: ['smooth jazz'], countrycode: 'PL', language: 'polish', votes: 100 }),
  // Russian: the real language value, the stray one, rock under both spellings
  mk('ru1', 'Наше Радио', { tags: ['rock', 'русский рок'], countrycode: 'RU', language: 'russian', votes: 1000 }),
  mk('ru2', 'Рок FM', { tags: ['rock'], countrycode: 'RU', language: 'russian', votes: 600 }),
  mk('ru3', 'Максимум', { tags: ['рок'], countrycode: 'RU', language: 'russian', votes: 400 }),
  mk('ru4', 'Стрей Радио', { tags: ['pop'], countrycode: 'RU', language: 'язык: русский', votes: 30 }),
  mk('ru5', 'Радио Шансон', { tags: ['chanson'], countrycode: 'RU', language: 'russian,ukrainian', votes: 350 }),
  // a station whose name ends in a genre word
  mk('gr1', 'Athens Free Radio', { tags: ['80s', '90s', 'club', 'disco'], countrycode: 'GR', language: 'greek', votes: 120 }),
  mk('gr2', 'Radio Athens Jazz', { tags: ['jazz', 'radio'], countrycode: 'GR', language: 'greek', votes: 90 }),
  mk('xx1', 'Just Radio', { tags: ['radio'], countrycode: 'NL', votes: 70 }),
]

const hasTag = (s: Station, t: string, exact: boolean) => s.tags.some((x) => (exact ? x.toLowerCase() === t.toLowerCase() : x.toLowerCase().includes(t.toLowerCase())))
const hasLang = (s: Station, l: string) => (s.language ?? '').split(',').some((x) => x.trim().toLowerCase() === l.toLowerCase())

/** Radio Browser's /json/stations/search, on the fixture directory. */
function fakeSearch(p: RBSearchParams): Station[] {
  let out = DB.filter((s) => {
    if (p.name && !s.name.toLowerCase().includes(p.name.toLowerCase())) return false
    if (p.tagList && !p.tagList.every((t) => hasTag(s, t, !!p.tagExact))) return false
    if (p.countrycode && s.countrycode !== p.countrycode.toUpperCase()) return false
    if (p.language && !(p.languageExact ? hasLang(s, p.language) : (s.language ?? '').toLowerCase().includes(p.language.toLowerCase()))) return false
    if (p.codec && (s.codec ?? '').toLowerCase() !== p.codec.toLowerCase()) return false
    if (p.bitrateMin != null && (s.bitrate ?? 0) < p.bitrateMin) return false
    return true
  })
  if (p.order === 'votes' || !p.order) out = out.sort((a, b) => (p.reverse === false ? 1 : -1) * ((a.votes ?? 0) - (b.votes ?? 0)))
  const from = p.offset ?? 0
  return out.slice(from, from + (p.limit ?? 100000)).map((s) => ({ ...s, tags: [...s.tags] }))
}

const api = vi.hoisted(() => ({
  searchStations: vi.fn(),
  topVoted: vi.fn(),
  stationsNear: vi.fn(async () => []),
  listTags: vi.fn(async () => []),
  listCountries: vi.fn(async () => []),
  listLanguages: vi.fn(async () => []),
  listCodecs: vi.fn(async () => []),
}))
vi.mock('../api', async (orig) => ({ ...(await orig<object>()), ...api }))

import { lastQuery, results, search, savedSearches } from '../core/store'
import { SearchBar } from './SearchBar'
import { queryHistory } from './searches'
import { leaveSearching, queryFocus, setRegion } from './map/state'
import { vocab } from '../search/vocab'
import { clearSearchCache } from '../search/run'
import type { Vocab } from '../search/suggest'

const e = (value: string, count: number, label = value) => ({ value, label, count })
/** The directory's vocabulary, as its quirks really are. */
const V: Vocab = {
  tags: [e('jazz', 3000), e('rock', 4000), e('radio', 900), e('hiphop', 279), e('hip hop', 246), e('hip-hop', 246), e('smooth jazz', 245), e('blues', 600), e('рок', 26), e('chiptune', 24), e('rap', 500)],
  countries: [e('UA', 338, 'Ukraine'), e('PL', 600, 'Poland'), e('DE', 6642, 'Germany'), e('RU', 1500, 'Russia'), e('GR', 300, 'Greece'), e('NZ', 120, 'New Zealand')],
  languages: [e('russian', 1461), e('язык: русский', 67), e('ukrainian', 230), e('polish', 500), e('german', 5571), e('greek', 200)],
  codecs: [],
}

// ---------- driving the bar ----------

let root: HTMLElement
const input = () => root.querySelector('.dc-query__input') as HTMLInputElement
const rows = () => [...root.querySelectorAll('.dc-sug:not(.dc-sug--guide)')].map((b) => b.textContent ?? '')
const press = (k: string) => act(() => void input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })))
/** Type at the end of what is in the box (the caret follows), like a Listener does. */
const typeMore = (more: string) =>
  act(() => {
    const v = input().value + more
    input().value = v
    input().setSelectionRange(v.length, v.length)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
const focus = () => act(() => setRegion('query'))
const listed = () => results.value.map((s) => s.uuid)
/** Wait for the search that Enter started to finish. */
async function settled() {
  await vi.waitFor(() => expect(search.value.status).toBe('done'))
  await act(async () => {})
}

beforeEach(() => {
  localStorage.clear()
  api.searchStations.mockReset().mockImplementation(async (p: RBSearchParams) => fakeSearch(p))
  api.topVoted.mockReset().mockImplementation(async (limit: number) => fakeSearch({ order: 'votes', reverse: true, limit }))
  clearSearchCache()
  vocab.value = V
  lastQuery.value = ''
  results.value = []
  search.value = { query: '', status: 'idle' }
  savedSearches.value = []
  queryHistory.value = []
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

// ---------- journeys ----------

describe('search journeys (query bar → pipeline → fake Radio Browser)', () => {
  it('"athens free radio" + Enter finds that Station by name; "radio" is not taken as the genre', async () => {
    focus()
    typeMore('athens free radio')
    expect(rows()[0]).toMatch(/^⌕ name“athens free radio”/)
    press('Enter')
    await settled()
    expect(lastQuery.value).toBe('athens free radio')
    expect(listed()).toEqual(['gr1'])
    const sent = api.searchStations.mock.calls.map((c) => c[0] as RBSearchParams)
    expect(sent.every((p) => !p.tagList)).toBe(true)
  })

  it('"hip hop" + Tab is the genre in every spelling (any case), never "chip"; Enter alone keeps the words', async () => {
    focus()
    typeMore('hip hop')
    expect(rows()[0]).toBe('♪ genrehip hop771') // suggested, never taken by Enter alone
    press('Tab')
    press('Enter')
    await settled()
    expect(lastQuery.value).toBe('#"hip hop"')
    expect(new Set(listed())).toEqual(new Set(['hh1', 'hh2', 'hh3', 'hh4']))
    expect(listed()).toEqual(['hh1', 'hh2', 'hh3', 'hh4']) // by votes
    const tags = api.searchStations.mock.calls.map((c) => (c[0] as RBSearchParams).tagList?.[0]).sort()
    expect(tags).toEqual(['hip hop', 'hip-hop', 'hiphop'])
  })

  it('the name row still finds a Station that only has the words in its name', async () => {
    focus()
    typeMore('hip hop')
    const name = [...root.querySelectorAll('.dc-sug')].find((b) => b.textContent!.startsWith('⌕ name'))!
    act(() => (name as HTMLButtonElement).click())
    await settled()
    expect(lastQuery.value).toBe('hip hop')
    expect(listed()).toContain('hh5')
  })

  it('Tab builds up filters: Ukraine, then Poland (either), then jazz; Enter runs them all', async () => {
    focus()
    typeMore('ukr')
    press('Tab')
    expect(input().value).toBe('cc:UA ')
    typeMore('pol')
    press('Tab')
    expect(input().value).toBe('cc:UA cc:PL ')
    typeMore('jazz')
    press('Tab')
    press('Enter')
    await settled()
    expect(lastQuery.value).toBe('cc:UA cc:PL #jazz')
    expect(new Set(listed())).toEqual(new Set(['jz1', 'jz2'])) // not Berlin (DE), not Lviv Blues (no jazz)
  })

  it('two genres mean either: jazz or blues in Ukraine', async () => {
    focus()
    typeMore('ukr')
    press('Tab')
    typeMore('jazz')
    press('Tab')
    typeMore('blues')
    press('Tab')
    press('Enter')
    await settled()
    expect(lastQuery.value).toBe('cc:UA #jazz #blues')
    expect(new Set(listed())).toEqual(new Set(['jz1', 'jz4']))
  })

  it('"русский" finds the language russian (its own name), not the stray value; with rock it is Russian rock', async () => {
    focus()
    typeMore('русский')
    expect(rows()[0]).toBe('¶ languagerussian · русский1,461')
    press('Tab')
    expect(input().value).toBe('lang:russian ')
    typeMore('rock')
    press('Tab')
    press('Enter')
    await settled()
    expect(lastQuery.value).toBe('lang:russian #rock')
    expect(new Set(listed())).toEqual(new Set(['ru1', 'ru2'])) // a Station with Russian among its languages counts; the stray value does not
  })

  it('the old trap lang:"язык: русский" Рок still runs as typed (power users keep the syntax) and finds nothing', async () => {
    focus()
    typeMore('lang:"язык: русский" Рок')
    press('Escape')
    focus()
    act(() => {
      input().setSelectionRange(input().value.length, input().value.length)
    })
    press('Enter')
    await settled()
    expect(listed()).toEqual([])
  })

  it('"jazz hip hop": Enter searches the name (the words are not one filter); Tab makes it jazz plus the genre', async () => {
    focus()
    typeMore('jazz hip hop')
    expect(rows()[0]).toMatch(/^⌕ name“jazz hip hop”/)
    press('Tab')
    expect(input().value).toBe('jazz #"hip hop" ')
  })

  it('after a filter, Tab on a genre word makes it the genre: cc:GR then jazz is Greek jazz', async () => {
    focus()
    typeMore('greece')
    press('Tab')
    typeMore('jazz')
    expect(rows()[0]).toBe('♪ genrejazz3,000')
    press('Tab')
    press('Enter')
    await settled()
    expect(lastQuery.value).toBe('cc:GR #jazz')
    expect(listed()).toEqual(['gr2'])
  })

  it('a quoted name is a name: "radio" in quotes offers nothing and finds Stations named so', async () => {
    focus()
    typeMore('"just radio"')
    expect(rows()).toEqual([])
    press('Enter')
    await settled()
    expect(listed()).toEqual(['xx1'])
  })

  it('offline, with no vocabulary yet: plain words search names, a typed genre still asks for its usual spellings', async () => {
    vocab.value = { tags: [], countries: [], languages: [], codecs: [] }
    focus()
    typeMore('hip hop')
    expect(rows()).toEqual([])
    press('Enter')
    await settled()
    expect(lastQuery.value).toBe('hip hop')
    expect(listed()).toEqual(['hh5'])
    clearSearchCache()
    api.searchStations.mockClear()
    act(() => {
      input().value = ''
    })
    focus()
    typeMore('#"hip hop"')
    press('Enter')
    await settled()
    expect(new Set(listed())).toEqual(new Set(['hh1', 'hh2', 'hh3', 'hh4']))
  })
})
