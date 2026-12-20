import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  API_SERVER_KEY,
  AUTO_CHOICE,
  apiServer,
  buildHostList,
  parseApiServer,
  parseCustomUrl,
  pickerValues,
  setApiServer,
  setCustomApiServer,
  stepApiChoice,
} from './server'
import { apiHost, resetApiState, searchStations } from './client'

const FALLBACK = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info']
const FOUND = ['a.api.radio-browser.info', 'b.api.radio-browser.info']

describe('custom URL', () => {
  it('accepts https and keeps only the host', () => {
    expect(parseCustomUrl('https://My.Mirror.example')).toBe('my.mirror.example')
    expect(parseCustomUrl('https://mirror.example:8443/json/x?y=1#z')).toBe('mirror.example:8443')
    expect(parseCustomUrl('mirror.example')).toBe('mirror.example')
  })
  it('rejects http, credentials, other schemes and junk', () => {
    expect(parseCustomUrl('http://mirror.example')).toBeNull()
    expect(parseCustomUrl('https://user:pw@mirror.example')).toBeNull()
    expect(parseCustomUrl('ftp://mirror.example')).toBeNull()
    expect(parseCustomUrl('javascript:alert(1)')).toBeNull()
    expect(parseCustomUrl('')).toBeNull()
    expect(parseCustomUrl('https://')).toBeNull()
  })
})

describe('parseApiServer', () => {
  it('reads valid stored choices', () => {
    expect(parseApiServer({ mode: 'pick', host: 'A.api.radio-browser.info' })).toEqual({ mode: 'pick', host: 'a.api.radio-browser.info' })
    expect(parseApiServer({ mode: 'custom', host: 'mirror.example:8443' })).toEqual({ mode: 'custom', host: 'mirror.example:8443' })
  })
  it('falls back to auto for anything unusable', () => {
    for (const bad of [null, 42, 'x', {}, { mode: 'pick' }, { mode: 'pick', host: 'bad host!' }, { mode: 'custom', host: 'http://x.example' }, { mode: 'nope', host: 'a.example' }]) {
      expect(parseApiServer(bad)).toEqual(AUTO_CHOICE)
    }
  })
})

describe('buildHostList', () => {
  it('auto: discovered first (the mirrors whose votes agree before the others), then the built-ins, no duplicates', () => {
    expect(buildHostList(AUTO_CHOICE, [...FOUND, FALLBACK[0]!], FALLBACK)).toEqual([FALLBACK[0]!, ...FOUND, FALLBACK[1]!])
  })
  it('auto: fi1 counts its own votes, so de1 and de2 serve first and fi1 only fails over (user, 2026-12-20)', () => {
    const fi1 = 'fi1.api.radio-browser.info'
    for (let i = 0; i < 20; i++) {
      const order = buildHostList(AUTO_CHOICE, [fi1, 'de1.api.radio-browser.info'], [...FALLBACK, fi1], (a) => (Math.random() < 0.5 ? a : [...a].reverse()))
      expect(order[0]).toBe('de1.api.radio-browser.info')
      expect(order.indexOf(fi1)).toBeGreaterThan(0)
    }
  })
  it('auto with nothing discovered uses the built-ins', () => {
    expect(buildHostList(AUTO_CHOICE, [], FALLBACK)).toEqual(FALLBACK)
  })
  it('pick: the mirror first, the rest as failover', () => {
    expect(buildHostList({ mode: 'pick', host: 'b.api.radio-browser.info' }, FOUND, FALLBACK)).toEqual(['b.api.radio-browser.info', 'a.api.radio-browser.info', ...FALLBACK])
  })
  it('custom: that host alone', () => {
    expect(buildHostList({ mode: 'custom', host: 'mirror.example' }, FOUND, FALLBACK)).toEqual(['mirror.example'])
  })
})

describe('picker', () => {
  it('lists auto and the mirrors', () => {
    expect(pickerValues(FOUND, AUTO_CHOICE)).toEqual(['auto', ...FOUND])
    expect(pickerValues(FOUND, { mode: 'pick', host: 'gone.example.org' })).toEqual(['auto', ...FOUND, 'gone.example.org'])
  })
  it('steps and wraps', () => {
    expect(stepApiChoice(AUTO_CHOICE, FOUND, 1)).toEqual({ mode: 'pick', host: FOUND[0] })
    expect(stepApiChoice({ mode: 'pick', host: FOUND[1]! }, FOUND, 1)).toEqual(AUTO_CHOICE)
    expect(stepApiChoice(AUTO_CHOICE, FOUND, -1)).toEqual({ mode: 'pick', host: FOUND[1] })
    expect(stepApiChoice({ mode: 'custom', host: 'mirror.example' }, FOUND, 1)).toEqual({ mode: 'pick', host: FOUND[0] })
  })
})

describe('persistence', () => {
  beforeEach(() => {
    localStorage.clear()
    setApiServer(AUTO_CHOICE)
  })
  it('stores a choice under mr:v1:api-server and clears it for auto', () => {
    setApiServer({ mode: 'pick', host: 'a.api.radio-browser.info' })
    expect(JSON.parse(localStorage.getItem(API_SERVER_KEY)!)).toEqual({ mode: 'pick', host: 'a.api.radio-browser.info' })
    setApiServer(AUTO_CHOICE)
    expect(localStorage.getItem(API_SERVER_KEY)).toBeNull()
  })
  it('setCustomApiServer validates and empty text means auto', () => {
    expect(setCustomApiServer('http://nope.example')).toBe(false)
    expect(apiServer.value).toEqual(AUTO_CHOICE)
    expect(setCustomApiServer('https://mirror.example')).toBe(true)
    expect(apiServer.value).toEqual({ mode: 'custom', host: 'mirror.example' })
    expect(setCustomApiServer('  ')).toBe(true)
    expect(apiServer.value).toEqual(AUTO_CHOICE)
  })
})

describe('applied without a reload', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } })
  beforeEach(() => {
    resetApiState()
    localStorage.clear()
    setApiServer(AUTO_CHOICE)
    fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith('https://all.api')) return json([{ name: 'a.api.radio-browser.info' }, { name: 'b.api.radio-browser.info' }])
      return json([{ stationuuid: 'u', name: 'n', url_resolved: 'https://x/s' }])
    })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    setApiServer(AUTO_CHOICE)
  })

  it('a picked mirror serves the next request, a custom URL skips discovery, auto comes back', async () => {
    await searchStations({})
    setApiServer({ mode: 'pick', host: 'b.api.radio-browser.info' })
    await searchStations({})
    expect(apiHost()).toBe('b.api.radio-browser.info')
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('https://b.api.radio-browser.info/json/stations/search')

    fetchMock.mockClear()
    setApiServer({ mode: 'custom', host: 'mirror.example' })
    await searchStations({})
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringContaining('https://mirror.example/json/stations/search')])
    expect(apiHost()).toBe('mirror.example')

    setApiServer(AUTO_CHOICE)
    await searchStations({})
    expect(['a.api.radio-browser.info', 'b.api.radio-browser.info']).toContain(apiHost())
  })
})
