import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiHost, countClick, resetApiState, searchStations, stationsByUuid, vote } from './client'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const st = (uuid: string) => ({ stationuuid: uuid, name: uuid, url_resolved: `https://x/${uuid}` })

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  resetApiState()
  localStorage.clear()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

function route(handlers: Record<string, (url: string, init?: RequestInit) => Response | Promise<Response>>) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    for (const [prefix, h] of Object.entries(handlers)) if (url.startsWith(prefix)) return h(url, init)
    throw new TypeError(`unrouted ${url}`)
  })
}

describe('discovery and failover', () => {
  it('uses discovered hosts, then built-ins', async () => {
    route({
      'https://all.api.radio-browser.info/json/servers': () => json([{ name: 'x1.api.radio-browser.info' }, { name: 'x1.api.radio-browser.info' }, { name: 'bad host!' }]),
      'https://x1.api.radio-browser.info/json/stations/search': () => json([st('a')]),
    })
    const out = await searchStations({ limit: 5 })
    expect(out.map((s) => s.uuid)).toEqual(['a'])
    expect(apiHost()).toBe('x1.api.radio-browser.info')
  })

  it('falls back to the built-in list when discovery fails', async () => {
    route({
      'https://all.api': () => json({}, 500),
      'https://de1.api.radio-browser.info/json/stations/search': () => json([st('a')]),
      'https://de2.api.radio-browser.info/json/stations/search': () => json([st('a')]),
    })
    await searchStations({})
    expect(['de1.api.radio-browser.info', 'de2.api.radio-browser.info']).toContain(apiHost())
  })

  it('reaches the one working built-in host when discovery and two built-ins answer 503', async () => {
    route({
      'https://all.api': () => json({}, 503),
      'https://de1.': () => json({}, 503),
      'https://de2.': () => json({}, 503),
      'https://fi1.api.radio-browser.info/json/stations/search': () => json([st('f')]),
    })
    const out = await searchStations({})
    expect(out.map((s) => s.uuid)).toEqual(['f'])
    expect(apiHost()).toBe('fi1.api.radio-browser.info')
  })

  it('fails over on a 5xx and keeps going with the working host', async () => {
    route({
      'https://all.api': () => json([{ name: 'bad1.api.radio-browser.info' }, { name: 'good1.api.radio-browser.info' }]),
      'https://bad1.': () => json({}, 503),
      'https://good1.': () => json([st('z')]),
    })
    // Whatever the shuffle picked first, the search must succeed on good1.
    const out = await searchStations({})
    expect(out.map((s) => s.uuid)).toEqual(['z'])
    expect(apiHost()).toBe('good1.api.radio-browser.info')
  })

  it('does not fail over on a 4xx', async () => {
    route({
      'https://all.api': () => json([{ name: 'a1.api.radio-browser.info' }]),
      'https://a1.': () => json({}, 404),
    })
    await expect(searchStations({})).rejects.toThrow('HTTP 404')
  })

  it('rejects with the abort reason when the signal is aborted', async () => {
    route({ 'https://all.api': () => json([{ name: 'a1.api.radio-browser.info' }]) })
    const ctrl = new AbortController()
    ctrl.abort()
    await expect(searchStations({}, ctrl.signal)).rejects.toBeTruthy()
  })
})

describe('request building', () => {
  it('sends hidebroken and the mapped params; random gets a nonce', async () => {
    route({
      'https://all.api': () => json([{ name: 'a1.api.radio-browser.info' }]),
      'https://a1.': () => json([]),
    })
    await searchStations({ name: 'jazz fm', tagList: ['jazz', 'lounge'], tagExact: true, countrycode: 'DE', bitrateMin: 128, is_https: true, order: 'random', limit: 50 })
    const url = new URL(fetchMock.mock.calls.at(-1)![0] as string)
    const p = url.searchParams
    expect(url.pathname).toBe('/json/stations/search')
    expect(p.get('hidebroken')).toBe('true')
    expect(p.get('name')).toBe('jazz fm')
    expect(p.get('tagList')).toBe('jazz,lounge')
    expect(p.get('tagExact')).toBe('true')
    expect(p.get('countrycode')).toBe('DE')
    expect(p.get('bitrateMin')).toBe('128')
    expect(p.get('is_https')).toBe('true')
    expect(p.get('order')).toBe('random')
    expect(p.get('_')).toMatch(/^\d+$/)
    expect(p.get('limit')).toBe('50')
  })

  it('stationsByUuid posts form data in chunks and keeps request order', async () => {
    route({
      'https://all.api': () => json([{ name: 'a1.api.radio-browser.info' }]),
      'https://a1.': (_u, init) => {
        const ids = new URLSearchParams(String(init!.body)).get('uuids')!.split(',')
        return json(ids.filter((i) => i !== 'gone').map(st).reverse())
      },
    })
    const ids = Array.from({ length: 60 }, (_, i) => `id${i}`)
    ids.splice(3, 0, 'gone')
    const out = await stationsByUuid(ids)
    expect(out).toHaveLength(60)
    expect(out.map((s) => s.uuid)).toEqual(ids.filter((i) => i !== 'gone'))
    const posts = fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'POST')
    expect(posts).toHaveLength(2)
  })
})

describe('click and vote', () => {
  it('counts a click once per Station per local day', async () => {
    route({
      'https://all.api': () => json([{ name: 'a1.api.radio-browser.info' }]),
      'https://a1.': () => json({ ok: true }),
    })
    countClick('u1')
    countClick('u1')
    countClick('u2')
    await vi.waitFor(() => expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/json/url/')).length).toBe(2))
    const stored = JSON.parse(localStorage.getItem('mr:v1:clicks')!)
    expect(stored.uuids.sort()).toEqual(['u1', 'u2'])
    countClick('u1')
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/json/url/u1')).length).toBe(1)
  })

  it('a stale day resets the click log', async () => {
    localStorage.setItem('mr:v1:clicks', JSON.stringify({ day: '2000-01-01', uuids: ['u1'] }))
    route({
      'https://all.api': () => json([{ name: 'a1.api.radio-browser.info' }]),
      'https://a1.': () => json({ ok: true }),
    })
    countClick('u1')
    await vi.waitFor(() => expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/json/url/u1'))).toBe(true))
  })

  it('vote resolves true only when accepted', async () => {
    route({
      'https://all.api': () => json([{ name: 'a1.api.radio-browser.info' }]),
      'https://a1.api.radio-browser.info/json/vote/yes': () => json({ ok: true }),
      'https://a1.api.radio-browser.info/json/vote/no': () => json({ ok: false, message: 'too soon' }),
    })
    expect(await vote('yes')).toBe(true)
    expect(await vote('no')).toBe(false)
  })
})

describe('L5: play counting can be switched off', () => {
  it('sends no click when "Count plays at Radio Browser" is off', async () => {
    const { settings, DEFAULT_SETTINGS } = await import('../core/store')
    route({
      'https://all.api': () => json([{ name: 'a1.api.radio-browser.info' }]),
      'https://a1.': () => json({ ok: true }),
    })
    settings.value = { ...DEFAULT_SETTINGS, countPlays: false }
    fetchMock.mockClear()
    countClick('off1')
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/json/url/off1'))).toBe(false)
    expect(localStorage.getItem('mr:v1:clicks')).toBeNull()
    settings.value = { ...DEFAULT_SETTINGS }
  })
})
