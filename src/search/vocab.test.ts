import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetApiState } from '../api/client'
import { VOCAB_KEY, ensureVocab, resetVocab, vocab } from './vocab'
import { VOCAB_TTL_MS } from './suggest'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let fetchMock: ReturnType<typeof vi.fn>
const urls = () => fetchMock.mock.calls.map((c) => String(c[0]))

function serve(over: Record<string, () => Response> = {}) {
  fetchMock.mockImplementation(async (url: string) => {
    if (url.startsWith('https://all.api')) return json([{ name: 'x1.api.radio-browser.info' }])
    for (const [part, h] of Object.entries(over)) if (url.includes(part)) return h()
    if (url.includes('/json/tags')) return json([{ name: 'Jazz', stationcount: 1423 }, { name: 'rock', stationcount: 3000 }, { name: 'jazz', stationcount: 5 }, { name: '', stationcount: 9 }])
    if (url.includes('/json/countries')) return json([{ name: 'Germany', iso_3166_1: 'DE', stationcount: 6642 }, { name: 'Nowhere', iso_3166_1: '', stationcount: 1 }])
    if (url.includes('/json/languages')) return json([{ name: 'German', stationcount: 5000 }])
    if (url.includes('/json/codecs')) return json([{ name: 'MP3', stationcount: 20000 }])
    throw new TypeError(`unrouted ${url}`)
  })
}

beforeEach(() => {
  resetApiState()
  resetVocab()
  localStorage.clear()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('autocomplete vocabulary', () => {
  it('fetches tags, countries, languages and codecs once, with the documented queries', async () => {
    serve()
    await ensureVocab()
    await ensureVocab()
    const u = urls().filter((x) => x.includes('/json/'))
    expect(u.filter((x) => x.includes('/json/tags'))).toHaveLength(1)
    expect(u.find((x) => x.includes('/json/tags'))).toContain('order=stationcount&reverse=true&hidebroken=true&limit=500')
    for (const p of ['/json/countries', '/json/languages', '/json/codecs']) expect(u.filter((x) => x.includes(p))).toHaveLength(1)
    expect(vocab.value.tags.map((t) => [t.value, t.count])).toEqual([['jazz', 1423], ['rock', 3000]])
    expect(vocab.value.countries).toEqual([{ value: 'DE', label: 'Germany', count: 6642 }])
    expect(vocab.value.languages[0]!.value).toBe('german')
    expect(vocab.value.codecs[0]!.value).toBe('mp3')
  })

  it('caches it in localStorage for 24 h: a new session within a day does not fetch', async () => {
    serve()
    let now = 1_000_000
    await ensureVocab(() => now)
    expect(localStorage.getItem(VOCAB_KEY)).toBeTruthy()
    const calls = fetchMock.mock.calls.length
    resetVocab()
    now += VOCAB_TTL_MS - 1000
    await ensureVocab(() => now)
    expect(fetchMock.mock.calls.length).toBe(calls)
    expect(vocab.value.tags).toHaveLength(2)
    // a day and a bit later: fetched again
    resetVocab()
    now += 2000
    await ensureVocab(() => now)
    expect(fetchMock.mock.calls.length).toBeGreaterThan(calls)
  })

  it('offline: stays empty and tries again on the next focus', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'))
    await ensureVocab()
    expect(vocab.value.tags).toEqual([])
    expect(localStorage.getItem(VOCAB_KEY)).toBeNull()
    resetApiState()
    serve()
    await ensureVocab()
    expect(vocab.value.tags.length).toBeGreaterThan(0)
  })

  it('a partial answer is used but not cached', async () => {
    serve({ '/json/languages': () => json({}, 404) })
    await ensureVocab()
    expect(vocab.value.tags.length).toBeGreaterThan(0)
    expect(vocab.value.languages).toEqual([])
    expect(localStorage.getItem(VOCAB_KEY)).toBeNull()
  })
})
