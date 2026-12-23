import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Station } from '../core/types'

const api = vi.hoisted(() => ({
  searchStations: vi.fn(),
  topVoted: vi.fn(),
}))
vi.mock('../api', () => api)

import { favorites, lastQuery, results, search, status } from '../core/store'
import { canLoadMore, clearSearchCache, loadMore, refreshSearch, runSearch } from './run'
import { isNarrowing, planRequests } from './plan'
import { parseQuery } from './query'

const mk = (o: Partial<Station> & { uuid: string }): Station => ({ name: o.uuid, url: `https://x/${o.uuid}`, tags: [], ...o })

const DE = [
  mk({ uuid: 'd1', name: 'Berlin Jazz', countrycode: 'DE', tags: ['jazz'], votes: 30, bitrate: 128, codec: 'MP3' }),
  mk({ uuid: 'd2', name: 'Hamburg Jazz', countrycode: 'DE', tags: ['jazz', 'lounge'], votes: 20, bitrate: 64, codec: 'AAC' }),
]
const AT = [mk({ uuid: 'a1', name: 'Wien Jazz', countrycode: 'AT', tags: ['jazz'], votes: 40, bitrate: 192, codec: 'MP3' })]

beforeEach(() => {
  api.searchStations.mockReset()
  api.topVoted.mockReset()
  clearSearchCache()
  favorites.value = []
  results.value = []
  search.value = { query: '', status: 'idle' }
  status.value = null
})

describe('planRequests', () => {
  it('empty query is top-voted with limit 500', () => {
    expect(planRequests(parseQuery(''))).toEqual({ kind: 'top', limit: 500 })
    expect(planRequests(parseQuery('limit:50'))).toEqual({ kind: 'top', limit: 50 })
  })
  it('maps API-applicable tokens', () => {
    const plan = planRequests(parseQuery('jazz #lounge cc:DE country:"united kingdom" br:64-128 https geo sort:name limit:20'))
    expect(plan).toEqual({
      kind: 'search',
      requests: [
        {
          order: 'name',
          reverse: false,
          limit: 20,
          name: 'jazz',
          tagList: ['lounge'],
          tagExact: true,
          country: 'united kingdom',
          countryExact: true,
          bitrateMin: 64,
          bitrateMax: 128,
          is_https: true,
          has_geo_info: true,
          countrycode: 'DE',
        },
      ],
    })
  })
  it('defaults to votes descending and maps sort keys to API orders', () => {
    const r = (q: string) => (planRequests(parseQuery(q)) as { requests: Array<{ order: string; reverse: boolean }> }).requests[0]!
    expect(r('jazz')).toMatchObject({ order: 'votes', reverse: true })
    expect(r('jazz sort:clicks')).toMatchObject({ order: 'clickcount', reverse: true })
    expect(r('jazz sort:+bitrate,name')).toMatchObject({ order: 'bitrate', reverse: false })
    expect(r('jazz sort:random')).toMatchObject({ order: 'random', reverse: false })
  })
  it('fans OR lists out, one request per value', () => {
    const plan = planRequests(parseQuery('cc:DE,AT,CH')) as { requests: Array<{ countrycode: string }> }
    expect(plan.requests.map((r) => r.countrycode)).toEqual(['DE', 'AT', 'CH'])
    const cross = planRequests(parseQuery('cc:DE,AT lang:german,english codec:mp3')) as { requests: unknown[] }
    expect(cross.requests).toHaveLength(4)
  })
  it('caps the fan-out and leaves the rest to the client filter', () => {
    const plan = planRequests(parseQuery('cc:DE,AT,CH,FR,PL,NL,BE lang:german,english codec:mp3,aac,ogg')) as unknown as { requests: Array<Record<string, unknown>> }
    expect(plan.requests.length).toBeLessThanOrEqual(12)
    expect(plan.requests).toHaveLength(7)
    expect(plan.requests.every((r) => r.language === undefined)).toBe(true)
  })
})

describe('isNarrowing', () => {
  const n = (a: string, b: string) => isNarrowing(parseQuery(a), parseQuery(b))
  it('accepts added constraints', () => {
    expect(n('jazz', 'jazz #lounge')).toBe(true)
    expect(n('jazz', 'jazz fm')).toBe(true)
    expect(n('#jazz #lounge', '#jazz')).toBe(true) // genres are an OR list: fewer narrow
    expect(n('#hiphop', '#"hip hop"')).toBe(true) // the same genre, another spelling
    expect(n('cc:DE,AT', 'cc:DE')).toBe(true)
    expect(n('#jazz', '#jazz cc:DE')).toBe(true)
    expect(n('br>=64', 'br>=128')).toBe(true)
    expect(n('br<=320', 'br:128-256')).toBe(true)
    expect(n('votes>=10', 'votes>=100')).toBe(true)
    expect(n('https', 'https geo hls')).toBe(true)
    expect(n('#jazz', '#jazz sort:name limit:10')).toBe(true)
    expect(n('', 'jazz')).toBe(true)
  })
  it('rejects widening or changed constraints', () => {
    expect(n('jazz fm', 'jazz')).toBe(false)
    expect(n('#jazz', '#jazz #lounge')).toBe(false) // a second genre widens
    expect(n('cc:DE', 'cc:DE,AT')).toBe(false)
    expect(n('cc:DE', 'jazz')).toBe(false)
    expect(n('br>=128', 'br>=64')).toBe(false)
    expect(n('br>=128', 'jazz')).toBe(false)
    expect(n('https', 'geo')).toBe(false)
    expect(n('hls', '-hls')).toBe(false)
    expect(n('hls', 'jazz')).toBe(false)
    expect(n('lang:german', 'lang:english')).toBe(false)
    expect(n('country:germany', 'jazz')).toBe(false)
  })
})

describe('runSearch', () => {
  it('empty query: top-voted 500, updates the store; a plain count is not announced (the list header shows it)', async () => {
    api.topVoted.mockResolvedValue(DE)
    await runSearch('')
    expect(api.topVoted).toHaveBeenCalledWith(500, expect.any(AbortSignal))
    expect(results.value.map((s) => s.uuid)).toEqual(['d1', 'd2'])
    expect(search.value).toMatchObject({ query: '', status: 'done', total: 2 })
    expect(status.value).toBeNull()
    expect(lastQuery.value).toBe('')
  })

  it('fans out cc lists, merges, dedupes, filters, sorts by votes by default', async () => {
    api.searchStations.mockImplementation(async (p: { countrycode: string }) => (p.countrycode === 'DE' ? [...DE, AT[0]] : AT))
    await runSearch('jazz cc:DE,AT')
    expect(api.searchStations).toHaveBeenCalledTimes(2)
    expect(results.value.map((s) => s.uuid)).toEqual(['a1', 'd1', 'd2'])
    expect(lastQuery.value).toBe('jazz cc:DE,AT')
  })

  it('applies limit after sorting and reports the total', async () => {
    api.searchStations.mockResolvedValue([...DE, ...AT])
    await runSearch('jazz limit:2')
    expect(results.value.map((s) => s.uuid)).toEqual(['a1', 'd1'])
    expect(search.value.total).toBe(3)
  })

  it('pages through the directory: a full page offers more, loadMore asks the next offset and merges', async () => {
    api.topVoted.mockResolvedValue(DE)
    await runSearch('limit:2')
    expect(results.value).toHaveLength(2)
    expect(canLoadMore.value).toBe(true)
    api.searchStations.mockResolvedValue(AT)
    await loadMore()
    expect(api.searchStations).toHaveBeenCalledWith(expect.objectContaining({ order: 'votes', reverse: true, limit: 2, offset: 2 }), expect.any(AbortSignal))
    expect(results.value.map((s) => s.uuid)).toEqual(['a1', 'd1', 'd2'])
    expect(canLoadMore.value).toBe(false) // the page came back short: that was the last one
    // The same query again keeps both pages (from the cache).
    await runSearch('limit:2')
    expect(results.value).toHaveLength(3)
  })

  it('serves a repeat query from the cache with no network', async () => {
    api.searchStations.mockResolvedValue([...DE, ...AT])
    await runSearch('jazz')
    await runSearch('  JAZZ ')
    expect(api.searchStations).toHaveBeenCalledTimes(1)
    expect(results.value).toHaveLength(3)
  })

  it('narrows from the cache without network', async () => {
    api.searchStations.mockResolvedValue([...DE, ...AT])
    await runSearch('jazz')
    await runSearch('jazz cc:DE')
    expect(api.searchStations).toHaveBeenCalledTimes(1)
    expect(results.value.map((s) => s.uuid)).toEqual(['d1', 'd2'])
    await runSearch('jazz cc:DE #lounge br>=64 sort:name')
    expect(api.searchStations).toHaveBeenCalledTimes(1)
    expect(results.value.map((s) => s.uuid)).toEqual(['d2'])
  })

  it('does not narrow from a truncated fetch, and widening goes to the network', async () => {
    api.searchStations.mockResolvedValue([...DE, ...AT])
    await runSearch('jazz limit:3') // 3 rows back for limit 3: truncated
    await runSearch('jazz limit:3 cc:DE')
    expect(api.searchStations).toHaveBeenCalledTimes(2)
    api.searchStations.mockResolvedValue(DE)
    await runSearch('cc:DE')
    await runSearch('cc:DE,AT') // widening: two requests, one per country
    expect(api.searchStations).toHaveBeenCalledTimes(5)
  })

  it('refreshSearch bypasses the cache', async () => {
    api.searchStations.mockResolvedValue(DE)
    await runSearch('jazz')
    await refreshSearch()
    expect(api.searchStations).toHaveBeenCalledTimes(2)
  })

  it('fav searches Favorites with no network and keeps their order', async () => {
    favorites.value = [
      { station: mk({ uuid: 'f1', name: 'Zed', tags: ['jazz'], votes: 1 }), addedAt: 2 },
      { station: mk({ uuid: 'f2', name: 'Abe', tags: ['rock'], votes: 9 }), addedAt: 1 },
    ]
    await runSearch('fav')
    expect(results.value.map((s) => s.uuid)).toEqual(['f1', 'f2'])
    await runSearch('fav #jazz')
    expect(results.value.map((s) => s.uuid)).toEqual(['f1'])
    await runSearch('fav sort:name')
    expect(results.value.map((s) => s.uuid)).toEqual(['f2', 'f1'])
    expect(api.searchStations).not.toHaveBeenCalled()
    expect(api.topVoted).not.toHaveBeenCalled()
  })

  it('warns about unknown tokens in the status line', async () => {
    api.searchStations.mockResolvedValue(DE)
    await runSearch('jazz foo:bar')
    expect(status.value?.level).toBe('warn')
    expect(status.value?.text).toContain('foo:bar')
    expect(results.value).toHaveLength(2)
  })

  it('a failed search sets the error state and leaves results alone', async () => {
    api.searchStations.mockResolvedValueOnce(DE)
    await runSearch('cc:DE')
    api.searchStations.mockRejectedValue(new Error('HTTP 503'))
    await runSearch('lounge')
    expect(search.value).toMatchObject({ status: 'error', error: 'HTTP 503' })
    expect(status.value?.level).toBe('error')
    expect(results.value).toHaveLength(2)
  })

  it('a partial failure still shows what arrived, as a warning', async () => {
    api.searchStations.mockImplementation(async (p: { countrycode: string }) => {
      if (p.countrycode === 'AT') throw new Error('boom')
      return DE
    })
    await runSearch('cc:DE,AT')
    expect(search.value.status).toBe('done')
    expect(results.value).toHaveLength(2)
    expect(status.value?.level).toBe('warn')
  })

  it('aborts the previous in-flight search; the stale answer is ignored', async () => {
    let signal1: AbortSignal | undefined
    let release1!: (s: Station[]) => void
    api.searchStations.mockImplementationOnce((_p: unknown, sig: AbortSignal) => {
      signal1 = sig
      return new Promise<Station[]>((res) => (release1 = res))
    })
    const first = runSearch('jazz')
    api.searchStations.mockResolvedValueOnce([mk({ uuid: 'r1', name: 'Rock One', votes: 1 })])
    await runSearch('rock')
    expect(signal1?.aborted).toBe(true)
    release1(DE)
    await first
    expect(results.value.map((s) => s.uuid)).toEqual(['r1'])
    expect(search.value).toMatchObject({ query: 'rock', status: 'done' })
  })
})

describe('fuzzy fallback', () => {
  const GRITTY = mk({ uuid: 'g1', name: 'Gritty Rock Radio', countrycode: 'CA', votes: 20 })
  const GRITTY_US = mk({ uuid: 'g2', name: 'Gritty Rock Radio US', countrycode: 'US', votes: 90 })
  const OTHER = mk({ uuid: 'o1', name: 'Rock Antenne', countrycode: 'DE', votes: 500 })
  const all = [GRITTY, GRITTY_US, OTHER]
  /** Mimics the API: name= is a case-insensitive substring match, countrycode narrows. */
  const fake = (p: { name?: string; countrycode?: string }) =>
    Promise.resolve(all.filter((s) => (!p.name || s.name.toLowerCase().includes(p.name.toLowerCase())) && (!p.countrycode || s.countrycode === p.countrycode)))
  const names = () => results.value.map((s) => s.uuid)

  it('finds a typo through a whole-word request', async () => {
    api.searchStations.mockImplementation(fake)
    await runSearch('gritty tock radio')
    expect(names()).toEqual(['g2', 'g1'])
    expect(search.value).toMatchObject({ status: 'done', total: 2, fuzzy: true })
    expect(status.value?.level).toBe('info')
    expect(status.value?.text).toBe('No exact match for "gritty tock radio" · 2 close matches')
  })

  it('finds a missing letter through a 4-letter fragment', async () => {
    api.searchStations.mockImplementation(fake)
    await runSearch('gitty rock')
    // `gitty` and `gitt` match nothing; `itty` finds the Gritty Stations.
    const sent = api.searchStations.mock.calls.map((c) => c[0].name)
    expect(sent).toContain('itty')
    expect(names()).toEqual(['g2', 'g1'])
  })

  it('still applies the other filters', async () => {
    api.searchStations.mockImplementation(fake)
    await runSearch('gritty tock radio cc:CA')
    expect(names()).toEqual(['g1'])
    expect(api.searchStations.mock.calls.every((c) => c[0].countrycode === 'CA')).toBe(true)
    expect(status.value?.text).toBe('No exact match for "gritty tock radio cc:CA" · 1 close match')
  })

  it('applies client-only filters such as votes>= to the fuzzy pool', async () => {
    api.searchStations.mockImplementation(fake)
    await runSearch('gritty tock radio votes>=50')
    expect(names()).toEqual(['g2'])
  })

  it('an exact hit never triggers the fallback', async () => {
    api.searchStations.mockImplementation(fake)
    await runSearch('gritty rock radio')
    expect(api.searchStations).toHaveBeenCalledTimes(1)
    expect(search.value.fuzzy).toBeUndefined()
    expect(status.value?.text ?? '').not.toContain('No exact match')
  })

  it('a stop-word-only query makes no fallback requests', async () => {
    api.searchStations.mockResolvedValue([])
    await runSearch('radio')
    expect(api.searchStations).toHaveBeenCalledTimes(1)
    expect(status.value?.text).toMatch(/^No Stations found/)
    clearSearchCache()
    await runSearch('radio cc:XX')
    expect(api.searchStations).toHaveBeenCalledTimes(2)
  })

  it('keeps "No Stations found" when the fallback finds nothing', async () => {
    api.searchStations.mockResolvedValue([])
    await runSearch('qwertyuiop asdfghjkl')
    expect(results.value).toEqual([])
    expect(search.value.fuzzy).toBeUndefined()
    expect(status.value?.text).toMatch(/^No Stations found/)
  })

  it('caps the fallback at 8 requests of 150 Stations', async () => {
    api.searchStations.mockResolvedValue([])
    await runSearch('abcdefgh ijklmnop qrstuvwx yzabcdef')
    const fallback = api.searchStations.mock.calls.slice(1).map((c) => c[0])
    expect(fallback).toHaveLength(8)
    expect(fallback.every((p) => p.limit === 150 && p.order === 'votes')).toBe(true)
  })

  it('caches the fallback under its own key and never narrows from it', async () => {
    api.searchStations.mockImplementation(fake)
    await runSearch('gritty tock radio')
    const calls = api.searchStations.mock.calls.length
    await runSearch('gritty tock radio')
    expect(api.searchStations).toHaveBeenCalledTimes(calls)
    expect(names()).toEqual(['g2', 'g1'])
    expect(status.value?.text).toContain('No exact match')
    // A longer query must not be answered locally from the fuzzy pool.
    await runSearch('gritty tock radio us')
    expect(api.searchStations.mock.calls.length).toBeGreaterThan(calls)
  })

  it('does not run for fav:', async () => {
    favorites.value = [{ station: mk({ uuid: 'f1', name: 'Zed' }), addedAt: 1 }]
    await runSearch('fav zzz')
    expect(api.searchStations).not.toHaveBeenCalled()
    expect(results.value).toEqual([])
  })
})

describe('Stations per page (Settings)', () => {
  it('a search without limit: uses the setting; its own limit: wins', async () => {
    const { searchQueryOf } = await import('./run')
    const { settings } = await import('../core/store')
    const was = settings.peek().pageSize
    settings.value = { ...settings.peek(), pageSize: 1000 }
    expect(searchQueryOf('#rock').limit).toBe(1000)
    expect(searchQueryOf('#rock limit:50').limit).toBe(50)
    settings.value = { ...settings.peek(), pageSize: was }
    expect(searchQueryOf('#rock').limit).toBe(500)
  })
})
