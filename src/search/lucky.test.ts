// "I'm feeling lucky": the pure selection (music filter, bitrate and geo, avoid list), the request built from a query, and
// the fetch wrapper with its 128 kbps retry. Never touches the network: `search` is injected, or `fetch` is stubbed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Station } from '../core/types'
import type { RBSearchParams } from '../api'
import { resetApiState } from '../api/client'
import {
  LUCKY_CODECS,
  LUCKY_FALLBACK_KBPS,
  LUCKY_LIMIT,
  LUCKY_MIN_KBPS,
  LUCKY_NOT_MUSIC,
  fetchLuckyPool,
  isLuckyCandidate,
  isMusic,
  luckyParams,
  luckyPool,
  pickLucky,
  pickLuckyCountry,
} from './lucky'

const st = (uuid: string, extra: Partial<Station> = {}): Station => ({
  uuid,
  name: `Station ${uuid}`,
  url: `https://${uuid}.example/s`,
  tags: ['jazz'],
  codec: 'MP3',
  bitrate: 256,
  votes: 50,
  geo: { lat: 52.5, lon: 13.4 },
  lastcheckok: true,
  ...extra,
})

describe('music filter', () => {
  it('names the words that are not music', () => {
    for (const w of ['talk', 'news', 'sport', 'sports', 'religion', 'religious', 'christian', 'islam', 'quran', 'bible', 'sermon', 'podcast', 'politics', 'comedy', 'education', 'weather', 'traffic', 'emergency', 'police', 'scanner', 'audiobook']) {
      expect(LUCKY_NOT_MUSIC).toContain(w)
    }
  })

  it('drops a Station whose tag has one of the words', () => {
    for (const w of LUCKY_NOT_MUSIC) expect(isMusic({ name: 'Radio One', tags: ['pop', w] }), w).toBe(false)
  })

  it('drops a Station whose name has one of the words, in any case', () => {
    for (const w of LUCKY_NOT_MUSIC) expect(isMusic({ name: `The ${w.toUpperCase()} Hour`, tags: ['pop'] }), w).toBe(false)
  })

  it('matches the start of a word: christian rock, newsradio, islamic', () => {
    expect(isMusic({ name: 'X', tags: ['christian rock'] })).toBe(false)
    expect(isMusic({ name: 'NewsRadio 24', tags: [] })).toBe(false)
    expect(isMusic({ name: 'X', tags: ['islamic'] })).toBe(false)
  })

  it('keeps music, and words that only contain one inside', () => {
    expect(isMusic({ name: 'Smooth Jazz FM', tags: ['jazz', 'lounge'] })).toBe(true)
    expect(isMusic({ name: 'Radio Paradise', tags: ['eclectic', 'rock'] })).toBe(true)
    expect(isMusic({ name: 'Backtalk', tags: ['hip hop'] })).toBe(true) // `talk` inside a word
    expect(isMusic({ name: 'X', tags: ['gospel'] })).toBe(true)
  })
})

describe('candidate filter', () => {
  it('accepts a good Station', () => {
    expect(isLuckyCandidate(st('a'), 192)).toBe(true)
  })

  it('needs real coordinates', () => {
    expect(isLuckyCandidate(st('a', { geo: undefined }), 192)).toBe(false)
    expect(isLuckyCandidate(st('a', { geo: { lat: NaN, lon: 1 } }), 192)).toBe(false)
  })

  it('needs a passing last check', () => {
    expect(isLuckyCandidate(st('a', { lastcheckok: false }), 192)).toBe(false)
    expect(isLuckyCandidate(st('a', { lastcheckok: undefined }), 192)).toBe(false)
  })

  it('needs the bitrate floor, 192 then 128', () => {
    expect(isLuckyCandidate(st('a', { bitrate: 191 }), 192)).toBe(false)
    expect(isLuckyCandidate(st('a', { bitrate: 192 }), 192)).toBe(true)
    expect(isLuckyCandidate(st('a', { bitrate: 128 }), 128)).toBe(true)
    expect(isLuckyCandidate(st('a', { bitrate: undefined }), 128)).toBe(false)
  })

  it('takes MP3, AAC, AAC+ and Ogg/Opus only, and no HLS', () => {
    for (const c of LUCKY_CODECS) expect(isLuckyCandidate(st('a', { codec: c.toLowerCase() }), 192), c).toBe(true)
    for (const c of ['UNKNOWN', 'FLAC', 'WMA', '']) expect(isLuckyCandidate(st('a', { codec: c }), 192), c).toBe(false)
    expect(isLuckyCandidate(st('a', { codec: undefined }), 192)).toBe(false)
    expect(isLuckyCandidate(st('a', { hls: true }), 192)).toBe(false)
  })

  it('needs 5 votes', () => {
    expect(isLuckyCandidate(st('a', { votes: 4 }), 192)).toBe(false)
    expect(isLuckyCandidate(st('a', { votes: 5 }), 192)).toBe(true)
    expect(isLuckyCandidate(st('a', { votes: undefined }), 192)).toBe(false)
  })

  it('needs music', () => {
    expect(isLuckyCandidate(st('a', { tags: ['news'] }), 192)).toBe(false)
  })
})

describe('pool and pick', () => {
  it('avoids the playing Station and the recent picks, and dedupes', () => {
    const list = [st('playing'), st('r1'), st('r2'), st('ok'), st('ok'), st('ok2')]
    const pool = luckyPool(list, 192, new Set(['playing', 'r1', 'r2']))
    expect(pool.map((s) => s.uuid)).toEqual(['ok', 'ok2'])
  })

  it('keeps only candidates', () => {
    const pool = luckyPool([st('a'), st('b', { bitrate: 64 }), st('c', { geo: undefined }), st('d', { tags: ['talk'] })], 192)
    expect(pool.map((s) => s.uuid)).toEqual(['a'])
  })

  it('picks by the random number, and null from an empty pool', () => {
    const pool = [st('a'), st('b'), st('c')]
    expect(pickLucky(pool, () => 0)?.uuid).toBe('a')
    expect(pickLucky(pool, () => 0.5)?.uuid).toBe('b')
    expect(pickLucky(pool, () => 0.999)?.uuid).toBe('c')
    expect(pickLucky([], () => 0.3)).toBeNull()
  })
})

describe('request built from a query', () => {
  it('an empty query is global: random, geo, 192 kbps, 60 rows, no filters', () => {
    const p = luckyParams('')
    expect(p).toMatchObject({ order: 'random', has_geo_info: true, bitrateMin: LUCKY_MIN_KBPS, limit: LUCKY_LIMIT })
    expect(p.tagList).toBeUndefined()
    expect(p.countrycode).toBeUndefined()
    expect(p.country).toBeUndefined()
    expect(p.language).toBeUndefined()
    expect(p.name).toBeUndefined()
  })

  it('applies a #genre exactly; several genres mean any of them, so one is drawn', () => {
    expect(luckyParams('#jazz')).toMatchObject({ tagList: ['jazz'], tagExact: true })
    expect(luckyParams('#jazz #lounge', undefined, () => 0).tagList).toEqual(['jazz'])
    expect(luckyParams('#jazz #lounge', undefined, () => 0.99).tagList).toEqual(['lounge'])
  })

  it('takes free words as a genre tag: :lucky jazz', () => {
    const p = luckyParams('jazz')
    expect(p.tagList).toEqual(['jazz'])
    expect(p.tagExact).toBe(false)
    expect(p.name).toBeUndefined()
  })

  it('keeps free words as a name next to explicit tags', () => {
    const p = luckyParams('#rock radio')
    expect(p.tagList).toEqual(['rock'])
    expect(p.name).toBe('radio')
  })

  it('applies country, country code and language', () => {
    expect(luckyParams('cc:DE')).toMatchObject({ countrycode: 'DE' })
    expect(luckyParams('country:"united kingdom"')).toMatchObject({ country: 'united kingdom', countryExact: true })
    expect(luckyParams('lang:german')).toMatchObject({ language: 'german' })
  })

  it('picks one of a list at random', () => {
    expect(luckyParams('cc:DE,AT,CH', 192, () => 0).countrycode).toBe('DE')
    expect(luckyParams('cc:DE,AT,CH', 192, () => 0.99).countrycode).toBe('CH')
  })

  it('a higher bitrate in the query wins; a lower one does not', () => {
    expect(luckyParams('br>=256').bitrateMin).toBe(256)
    expect(luckyParams('br>=64').bitrateMin).toBe(192)
    expect(luckyParams('jazz', 128).bitrateMin).toBe(128)
  })

  it('ignores sort and limit tokens, and near:', () => {
    const p = luckyParams('jazz sort:name limit:5 near:Berlin')
    expect(p.order).toBe('random')
    expect(p.limit).toBe(LUCKY_LIMIT)
    expect(p.geo_lat).toBeUndefined()
  })
})

describe('fetch wrapper', () => {
  const calls: RBSearchParams[] = []
  const answers = (...lists: Station[][]) => {
    calls.length = 0
    let n = 0
    return async (p: RBSearchParams) => {
      calls.push(p)
      return lists[Math.min(n++, lists.length - 1)]!
    }
  }

  it('asks for 192 first and stops when something qualifies', async () => {
    const r = await fetchLuckyPool('', new Set(), undefined, { search: answers([st('a')]) })
    expect(r.pool.map((s) => s.uuid)).toEqual(['a'])
    expect(r.minKbps).toBe(192)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.bitrateMin).toBe(192)
  })

  it('retries once at 128 when nothing survives at 192', async () => {
    const r = await fetchLuckyPool('', new Set(), undefined, { search: answers([st('low', { bitrate: 150 })], [st('low', { bitrate: 150 })]) })
    expect(calls.map((c) => c.bitrateMin)).toEqual([192, LUCKY_FALLBACK_KBPS])
    expect(r.minKbps).toBe(128)
    expect(r.pool.map((s) => s.uuid)).toEqual(['low'])
  })

  it('an empty pool after both tries means none found, and asks no third time', async () => {
    const r = await fetchLuckyPool('', new Set(), undefined, { search: answers([], [st('x', { tags: ['news'] })]) })
    expect(r.pool).toEqual([])
    expect(calls).toHaveLength(2)
  })

  it('applies the avoid list before deciding to retry', async () => {
    const r = await fetchLuckyPool('', new Set(['a']), undefined, { search: answers([st('a')], [st('b', { bitrate: 130 })]) })
    expect(r.pool.map((s) => s.uuid)).toEqual(['b'])
  })

  it('does not retry below a bitrate floor the query set', async () => {
    await fetchLuckyPool('br>=256', new Set(), undefined, { search: answers([]) })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.bitrateMin).toBe(256)
  })

  it('passes the abort signal on', async () => {
    const ctrl = new AbortController()
    const seen: Array<AbortSignal | undefined> = []
    await fetchLuckyPool('', new Set(), ctrl.signal, { search: async (_p, s) => (seen.push(s), []) })
    expect(seen[0]).toBe(ctrl.signal)
  })
})

describe('over the real client, with fetch stubbed', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    resetApiState()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('sends order=random, hidebroken, has_geo_info, bitrateMin=192, limit=60 and the query tag', async () => {
    const urls: string[] = []
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/json/servers')) return new Response('[]')
      urls.push(url)
      return new Response(JSON.stringify([{ stationuuid: 'u1', name: 'Jazz', url_resolved: 'https://x/1', codec: 'MP3', bitrate: 256, votes: 9, lastcheckok: 1, geo_lat: 1, geo_long: 2, tags: 'jazz' }]))
    })
    const r = await fetchLuckyPool('#jazz cc:DE')
    expect(r.pool.map((s) => s.uuid)).toEqual(['u1'])
    expect(urls).toHaveLength(1)
    const u = new URL(urls[0]!)
    expect(u.pathname).toBe('/json/stations/search')
    const q = u.searchParams
    expect(q.get('order')).toBe('random')
    expect(q.get('hidebroken')).toBe('true')
    expect(q.get('has_geo_info')).toBe('true')
    expect(q.get('bitrateMin')).toBe('192')
    expect(q.get('limit')).toBe('60')
    expect(q.get('tagList')).toBe('jazz')
    expect(q.get('countrycode')).toBe('DE')
    expect(q.get('_')).toBeTruthy() // the nonce: random is cached upstream
  })
})

describe('lucky draws a country first, so picks spread over the world', () => {
  const COUNTRIES = [
    { value: 'DE', count: 6000 },
    { value: 'US', count: 7000 },
    { value: 'KE', count: 100 },
    { value: 'TV', count: 3 }, // too small: never drawn
  ]

  it('pickLuckyCountry weighs by √count and skips tiny countries', () => {
    const total = Math.sqrt(6000) + Math.sqrt(7000) + Math.sqrt(100)
    expect(pickLuckyCountry(COUNTRIES, () => 0)).toBe('DE')
    expect(pickLuckyCountry(COUNTRIES, () => (total - 1) / total)).toBe('KE')
    expect(pickLuckyCountry([{ value: 'TV', count: 3 }], () => 0.5)).toBeNull()
    expect(pickLuckyCountry([], () => 0.5)).toBeNull()
  })

  it('asks the drawn country first, and falls back to the whole directory when it has nothing', async () => {
    const calls: RBSearchParams[] = []
    const search = async (p: RBSearchParams) => {
      calls.push(p)
      return []
    }
    await fetchLuckyPool('', new Set(), undefined, { search, rand: () => 0.999, countries: COUNTRIES })
    expect(calls[0]!.countrycode).toBe('KE')
    expect(calls.at(-1)!.countrycode).toBeUndefined()
  })

  it('a country in the query wins: no draw', async () => {
    const calls: RBSearchParams[] = []
    const search = async (p: RBSearchParams) => {
      calls.push(p)
      return []
    }
    await fetchLuckyPool('cc:JP', new Set(), undefined, { search, rand: () => 0, countries: COUNTRIES })
    expect(calls.every((c) => c.countrycode === 'JP')).toBe(true)
  })
})
