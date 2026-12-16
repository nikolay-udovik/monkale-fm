// iPhone and iPad (plainAudio on): plain <audio> only, no Web Audio; the controls that cannot work are not shown; the lock
// screen's Play after a long pause starts the stream inside the press; mute works through `muted`. And with plainAudio off
// (Android, desktop) everything stays as it was.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'

const fake = vi.hoisted(() => ({
  graph: {
    ctx: { state: 'running', currentTime: 0, resume: () => Promise.resolve(), suspend: () => Promise.resolve(), addEventListener() {} },
    volume: { gain: { setTargetAtTime() {} } },
  },
}))
// happy-dom has no Web Audio: a fake graph stands in, behind the same iPhone check the real ensureGraph makes.
vi.mock('./graph', async (orig) => {
  const real = await orig<typeof import('./graph')>()
  const { plainAudio } = await import('./plain')
  return { ...real, ensureGraph: () => (plainAudio.peek() ? null : fake.graph), getGraph: () => (plainAudio.peek() ? null : fake.graph) }
})
vi.mock('./eq', async (orig) => ({ ...(await orig<object>()), applyEqToGraph: () => {} }))
vi.mock('../api', async (orig) => ({ ...(await orig<object>()), countClick: () => {} }))

import { IDLE_NOW_PLAYING, activeTab, nowPlaying, settings, vizFullscreen } from '../core/store'
import type { Station } from '../core/types'
import { elements, ensureGraph } from './graph'
import { applyVolume, pause, playStation, resume, stop } from './engine'
import { plainAudio } from './plain'
import { setVizFullscreen } from '../viz/Fullscreen'
import { viewport } from '../ui/mobile'
import { PlayerBar } from '../ui/PlayerBar'
import { StationView } from '../station/StationView'
import { setStageView, stagesFor } from '../station/state'

const st = { uuid: 'p1', name: 'Plain FM', url: 'https://radio.test/s', favicon: '', tags: [] } as unknown as Station

const calls = { cors: 0, opaque: 0 }
function fakeElement(el: HTMLAudioElement, which: 'cors' | 'opaque'): void {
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
      calls[which]++
      queueMicrotask(() => el.dispatchEvent(new Event('playing')))
      return Promise.resolve()
    },
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  settings.value = { ...settings.peek(), fetchTitles: false, muted: false, volume: 0.8 }
  calls.cors = 0
  calls.opaque = 0
  fakeElement(elements().cors, 'cors')
  fakeElement(elements().opaque, 'opaque')
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch')
  }) as typeof fetch
})
afterEach(() => {
  stop()
  plainAudio.value = false
  vizFullscreen.value = false
  vi.useRealTimers()
})

const settle = () => vi.advanceTimersByTimeAsync(0)

describe('iPhone and iPad: plain audio only', () => {
  beforeEach(() => {
    plainAudio.value = true
  })

  it('plays on the plain element; no Web Audio graph is made', async () => {
    const real = await vi.importActual<typeof import('./graph')>('./graph')
    expect(real.ensureGraph()).toBeNull() // the real one says no on iPhone, before it would make an AudioContext
    expect(ensureGraph()).toBeNull()
    await playStation(st)
    await settle()
    expect(nowPlaying.value.state).toBe('playing')
    expect(calls).toEqual({ cors: 0, opaque: 1 })
  })

  it("the lock screen's Play after a long pause starts the stream inside the press, on the same element", async () => {
    await playStation(st)
    await settle()
    pause()
    expect(nowPlaying.value.state).toBe('paused')
    vi.advanceTimersByTime(25_000) // a stale pause: the live stream is rejoined
    const before = calls.opaque
    const cleared = vi.spyOn(elements().opaque, 'removeAttribute')
    resume() // what the lock screen's Play calls
    expect(calls.opaque).toBe(before + 1) // play() ran right away, inside the press
    // The element iOS ties the lock-screen controls to is kept: not torn down (its source cleared) and set up again.
    expect(cleared).not.toHaveBeenCalledWith('src')
    expect(elements().opaque.getAttribute('src') ?? elements().opaque.src).toContain('radio.test/s')
    await settle()
    expect(nowPlaying.value.state).toBe('playing')
  })

  it('mute works through the muted flag of the element (iOS ignores its volume)', async () => {
    settings.value = { ...settings.peek(), muted: true }
    applyVolume()
    expect(elements().opaque.muted).toBe(true)
    settings.value = { ...settings.peek(), muted: false }
    applyVolume()
    expect(elements().opaque.muted).toBe(false)
  })

  it('the full-screen Visualizer does not open', () => {
    setVizFullscreen(true)
    expect(vizFullscreen.value).toBe(false)
  })

  it('the phone player: no Visualizer page, no rec, no EQ button, no volume slider', async () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    expect(stagesFor(false, true)).toEqual(['cover', 'info'])
    setStageView('cover')
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st, state: 'playing', access: 'opaque' }
    const root = document.createElement('div')
    act(() => render(<StationView />, root))
    expect([...root.querySelectorAll('.pp-pager > .pp-page')].map((p) => p.getAttribute('aria-label'))).toEqual(['Cover', 'Station'])
    expect(root.querySelector('.pp-acts')!.textContent).not.toMatch(/rec/)
    expect(root.querySelector('.pp-vol .mr-pbar__eqbtn')).toBeNull()
    expect(root.querySelector('.pp-vol .mr-volbar')).toBeNull()
    expect(root.querySelector('.pp-vol')).toBeNull() // no live bars (no audio data) and no volume: no row at all
    act(() => render(null, root))
  })

  it('the player bar (tablet): no [AUDIO ONLY], volume, record or full screen', () => {
    viewport.value = { w: 1024, h: 768, coarse: true }
    activeTab.value = 'discover'
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st, state: 'playing', access: 'opaque' }
    const root = document.createElement('div')
    act(() => render(<PlayerBar />, root))
    expect(root.textContent).not.toContain('AUDIO ONLY')
    expect(root.querySelector('.mr-pbar__vol')).toBeNull()
    expect(root.querySelector('[aria-label="Record"]')).toBeNull()
    expect(root.querySelector('[aria-label="Full screen"]')).toBeNull()
    act(() => render(null, root))
  })
})

describe('Android and desktop are not touched', () => {
  it('the graph path, the Visualizer page and every control stay', async () => {
    plainAudio.value = false
    expect(ensureGraph()).not.toBeNull()
    await playStation(st)
    await settle()
    expect(calls.cors).toBe(1) // the Web Audio path, as before
    stop()
    expect(stagesFor(false, false)).toEqual(['cover', 'viz', 'info'])
    viewport.value = { w: 1024, h: 768, coarse: true }
    activeTab.value = 'discover'
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st, state: 'playing', access: 'cors' }
    const root = document.createElement('div')
    act(() => render(<PlayerBar />, root))
    expect(root.querySelector('.mr-pbar__vol')).not.toBeNull()
    expect(root.querySelector('[aria-label="Record"]')).not.toBeNull()
    expect(root.querySelector('[aria-label="Full screen"]')).not.toBeNull()
    act(() => render(null, root))
    setVizFullscreen(true)
    expect(vizFullscreen.value).toBe(true)
  })
})
