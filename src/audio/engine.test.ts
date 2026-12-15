// Engine regressions that need the play ladder and the title poller together, with fake audio elements and fetch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => ({
  /** Whether the CORS element can start (false: it errors, like a 503 or a stream without CORS headers). */
  corsWorks: false,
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
vi.mock('../api', () => ({ countClick: () => {} }))

import { nowPlaying, settings } from '../core/store'
import { logEntries } from '../core/log'
import { elements, playback } from './graph'
import { playStation, stop } from './engine'
import { ICY_RETRY_MS } from './icy'
import { CORS_RECHECK_MS } from './ladder'
import { TITLE_STALE_MS } from './titlekeeper'
import { POLL_MS } from './nowplaying'
import { cover } from '../core/store'
import { initCovers } from '../extras/covers'
import { radiojarAthens } from './nowplaying/fixtures'
import type { Station } from '../core/types'

const st = { uuid: 'u1', name: 'Test FM', url: 'https://radio.test/s', favicon: '', tags: [] } as unknown as Station

/** Replace play/pause/load of a real (happy-dom) element: `play()` ends in `playing` or `error` by the script. */
function fakeElement(el: HTMLAudioElement, works: () => boolean): void {
  let paused = true
  Object.defineProperty(el, 'paused', { configurable: true, get: () => paused })
  Object.defineProperty(el, 'readyState', { configurable: true, get: () => (paused ? 0 : 4) })
  // A playing stream's time moves with the clock (the engine checks that it does: a stream standing still is a drop).
  Object.defineProperty(el, 'currentTime', { configurable: true, get: () => (paused ? 0 : Date.now() / 1000) })
  Object.assign(el, {
    load() {},
    pause() {
      paused = true
    },
    play() {
      paused = false
      queueMicrotask(() => {
        if (works()) el.dispatchEvent(new Event('playing'))
        else {
          paused = true
          el.dispatchEvent(new Event('error'))
        }
      })
      return Promise.resolve()
    },
  })
}

const enc = (s: string) => new TextEncoder().encode(s)
/** 64 audio bytes, then one metadata block (metaint 64). */
function icyChunk(title: string): Uint8Array {
  const body = enc(`StreamTitle='${title}';`)
  const units = Math.ceil(body.length / 16)
  const out = new Uint8Array(64 + 1 + units * 16)
  out[64] = units
  out.set(body, 65)
  return out
}

let fetches: Array<{ url: string; cors: boolean }>
let probeOk: boolean
let icyBodies: Array<ReadableStreamDefaultController<Uint8Array>>
let icyCancels: number
/** Answers for the stream host's now-playing API (anything that is not an ICY or CORS-probe request); null: the old endless body. */
let apiAnswer: ((url: string) => Response) | null
/** The Icy-MetaData request fails like a CORS preflight that the host answers with 400. */
let icyBlocked = false

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  settings.value = { ...settings.peek(), fetchTitles: true }
  logEntries.value = []
  fake.corsWorks = false
  probeOk = false
  fetches = []
  icyBodies = []
  icyCancels = 0
  apiAnswer = null
  icyBlocked = false
  fakeElement(elements().cors, () => fake.corsWorks)
  fakeElement(elements().opaque, () => true)
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const icy = new Headers(init?.headers).get('Icy-MetaData') === '1'
    fetches.push({ url: String(url), cors: init?.mode === 'cors' })
    if (icy && icyBlocked) throw new TypeError('Failed to fetch')
    if (icy) {
      const body = new ReadableStream<Uint8Array>({ start: (c) => void icyBodies.push(c), cancel: () => void icyCancels++ })
      return new Response(body, { headers: { 'icy-metaint': '64' } })
    }
    if (init?.mode === 'cors' && !probeOk) throw new TypeError('Failed to fetch')
    if (apiAnswer && init?.mode !== 'cors') return apiAnswer(String(url))
    return new Response(new ReadableStream<Uint8Array>({ start() {} }), { status: 200 })
  }) as typeof fetch
})

afterEach(() => {
  stop()
  vi.useRealTimers()
})

const settle = () => vi.advanceTimersByTimeAsync(0)

describe('CORS attempt failed for a passing reason, the plain element took over', () => {
  it('moves back to the graph when a CORS request to the stream works later (was: no signal until the next play)', async () => {
    await playStation(st)
    await settle()
    expect(nowPlaying.value.state).toBe('playing')
    expect(nowPlaying.value.access).toBe('opaque') // the CORS element failed once
    expect(logEntries.value.some((e) => e.text.includes('pipeline: CORS attempt failed'))).toBe(true)

    // The stream is fine now: the CORS element starts, and the probe request is answered.
    fake.corsWorks = true
    probeOk = true
    await vi.advanceTimersByTimeAsync(CORS_RECHECK_MS[0]! + 50)
    expect(playback.kind).toBe('cors')
    expect(nowPlaying.value.access).toBe('cors')
    expect(nowPlaying.value.state).toBe('playing')
    expect(logEntries.value.some((e) => e.text.includes('now playing on the graph (cors)'))).toBe(true)
  })

  it('leaves a stream without CORS on the plain element, and stops asking after the rechecks', async () => {
    await playStation(st)
    await settle()
    expect(nowPlaying.value.access).toBe('opaque')
    await vi.advanceTimersByTimeAsync(CORS_RECHECK_MS[0]! + CORS_RECHECK_MS[1]! + 1000)
    expect(nowPlaying.value.access).toBe('opaque')
    expect(fetches.filter((f) => f.cors)).toHaveLength(CORS_RECHECK_MS.length)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(fetches.filter((f) => f.cors)).toHaveLength(CORS_RECHECK_MS.length)
  })

  it('does nothing after stop', async () => {
    await playStation(st)
    await settle()
    stop()
    await vi.advanceTimersByTimeAsync(CORS_RECHECK_MS[0]! + 1000)
    expect(fetches).toHaveLength(0)
  })

  it('a stream that plays with CORS from the start gets no recheck', async () => {
    fake.corsWorks = true
    await playStation(st)
    await settle()
    expect(nowPlaying.value.access).toBe('cors')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetches.filter((f) => f.cors)).toHaveLength(0)
  })
})

describe('the title stays until a different one arrives', () => {
  async function play(): Promise<void> {
    fake.corsWorks = true
    await playStation(st)
    await settle() // the ICY connection opens
    expect(icyBodies).toHaveLength(1)
  }
  const push = async (i: number, title: string) => {
    icyBodies[i]!.enqueue(icyChunk(title))
    await settle()
  }
  const track = () => nowPlaying.value.track

  it('title, empty, connection error, the same title, a new title', async () => {
    await play()
    await push(0, 'Artist A - Song One')
    expect(nowPlaying.value.title).toBe('Artist A - Song One')
    expect(track()).toBe('Song One')

    await push(0, '') // blank StreamTitle (jingle, ad break): ignored
    expect(nowPlaying.value.title).toBe('Artist A - Song One')
    expect(track()).toBe('Song One')

    icyBodies[0]!.error(new Error('connection reset')) // the second connection drops
    await settle()
    expect(nowPlaying.value.title).toBe('Artist A - Song One')

    await vi.advanceTimersByTimeAsync(ICY_RETRY_MS + 10) // the poller reconnects by itself
    expect(icyBodies).toHaveLength(2)
    await push(1, 'Artist A - Song One') // the same title again
    expect(nowPlaying.value.title).toBe('Artist A - Song One')

    await push(1, 'Artist B - Song Two')
    expect(nowPlaying.value.title).toBe('Artist B - Song Two')
    expect(track()).toBe('Song Two')
    expect(nowPlaying.value.artist).toBe('Artist B')
  })

  it('a Station that never sends a title once is not asked again, a dropped one is', async () => {
    await play()
    await push(0, 'A - B')
    icyBodies[0]!.close() // stream ended after titles
    await settle()
    await vi.advanceTimersByTimeAsync(ICY_RETRY_MS + 10)
    expect(icyBodies).toHaveLength(2) // reconnected, not marked noTitles
  })

  it('falls back to "no title" only after 10 minutes of nothing but empty titles', async () => {
    await play()
    await push(0, 'Artist A - Song One')
    await push(0, '')
    await vi.advanceTimersByTimeAsync(TITLE_STALE_MS - 1000)
    expect(nowPlaying.value.title).toBe('Artist A - Song One')
    await vi.advanceTimersByTimeAsync(2000)
    expect(nowPlaying.value.title).toBeUndefined()
    expect(nowPlaying.value.track).toBeUndefined()
  })

  it('a real title in between restarts the clock', async () => {
    await play()
    await push(0, 'Artist A - Song One')
    await push(0, '')
    await vi.advanceTimersByTimeAsync(TITLE_STALE_MS - 1000)
    await push(0, 'Artist A - Song One') // sent again: the Station still has it
    await push(0, '')
    await vi.advanceTimersByTimeAsync(TITLE_STALE_MS - 1000)
    expect(nowPlaying.value.title).toBe('Artist A - Song One')
  })

  it('a Station change drops the title', async () => {
    await play()
    await push(0, 'Artist A - Song One')
    await playStation({ ...st, uuid: 'u2', name: 'Other FM' })
    await settle()
    expect(nowPlaying.value.station?.uuid).toBe('u2')
    expect(nowPlaying.value.title).toBeUndefined()
  })

  it('stopping the poller closes the second connection (the body, not only the request)', async () => {
    await play()
    await push(0, 'A - B')
    expect(icyCancels).toBe(0)
    await playStation({ ...st, uuid: 'u3', name: 'Third FM' })
    await settle()
    expect(icyCancels).toBe(1)
  })
})

describe('titles from the stream host\'s now-playing API', () => {
  const RJ_API = 'https://www.radiojar.com/api/stations/e206r95qsp8uv/now_playing/'
  const athens = { ...st, uuid: 'athens', name: 'Athens Free Radio', url: 'http://n12.radiojar.com/e206r95qsp8uv' } as Station
  const apiCalls = () => fetches.filter((f) => f.url === RJ_API)
  let answer: unknown
  beforeEach(() => {
    answer = radiojarAthens
    apiAnswer = (url) => (url === RJ_API ? new Response(JSON.stringify(answer)) : new Response('', { status: 404 }))
  })

  it('a stream whose ICY request is blocked (CORS element, failed preflight) gets its title from the API', async () => {
    icyBlocked = true
    fake.corsWorks = true
    await playStation(athens)
    await settle()
    expect(nowPlaying.value.access).toBe('cors')
    expect(icyBodies).toHaveLength(0)
    expect(nowPlaying.value.title).toBe('Disturbed - The sound of silence')
    expect(logEntries.value.some((e) => e.text.includes('ICY titles unavailable'))).toBe(true)
  })

  it('a stream whose ICY works makes no API request', async () => {
    fake.corsWorks = true
    await playStation({ ...athens, uuid: 'icy-ok' }) // (a Station whose ICY failed is remembered by uuid)
    await settle()
    expect(icyBodies).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    expect(apiCalls()).toHaveLength(0)
  })

  it('an opaque stream (no CORS on the audio at all) gets its title from the API too, and the log names the source', async () => {
    await playStation(athens)
    await settle()
    expect(nowPlaying.value.access).toBe('opaque')
    expect(nowPlaying.value.title).toBe('Disturbed - The sound of silence')
    expect(nowPlaying.value.artist).toBe('Disturbed')
    expect(nowPlaying.value.track).toBe('The sound of silence')
    expect(logEntries.value.some((e) => e.text === 'title (radiojar): Disturbed - The sound of silence')).toBe(true)
  })

  it('polls, keeps the title through a blank answer, shows a new one, and stops on a Station change', async () => {
    await playStation(athens)
    await settle()
    answer = { artist: '', title: '', thumb: '' }
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(apiCalls()).toHaveLength(2)
    expect(nowPlaying.value.title).toBe('Disturbed - The sound of silence')
    answer = { artist: 'Muse', title: 'Hysteria', thumb: '' }
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(nowPlaying.value.title).toBe('Muse - Hysteria')
    await playStation({ ...st, uuid: 'other', name: 'Other FM' })
    await settle()
    expect(nowPlaying.value.title).toBeUndefined()
    const n = apiCalls().length
    await vi.advanceTimersByTimeAsync(POLL_MS * 4)
    expect(apiCalls()).toHaveLength(n) // the old Station is no longer polled
  })

  it('Now-playing titles off: no ICY request and no API request, and nothing starts when the setting is turned on later only', async () => {
    settings.value = { ...settings.peek(), fetchTitles: false }
    fake.corsWorks = true
    await playStation(athens)
    await settle()
    await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    expect(fetches).toHaveLength(0)
    expect(nowPlaying.value.title).toBeUndefined()
    settings.value = { ...settings.peek(), fetchTitles: true } // the setting is watched by initAudio, not here
  })

  it('turning the setting off stops the polling and clears the title and picture', async () => {
    await playStation(athens)
    await settle()
    expect(nowPlaying.value.title).toBeTruthy()
    settings.value = { ...settings.peek(), fetchTitles: false }
    const { refreshTitles } = await import('./engine')
    refreshTitles()
    expect(nowPlaying.value.title).toBeUndefined()
    const n = apiCalls().length
    await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    expect(apiCalls()).toHaveLength(n)
  })

  it('a pause stops the polling, a resume starts it again', async () => {
    await playStation(athens)
    await settle()
    const { pause, resume } = await import('./engine')
    pause()
    const n = apiCalls().length
    await vi.advanceTimersByTimeAsync(POLL_MS * 3)
    expect(apiCalls()).toHaveLength(n)
    resume()
    await settle()
    expect(apiCalls().length).toBeGreaterThan(n)
  })

  it('the provider picture reaches the cover (when covers are on) and is left out when they are off', async () => {
    initCovers()
    answer = { artist: 'Muse', title: 'Hysteria', thumb: 'https://img.test/hysteria.jpg' }
    await playStation(athens)
    await settle()
    expect(nowPlaying.value.thumb).toBe('https://img.test/hysteria.jpg')
    expect(cover.value).toEqual({ url: 'https://img.test/hysteria.jpg', source: 'provider' })
    settings.value = { ...settings.peek(), covers: false }
    await settle()
    expect(cover.value?.source).not.toBe('provider')
    settings.value = { ...settings.peek(), covers: true }
  })
})
