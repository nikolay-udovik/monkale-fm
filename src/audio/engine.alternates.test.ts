// When every URL of a Station fails, the engine tries its other Radio Browser listings (spec §5), with fake audio and API.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ search: vi.fn(), clicks: [] as string[] }))
const fake = vi.hoisted(() => ({
  graph: {
    ctx: { state: 'running', currentTime: 0, resume: () => Promise.resolve(), suspend: () => Promise.resolve(), addEventListener() {} },
    volume: { gain: { setTargetAtTime() {} } },
  },
}))

vi.mock('./graph', async (orig) => {
  const real = await orig<typeof import('./graph')>()
  return { ...real, ensureGraph: () => fake.graph, getGraph: () => fake.graph }
})
vi.mock('./eq', () => ({ applyEqToGraph: () => {} }))
vi.mock('../api', () => ({ countClick: (u: string) => void api.clicks.push(u), searchStations: api.search }))

import { history, nowPlaying, settings, status } from '../core/store'
import { logEntries } from '../core/log'
import { elements } from './graph'
import { playStation, stop } from './engine'
import { clearAlternates, alternateFor } from './alternates'
import { ATTEMPT_TIMEOUT_MS, HTTPS_REFUSED_TEXT } from './ladder'
import type { Station } from '../core/types'

const mk = (over: Partial<Station> & { uuid: string; name: string; url: string }): Station => ({
  tags: [],
  countrycode: 'IL',
  codec: 'AAC+',
  bitrate: 64,
  lastcheckok: true,
  votes: 0,
  clickcount: 0,
  ...over,
})
const ORIG = mk({ uuid: 'orig', name: 'ECO99FM', url: 'https://eco-live.mediacast.co.il/99fm_aac' })
const GOOD = mk({ uuid: 'good', name: 'Eco 99fm', url: 'https://eco01.livecdn.biz/ecolive/99fm_aac/icecast.audio', votes: 3 })
const HTTP_ONLY = mk({ uuid: 'heb', name: 'אקו eco 99fm', url: 'http://99.mediacast.co.il/99fm_aac' })
const BAD = (id: string, votes: number) => mk({ uuid: id, name: 'Eco 99fm', url: `https://${id}.example/s`, votes })

/** Hosts whose streams play. Everything else errors like a refused stream (media error 4). */
let playable: string[]
let played: string[]
/** Hosts that stay silent (a slow server: no event, the attempt times out) on their first try, then play. */
let slowOnce: string[] = []

function fakeElement(el: HTMLAudioElement): void {
  let paused = true
  Object.defineProperty(el, 'paused', { configurable: true, get: () => paused })
  Object.defineProperty(el, 'readyState', { configurable: true, get: () => (paused ? 0 : 4) })
  Object.defineProperty(el, 'currentTime', { configurable: true, get: () => 0 })
  Object.defineProperty(el, 'error', { configurable: true, get: () => ({ code: 4 }) })
  Object.assign(el, {
    load() {},
    pause() {
      paused = true
    },
    play() {
      paused = false
      const src = el.src
      played.push(src)
      queueMicrotask(() => {
        const slow = slowOnce.find((h) => src.includes(h))
        if (slow) {
          slowOnce = slowOnce.filter((h) => h !== slow)
          return // silent: the attempt's timer ends it
        }
        if (playable.some((h) => src.includes(h))) el.dispatchEvent(new Event('playing'))
        else {
          paused = true
          el.dispatchEvent(new Event('error'))
        }
      })
      return Promise.resolve()
    },
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  settings.value = { ...settings.peek(), fetchTitles: false }
  logEntries.value = []
  history.value = []
  status.value = null
  clearAlternates()
  api.clicks.length = 0
  api.search.mockReset()
  api.search.mockImplementation(async () => [ORIG, GOOD, HTTP_ONLY])
  playable = []
  played = []
  fakeElement(elements().cors)
  fakeElement(elements().opaque)
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch')
  }) as typeof fetch
})

afterEach(() => {
  stop()
  vi.useRealTimers()
})

const settle = () => vi.advanceTimersByTimeAsync(0)
const hosts = () => [...new Set(played.map((u) => new URL(u).host))]

describe('another listing plays when the listed stream fails', () => {
  it('plays the alternate, keeps the chosen Station, says so in the status and the log', async () => {
    playable = ['eco01.livecdn.biz']
    await playStation(ORIG)
    await settle()
    const np = nowPlaying.value
    expect(np.state).toBe('playing')
    expect(np.station?.uuid).toBe('orig') // what the Listener chose
    expect(np.playingUrl).toBe(GOOD.url)
    expect(status.value?.text).toBe('ECO99FM: its listed stream failed · playing another listing (eco01.livecdn.biz)')
    expect(hosts()).toEqual(['eco-live.mediacast.co.il', 'eco01.livecdn.biz'])
    const line = logEntries.value.find((e) => e.text.includes('playing another listing'))
    expect(line?.text).toContain(ORIG.url)
    expect(line?.text).toContain(GOOD.url)
    // History and click count use the original uuid.
    expect(history.value.map((h) => h.station.uuid)).toEqual(['orig'])
    expect(api.clicks).toEqual(['orig'])
  })

  it('a Station that plays at once never asks Radio Browser', async () => {
    playable = ['eco-live.mediacast.co.il']
    await playStation(ORIG)
    await settle()
    expect(nowPlaying.value.state).toBe('playing')
    expect(api.search).not.toHaveBeenCalled()
    expect(JSON.stringify(status.value)).not.toContain('another listing')
  })

  it('the lookup asks the same country, and http-only and same-URL listings are not tried', async () => {
    playable = ['eco01.livecdn.biz']
    await playStation(ORIG)
    await settle()
    expect(api.search.mock.calls.every(([p]) => p.countrycode === 'IL')).toBe(true)
    expect(played.some((u) => u.includes('99.mediacast.co.il'))).toBe(false)
    expect(played.filter((u) => u.includes('eco-live.mediacast.co.il')).length).toBeGreaterThan(0)
  })

  it('tries alternates in order of votes, at most three, and stops at the first that plays', async () => {
    api.search.mockImplementation(async () => [BAD('a', 1), BAD('b', 9), BAD('c', 5), BAD('d', 0), GOOD])
    playable = ['c.example']
    await playStation(ORIG)
    await settle()
    expect(nowPlaying.value.playingUrl).toBe('https://c.example/s')
    // GOOD has 3 votes: order is b(9) c(5) GOOD(3); c plays second.
    expect(hosts()).toEqual(['eco-live.mediacast.co.il', 'b.example', 'c.example'])
  })

  it('all alternates failing: the final error has the clearer text and the count', async () => {
    api.search.mockImplementation(async () => [BAD('a', 3), BAD('b', 2), BAD('c', 1), BAD('d', 0)])
    await playStation(ORIG)
    await settle()
    const np = nowPlaying.value
    expect(np.state).toBe('error')
    expect(np.station?.uuid).toBe('orig')
    expect(np.error).toBe(`Could not play (1 URL tried): eco-live.mediacast.co.il opaque: ${HTTPS_REFUSED_TEXT} · 3 other listings tried too`)
    expect(hosts()).toEqual(['eco-live.mediacast.co.il', 'a.example', 'b.example', 'c.example']) // d is the fourth: not tried
    expect(status.value?.level).toBe('error')
  })

  it('no alternates found: the plain final error, no count', async () => {
    api.search.mockImplementation(async () => [ORIG, HTTP_ONLY])
    await playStation(ORIG)
    await settle()
    expect(nowPlaying.value.error).toBe(`Could not play (1 URL tried): eco-live.mediacast.co.il opaque: ${HTTPS_REFUSED_TEXT}`)
  })

  it('a failing lookup leaves the plain final error', async () => {
    api.search.mockImplementation(async () => {
      throw new Error('api down')
    })
    await playStation(ORIG)
    await settle()
    expect(nowPlaying.value.state).toBe('error')
    expect(nowPlaying.value.error).not.toContain('other listing')
  })
})

describe('session cache', () => {
  it('a replay starts with the alternate that worked, and does not look again', async () => {
    playable = ['eco01.livecdn.biz']
    await playStation(ORIG)
    await settle()
    expect(alternateFor('orig')?.uuid).toBe('good')
    expect(api.search).toHaveBeenCalledTimes(2) // 'eco' and 'eco99'

    stop()
    played = []
    api.search.mockClear()
    await playStation(ORIG)
    await settle()
    expect(nowPlaying.value.state).toBe('playing')
    expect(hosts()).toEqual(['eco01.livecdn.biz']) // the listed stream is not tried first
    expect(api.search).not.toHaveBeenCalled()
    expect(nowPlaying.value.station?.uuid).toBe('orig')
    expect(status.value?.text).toContain('playing another listing (eco01.livecdn.biz)')
  })

  it('a cached alternate that stopped working is dropped and the chosen listing is tried again', async () => {
    playable = ['eco01.livecdn.biz']
    await playStation(ORIG)
    await settle()
    stop()
    played = []
    status.value = null
    playable = ['eco-live.mediacast.co.il'] // the old stream is back, the alternate is gone
    await playStation(ORIG)
    await settle()
    expect(nowPlaying.value.state).toBe('playing')
    expect(nowPlaying.value.playingUrl).toBe(ORIG.url)
    expect(alternateFor('orig')).toBeUndefined()
    expect(JSON.stringify(status.value)).not.toContain('another listing')
  })
})

describe('a slow server', () => {
  it("the Station's own address that timed out gets one more, longer try before any guess, and plays", async () => {
    vi.stubGlobal('location', { protocol: 'http:' })
    try {
      api.search.mockImplementation(async () => [])
      slowOnce = ['edge.example']
      playable = ['edge.example']
      const started = playStation(mk({ uuid: 'rmc', name: 'RMC Running', url: 'http://edge.example/rmcweb021' }))
      await vi.advanceTimersByTimeAsync(ATTEMPT_TIMEOUT_MS + 100) // the first try times out; the second plays at once
      await started
      await settle()
      expect(nowPlaying.value.state).toBe('playing')
      expect(nowPlaying.value.playingUrl).toBe('http://edge.example/rmcweb021')
      expect(played.filter((u) => u.startsWith('http://edge.example'))).toHaveLength(2)
      expect(played.some((u) => u.startsWith('https://'))).toBe(false) // no https guess was needed
    } finally {
      vi.unstubAllGlobals()
      slowOnce = []
    }
  })
})

describe('the error names what failed', () => {
  it("an http Station where http may play (a Shell, an http page): the error is its own address's, not the https guess's certificate", async () => {
    vi.stubGlobal('location', { protocol: 'http:' })
    try {
      api.search.mockImplementation(async () => [])
      await playStation(mk({ uuid: 'rmc', name: 'RMC Running', url: 'http://edge.example/rmcweb021' }))
      await settle()
      const err = nowPlaying.value.error ?? ''
      expect(err).toMatch(/^Could not play \(2 URLs tried\): edge\.example opaque: /)
      expect(err).not.toContain('certificate')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('http-only Station on a secure page', () => {
  it('says http is blocked', async () => {
    vi.stubGlobal('location', { protocol: 'https:' })
    try {
      api.search.mockImplementation(async () => [])
      await playStation(mk({ uuid: 'ip', name: 'Plain FM', url: 'http://91.218.212.84:8000/x' }))
      await settle()
      expect(nowPlaying.value.error).toBe('this Station only offers http, which browsers block on a secure page')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a hostname whose https upgrade is refused says the same', async () => {
    vi.stubGlobal('location', { protocol: 'https:' })
    try {
      api.search.mockImplementation(async () => [])
      await playStation(mk({ uuid: 'h', name: 'Plain FM', url: 'http://plain.example/x' }))
      await settle()
      expect(nowPlaying.value.error).toBe('Could not play (1 URL tried): plain.example opaque: this Station only offers http, which browsers block on a secure page')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
