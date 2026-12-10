// The resolver: ICY first, then the provider API; polling, backoff, stop, and the title keeper. Mocked fetch only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logEntries } from '../../core/log'
import { startNowPlaying, POLL_MS, BACKOFF_MAX_MS, backoffMs, forgetFailures, PLAN_FAIL_TTL_MS } from './index'
import { startProviders, type EventSourceLike } from './providers'
import { createTitleKeeper } from '../titlekeeper'
import { icecastAnon, radiojarAthens } from './fixtures'

const RJ = 'http://n12.radiojar.com/e206r95qsp8uv'
const RJ_API = 'https://www.radiojar.com/api/stations/e206r95qsp8uv/now_playing/'
const st = { uuid: 'u1', name: 'Athens Free Radio' }

let calls: Array<{ url: string; icy: boolean; init?: RequestInit }>
let handler: (url: string) => Response | Promise<Response>

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  vi.useFakeTimers()
  forgetFailures()
  logEntries.value = []
  calls = []
  handler = (url) => (url === RJ_API ? json(radiojarAthens) : new Response('nope', { status: 404 }))
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const icy = new Headers(init?.headers).get('Icy-MetaData') === '1'
    calls.push({ url: String(url), icy, init })
    if (icy) throw new TypeError('Failed to fetch') // the preflight fails: radiojar answers OPTIONS with 400
    return handler(String(url))
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const settle = () => vi.advanceTimersByTimeAsync(0)
const providerCalls = () => calls.filter((c) => !c.icy)

describe('order of attempts', () => {
  it('ICY blocked: the provider API answers, and the call carries no credentials and no referrer', async () => {
    const titles: Array<[string, string, string | undefined]> = []
    const stop = startNowPlaying({ station: st, urls: [RJ], icy: true, onTitle: (t, s, th) => titles.push([t, s, th]) })
    await settle()
    expect(calls[0]!.icy).toBe(true) // ICY was tried first
    expect(providerCalls().map((c) => c.url)).toEqual([RJ_API])
    expect(titles).toEqual([['Disturbed - The sound of silence', 'radiojar', undefined]])
    const init = providerCalls()[0]!.init!
    expect(init.credentials).toBe('omit')
    expect(init.referrerPolicy).toBe('no-referrer')
    expect(logEntries.value.some((e) => e.text.includes('ICY titles unavailable'))).toBe(true)
    stop()
  })

  it('ICY works: no provider call, ever', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const icy = new Headers(init?.headers).get('Icy-MetaData') === '1'
      calls.push({ url: String(url), icy, init })
      if (!icy) return json(radiojarAthens)
      const body = new TextEncoder().encode("StreamTitle='Artist - Song';")
      const meta = new Uint8Array(64 + 1 + Math.ceil(body.length / 16) * 16)
      meta[64] = Math.ceil(body.length / 16)
      meta.set(body, 65)
      return new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(meta)
          },
        }),
        { headers: { 'icy-metaint': '64' } },
      )
    })
    const titles: string[][] = []
    const stop = startNowPlaying({ station: st, urls: [RJ], icy: true, onTitle: (t, s) => titles.push([t, s]) })
    await settle()
    await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    expect(titles).toEqual([['Artist - Song', 'icy']])
    expect(providerCalls()).toHaveLength(0)
    stop()
  })

  it('ICY not allowed (no CORS access, or known to carry no metadata): straight to the provider, no ICY request', async () => {
    const titles: string[][] = []
    const stop = startNowPlaying({ station: st, urls: [RJ], icy: false, onTitle: (t, s) => titles.push([t, s]) })
    await settle()
    expect(calls.some((c) => c.icy)).toBe(false)
    expect(titles).toEqual([['Disturbed - The sound of silence', 'radiojar']])
    stop()
  })

  it('the redirected URL works as well as the Station URL, one request for both', async () => {
    const stop = startNowPlaying({
      station: st,
      urls: ['http://n10.radiojar.com/e206r95qsp8uv?rj-ttl=5&rj-tok=AAAB', RJ],
      icy: false,
      onTitle: () => {},
    })
    await settle()
    expect(providerCalls().map((c) => c.url)).toEqual([RJ_API])
    stop()
  })
})

describe('polling', () => {
  it('polls every 20 s and reports each change', async () => {
    const seq = [
      { artist: 'A', title: 'One' },
      { artist: 'A', title: 'One' },
      { artist: 'B', title: 'Two' },
    ]
    let i = 0
    handler = () => json(seq[Math.min(i++, seq.length - 1)])
    const titles: string[] = []
    const stop = startNowPlaying({ station: st, urls: [RJ], icy: false, onTitle: (t) => titles.push(t) })
    await settle()
    expect(providerCalls()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(POLL_MS - 1)
    expect(providerCalls()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(providerCalls()).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(titles).toEqual(['A - One', 'A - One', 'B - Two']) // the keeper drops the repeat
    stop()
  })

  it('stops on a Station change or stop: no timer, no request', async () => {
    const stop = startNowPlaying({ station: st, urls: [RJ], icy: false, onTitle: () => {} })
    await settle()
    expect(providerCalls()).toHaveLength(1)
    stop()
    await vi.advanceTimersByTimeAsync(POLL_MS * 5)
    expect(providerCalls()).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stop during a request in flight reports nothing', async () => {
    let release!: () => void
    handler = () => new Promise<Response>((r) => (release = () => r(json(radiojarAthens))))
    const titles: string[] = []
    const stop = startNowPlaying({ station: st, urls: [RJ], icy: false, onTitle: (t) => titles.push(t) })
    await settle()
    stop()
    release()
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(titles).toEqual([])
  })

  it('errors back off: 40 s, 80 s, ... never more than 5 min; a good answer resets it', async () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(backoffMs)).toEqual([POLL_MS, 40_000, 80_000, 160_000, BACKOFF_MAX_MS, BACKOFF_MAX_MS, BACKOFF_MAX_MS])
    let ok = true
    handler = () => (ok ? json(radiojarAthens) : new Response('x', { status: 503 }))
    const stop = startNowPlaying({ station: st, urls: [RJ], icy: false, onTitle: () => {} })
    await settle()
    expect(providerCalls()).toHaveLength(1)
    ok = false
    await vi.advanceTimersByTimeAsync(POLL_MS) // fails: next in 40 s
    expect(providerCalls()).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(39_000)
    expect(providerCalls()).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1_000) // fails: next in 80 s
    expect(providerCalls()).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(79_000)
    expect(providerCalls()).toHaveLength(3)
    ok = true
    await vi.advanceTimersByTimeAsync(1_000) // answers: back to 20 s
    expect(providerCalls()).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(providerCalls()).toHaveLength(5)
    stop()
  })

  it('a hanging answer is cut off after 8 s and counts as an error', async () => {
    handler = () => new Promise<Response>(() => {})
    const stop = startNowPlaying({ station: st, urls: [RJ], icy: false, onTitle: () => {} })
    await vi.advanceTimersByTimeAsync(8_001)
    expect(logEntries.value.some((e) => e.text.includes('radiojar did not answer'))).toBe(true)
    stop()
  })
})

describe('plans that do not answer', () => {
  it('Icecast is asked once per origin: the failure is remembered, not retried', async () => {
    handler = () => new Response('<html>not found</html>', { status: 404 })
    const url = 'https://radio.test/live.mp3'
    const stop = startProviders({ station: st, urls: [url], onTrack: () => {} })
    await settle()
    stop()
    expect(providerCalls().map((c) => c.url)).toEqual(['https://radio.test/status-json.xsl'])
    const again = startProviders({ station: st, urls: ['https://radio.test/other.mp3'], onTrack: () => {} })
    await settle()
    again()
    expect(providerCalls()).toHaveLength(1) // same origin: not asked again
    await vi.advanceTimersByTimeAsync(PLAN_FAIL_TTL_MS + 1000)
    const later = startProviders({ station: st, urls: [url], onTrack: () => {} })
    await settle()
    later()
    expect(providerCalls()).toHaveLength(2) // the memory expired
  })

  it('works on an Icecast server and reports the title with the source', async () => {
    handler = (u) => (u === 'https://icecast.anon.fm/status-json.xsl' ? json(icecastAnon) : new Response('', { status: 404 }))
    const got: Array<[string, string]> = []
    const stop = startProviders({ station: st, urls: ['https://icecast.anon.fm/radio-low.mp3'], onTrack: (t, s) => got.push([t.raw, s]) })
    await settle()
    stop()
    expect(got).toEqual([['Leo Moracchioli - Paparazzi', 'icecast']])
  })

  it('falls through to the next plan of the same Station (AzuraCast static file, then the live API)', async () => {
    handler = (u) => (u.endsWith('/api/nowplaying/retroko') ? json({ now_playing: { song: { artist: 'A', title: 'B' } } }) : new Response('', { status: 404 }))
    const got: string[] = []
    const stop = startProviders({ station: st, urls: ['https://radio.retroko.com/listen/retroko/radio.mp3'], onTrack: (t, s) => got.push(`${s}: ${t.raw}`) })
    await settle()
    stop()
    expect(providerCalls().map((c) => c.url)).toEqual([
      'https://radio.retroko.com/api/nowplaying_static/retroko.json',
      'https://radio.retroko.com/api/nowplaying/retroko',
    ])
    expect(got).toEqual(['azuracast: A - B'])
  })
})

describe('Zeno.fm feed (EventSource)', () => {
  class FakeES implements EventSourceLike {
    static all: FakeES[] = []
    closed = false
    fns: Record<string, Array<(e: { data?: unknown }) => void>> = {}
    constructor(public url: string) {
      FakeES.all.push(this)
    }
    addEventListener(type: string, fn: (e: { data?: unknown }) => void) {
      ;(this.fns[type] ??= []).push(fn)
    }
    emit(type: string, data?: unknown) {
      for (const f of this.fns[type] ?? []) f({ data })
    }
    close() {
      this.closed = true
    }
  }
  beforeEach(() => (FakeES.all = []))

  it('opens the feed, reports each message, no fetch, and closes it on stop', async () => {
    const got: Array<[string, string]> = []
    const stop = startNowPlaying({
      station: st,
      urls: ['http://stream.zeno.fm/dbstwo3dvhhtv'],
      icy: false,
      eventSource: FakeES,
      onTitle: (t, s) => got.push([t, s]),
    })
    await settle()
    const es = FakeES.all[0]!
    expect(es.url).toBe('https://api.zeno.fm/mounts/metadata/subscribe/dbstwo3dvhhtv')
    es.emit('message', JSON.stringify({ mount: 'dbstwo3dvhhtv', streamTitle: 'A - B' }))
    es.emit('message', 'not json')
    es.emit('message', JSON.stringify({ mount: 'dbstwo3dvhhtv', streamTitle: 'C - D' }))
    expect(got).toEqual([
      ['A - B', 'zeno'],
      ['C - D', 'zeno'],
    ])
    expect(calls).toHaveLength(0)
    expect(es.closed).toBe(false)
    stop()
    expect(es.closed).toBe(true)
    es.emit('message', JSON.stringify({ mount: 'x', streamTitle: 'late' }))
    expect(got).toHaveLength(2)
  })

  it('a feed that errors before its first message is closed and not tried again soon', async () => {
    const stop = startProviders({ station: st, urls: ['https://stream.zeno.fm/dbstwo3dvhhtv'], eventSource: FakeES, onTrack: () => {} })
    await settle()
    FakeES.all[0]!.emit('error')
    await settle()
    expect(FakeES.all[0]!.closed).toBe(true)
    stop()
    const again = startProviders({ station: st, urls: ['https://stream.zeno.fm/dbstwo3dvhhtv'], eventSource: FakeES, onTrack: () => {} })
    await settle()
    again()
    expect(FakeES.all).toHaveLength(1)
  })

  it('no EventSource in the environment: no plan answers, nothing breaks', async () => {
    const stop = startProviders({ station: st, urls: ['https://stream.zeno.fm/dbstwo3dvhhtv'], onTrack: () => {} })
    await settle()
    stop()
    expect(logEntries.value.some((e) => e.text.includes('no provider answered'))).toBe(true)
  })
})

describe('with the title keeper', () => {
  it('a known title stays through blank answers; a different one replaces it; the picture comes along', async () => {
    const seq: unknown[] = [
      { artist: 'A', title: 'One', thumb: 'https://img.test/1.jpg' },
      { artist: '', title: '', thumb: '' }, // between tracks
      { artist: 'B', title: 'Two', thumb: 'https://img.test/2.jpg' },
    ]
    let i = 0
    handler = () => json(seq[Math.min(i++, seq.length - 1)])
    let shown: string | undefined
    let thumb: string | undefined
    let pending: string | undefined
    const keeper = createTitleKeeper({
      current: () => shown,
      set: (f) => {
        shown = f.title
        thumb = pending
      },
      clear: () => (shown = undefined),
    })
    const stop = startNowPlaying({
      station: st,
      urls: [RJ],
      icy: false,
      onTitle: (t, _s, th) => {
        pending = th
        keeper.report(t)
      },
    })
    await settle()
    expect([shown, thumb]).toEqual(['A - One', 'https://img.test/1.jpg'])
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(shown).toBe('A - One') // the blank answer did not clear it
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect([shown, thumb]).toEqual(['B - Two', 'https://img.test/2.jpg'])
    stop()
    keeper.cancel()
  })
})
