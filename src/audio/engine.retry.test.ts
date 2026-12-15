// A stream that drops is retried: at once, then after 2, 5, 10 and 20 s ("retrying… n/5"), at once when the network is back,
// and also when it just stops moving with no event at all. After the fifth failed attempt: an error. Fake audio elements.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => ({
  /** The stream answers (false: every attempt errors, like a server that is down). */
  up: true,
  /** The playing element's time: tests move it, or not (a stream that went quiet). */
  time: 0,
  plays: 0,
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
import { elements } from './graph'
import { playStation, stop } from './engine'
import { RETRY_DELAYS_MS, retryInfo, retryLabel } from './retry'
import type { Station } from '../core/types'

const st = { uuid: 'r1', name: 'Retry FM', url: 'https://radio.test/s', favicon: '', tags: [] } as unknown as Station

/** The CORS element never starts (no graph needed); the plain one starts while `fake.up`, else errors. */
function fakeElement(el: HTMLAudioElement, works: () => boolean): void {
  let paused = true
  Object.defineProperty(el, 'paused', { configurable: true, get: () => paused })
  Object.defineProperty(el, 'readyState', { configurable: true, get: () => (paused ? 0 : 4) })
  Object.defineProperty(el, 'currentTime', { configurable: true, get: () => fake.time })
  Object.assign(el, {
    load() {},
    pause() {
      paused = true
    },
    play() {
      paused = false
      fake.plays++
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

const settle = () => vi.advanceTimersByTimeAsync(0)
const opaque = () => elements().opaque

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  settings.value = { ...settings.peek(), fetchTitles: false }
  fake.up = true
  fake.time = 0
  fake.plays = 0
  fakeElement(elements().cors, () => false)
  fakeElement(elements().opaque, () => fake.up)
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch') // no CORS probe, no titles, no alternates
  }) as typeof fetch
})

afterEach(() => {
  stop()
  vi.useRealTimers()
})

async function playing() {
  await playStation(st)
  await settle()
  expect(nowPlaying.value.state).toBe('playing')
}

describe('a dropped stream is retried', () => {
  it('a short drop: retried at once and playing again, with no error and nothing left on screen', async () => {
    await playing()
    opaque().dispatchEvent(new Event('ended'))
    expect(nowPlaying.value.state).toBe('reconnecting')
    expect(retryLabel()).toBe('retrying… 1/5')
    await settle()
    expect(nowPlaying.value.state).toBe('playing')
    expect(retryInfo.value).toBeNull()
  })

  it('a stream that stays down: five attempts, waiting 0, 2, 5, 10, 20 s, then an error', async () => {
    await playing()
    fake.up = false
    const before = fake.plays
    opaque().dispatchEvent(new Event('error'))
    await settle()
    const attempts = () => fake.plays - before
    expect(attempts()).toBeGreaterThan(0) // the first attempt runs at once
    const firstBatch = attempts()
    expect(nowPlaying.value.state).toBe('reconnecting')
    expect(retryInfo.value).toEqual({ n: 2, of: 5 }) // attempt 1 failed: the second waits its turn
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[1]! - 10)
    expect(attempts()).toBe(firstBatch) // not before its time
    await vi.advanceTimersByTimeAsync(20)
    expect(attempts()).toBeGreaterThan(firstBatch)
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[2]! + RETRY_DELAYS_MS[3]! + 10)
    expect(retryInfo.value?.n).toBe(5)
    expect(nowPlaying.value.state).toBe('reconnecting')
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[4]! + 10)
    expect(nowPlaying.value.state).toBe('error')
    expect(nowPlaying.value.error).toMatch(/^Stream dropped/)
    expect(retryInfo.value).toBeNull()
    const total = attempts()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fake.plays - before).toBe(total) // gave up: no more attempts
  })

  it('the stream comes back between attempts: the next attempt plays it', async () => {
    await playing()
    fake.up = false
    opaque().dispatchEvent(new Event('error'))
    await settle()
    expect(nowPlaying.value.state).toBe('reconnecting')
    fake.up = true
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[1]! + 10)
    expect(nowPlaying.value.state).toBe('playing')
    expect(retryInfo.value).toBeNull()
  })

  it('back online: the waiting attempt runs at once', async () => {
    await playing()
    fake.up = false
    opaque().dispatchEvent(new Event('error'))
    await settle()
    expect(nowPlaying.value.state).toBe('reconnecting')
    fake.up = true
    window.dispatchEvent(new Event('online'))
    await settle()
    expect(nowPlaying.value.state).toBe('playing')
  })

  it('a stream that just stops (its time stands still, no event) counts as a drop after 12 s', async () => {
    await playing()
    for (let i = 0; i < 2; i++) {
      fake.time += 4
      await vi.advanceTimersByTimeAsync(4000)
    }
    expect(nowPlaying.value.state).toBe('playing') // moving: fine
    const before = fake.plays
    await vi.advanceTimersByTimeAsync(16_000) // quiet now
    expect(fake.plays).toBeGreaterThan(before) // it was retried
    expect(nowPlaying.value.state).toBe('playing')
  })

  it('Stop while an attempt waits: nothing more is tried', async () => {
    await playing()
    fake.up = false
    opaque().dispatchEvent(new Event('error'))
    await settle()
    stop()
    const n = fake.plays
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fake.plays).toBe(n)
    expect(nowPlaying.value.state).toBe('idle')
    expect(retryInfo.value).toBeNull()
  })

  it('after a minute of good playback the count starts again', async () => {
    await playing()
    opaque().dispatchEvent(new Event('ended'))
    await settle()
    expect(nowPlaying.value.state).toBe('playing')
    fake.time += 1
    for (let i = 0; i < 16; i++) {
      fake.time += 4
      await vi.advanceTimersByTimeAsync(4000)
    }
    opaque().dispatchEvent(new Event('ended'))
    expect(retryLabel()).toBe('retrying… 1/5')
  })
})
