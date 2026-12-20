// The play ladder in a native Shell: no mixed-content rule, so the listed http URL is tried first (spec: Shell contract, change 1).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  shell: null as object | null,
  /** How long the fake element takes to start playing (0: at once). */
  playDelay: 0,
  graph: {
    ctx: { state: 'running', currentTime: 0, resume: () => Promise.resolve(), suspend: () => Promise.resolve(), addEventListener() {} },
    volume: { gain: { setTargetAtTime() {} } },
  },
}))

vi.mock('../core/shell', () => ({
  get shell() {
    return h.shell
  },
  get isShell() {
    return h.shell !== null
  },
}))
vi.mock('./graph', async (orig) => {
  const real = await orig<typeof import('./graph')>()
  return { ...real, ensureGraph: () => h.graph, getGraph: () => h.graph }
})
vi.mock('./eq', () => ({ applyEqToGraph: () => {} }))
vi.mock('../api', () => ({ countClick: () => {}, searchStations: async () => [] }))

import { nowPlaying, settings } from '../core/store'
import { elements } from './graph'
import { playStation, stop } from './engine'
import { resetTls, tlsPref } from './tls'
import type { Station } from '../core/types'

const HTTP = { uuid: 'ip', name: 'Plain FM', url: 'http://plain.example:8000/x', tags: [], favicon: '' } as unknown as Station
let played: string[]

function fakeElement(el: HTMLAudioElement): void {
  let paused = true
  Object.defineProperty(el, 'paused', { configurable: true, get: () => paused })
  Object.defineProperty(el, 'readyState', { configurable: true, get: () => (paused ? 0 : 4) })
  Object.defineProperty(el, 'currentTime', { configurable: true, get: () => (paused ? 0 : Date.now() / 1000) })
  Object.assign(el, {
    load() {},
    pause() {
      paused = true
    },
    play() {
      paused = false
      played.push(el.src)
      if (h.playDelay) setTimeout(() => el.dispatchEvent(new Event('playing')), h.playDelay)
      else queueMicrotask(() => el.dispatchEvent(new Event('playing')))
      return Promise.resolve()
    },
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  settings.value = { ...settings.peek(), fetchTitles: false }
  played = []
  resetTls()
  fakeElement(elements().cors)
  fakeElement(elements().opaque)
  vi.stubGlobal('location', { protocol: 'https:', hostname: 'fm.monkale.io', pathname: '/', host: 'fm.monkale.io', origin: 'https://fm.monkale.io' })
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch')
  }) as typeof fetch
})
afterEach(() => {
  stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  h.shell = null
  h.playDelay = 0
})
const settle = () => vi.advanceTimersByTimeAsync(0)

describe('http Station on an https page', () => {
  it('a browser upgrades or refuses: never plays the http URL', async () => {
    await playStation(HTTP)
    await settle()
    expect(played[0]).toBe('https://plain.example:8000/x')
    expect(played.some((u) => u.startsWith('http://'))).toBe(false)
  })
  it('a Shell plays the original http URL', async () => {
    h.shell = { platform: 'desktop', release: 'r1', updateHint: 'x' }
    await playStation(HTTP)
    await settle()
    expect(played[0]).toBe('http://plain.example:8000/x')
    expect(nowPlaying.value.state).toBe('playing')
  })
})

describe('https first in a Shell (user, 2026-12-20)', () => {
  /** https answers after `ms` (a 200), http is never asked by the check. */
  const httpsAfter = (ms: number) => {
    globalThis.fetch = ((u: string, init?: RequestInit) =>
      /^https:/.test(u)
        ? new Promise((resolve, reject) => {
            const t = setTimeout(() => resolve(new Response('', { status: 200 })), ms)
            init?.signal?.addEventListener('abort', () => (clearTimeout(t), reject(new DOMException('aborted', 'AbortError'))))
          })
        : Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch
  }
  beforeEach(() => {
    h.shell = { platform: 'desktop', release: 'r1', updateHint: 'x' }
  })
  it('a server that answers https within the head start plays over https', async () => {
    httpsAfter(300)
    const p = playStation(HTTP)
    await vi.advanceTimersByTimeAsync(400)
    await p
    await settle()
    expect(played[0]).toBe('https://plain.example:8000/x')
    expect(tlsPref('plain.example:8000')).toBe('https')
  })
  it('a slow https (1.5 s): http plays now, https is remembered, and the next play is https (an http success never overwrites it)', async () => {
    httpsAfter(1500)
    h.playDelay = 1500 // http starts playing at 2.5 s, after the check answered https at 1.5 s
    const p = playStation(HTTP)
    await vi.advanceTimersByTimeAsync(3000)
    await p
    await settle()
    expect(played[0]).toBe('http://plain.example:8000/x')
    expect(nowPlaying.value.state).toBe('playing')
    expect(tlsPref('plain.example:8000')).toBe('https')
    h.playDelay = 0
    stop()
    played = []
    await playStation(HTTP)
    await settle()
    expect(played[0]).toBe('https://plain.example:8000/x')
  })
})
