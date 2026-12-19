import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, cover, nowPlaying, settings } from '../core/store'
import type { NowPlaying, Station } from '../core/types'
import { PlayerBar } from './PlayerBar'
import { AUDIO_ONLY_TITLE } from './PbarLive'
import { SPINNER, reducedMotion } from './pbarMotion'

const st = (): Station => ({ uuid: 'u1', name: 'Radio Paradise', url: 'https://r.example/live', tags: [] }) as unknown as Station

let host: HTMLElement
const set = (extra: Partial<NowPlaying>) => {
  nowPlaying.value = { ...nowPlaying.peek(), ...extra }
}
const live = () => host.querySelector<HTMLElement>('.mr-pbar__live')
const track = () => host.querySelector<HTMLElement>('.mr-marq')!
const elapsed = () => host.querySelector('.mr-pbar__elapsed')?.textContent

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T12:00:00Z'))
  host = document.createElement('div')
  document.body.appendChild(host)
  settings.value = { ...DEFAULT_SETTINGS }
  cover.value = null
  reducedMotion.value = false
  nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(), state: 'playing', access: 'cors', startedAt: Date.now(), artist: 'Artist', track: 'Song' }
})
afterEach(() => {
  render(null, host)
  host.remove()
  vi.useRealTimers()
})

const mount = () => act(() => render(<PlayerBar />, host))

describe('player bar: indicator per state', () => {
  it('playing with CORS: the live spectrum canvas', () => {
    mount()
    expect(live()?.querySelector('canvas.mr-pbar__bars')).not.toBeNull()
    expect(live()?.title).toBe('live spectrum')
    expect(live()?.classList.contains('is-audio-only')).toBe(false)
  })

  it('playing audio only: no bars at all (nothing made up), a plain word that says why', () => {
    set({ access: 'opaque' })
    mount()
    expect(live()?.querySelector('canvas')).toBeNull()
    expect(live()?.querySelector('.mr-pbar__word')?.textContent).toBe('▶ playing')
    expect(live()?.title).toBe(AUDIO_ONLY_TITLE)
    expect(live()?.title).toContain('no audio data')
    expect(live()?.classList.contains('is-audio-only')).toBe(true)
  })

  it('paused: still the bars, marked paused (muted); not the spinner', () => {
    set({ state: 'paused' })
    mount()
    expect(live()?.classList.contains('is-paused')).toBe(true)
    expect(live()?.querySelector('canvas')).not.toBeNull()
    expect(live()?.querySelector('.mr-pbar__spin')).toBeNull()
    expect(track().classList.contains('is-paused')).toBe(true)
  })

  for (const state of ['loading', 'reconnecting'] as const) {
    it(`${state}: a cell spinner in place of the bars, stepping`, () => {
      set({ state })
      mount()
      expect(live()?.querySelector('canvas')).toBeNull()
      const spin = () => live()?.querySelector('.mr-pbar__spin')?.textContent
      expect(spin()).toBe(SPINNER[0])
      act(() => {
        vi.advanceTimersByTime(100)
      })
      expect(spin()).toBe(SPINNER[1])
      act(() => {
        vi.advanceTimersByTime(900)
      })
      expect(spin()).toBe(SPINNER[0]) // 10 frames: full turn
    })
  }

  it('error and idle: nothing animated', () => {
    set({ state: 'error', error: 'boom' })
    mount()
    expect(live()).toBeNull()
    act(() => set({ state: 'idle', station: null }))
    expect(live()).toBeNull()
    expect(host.querySelector('canvas.mr-pbar__bars')).toBeNull()
  })

  it('moving between states swaps the indicator', () => {
    mount()
    expect(live()?.querySelector('canvas')).not.toBeNull()
    act(() => set({ state: 'loading' }))
    expect(live()?.querySelector('canvas')).toBeNull()
    expect(live()?.querySelector('.mr-pbar__spin')).not.toBeNull()
    act(() => set({ state: 'playing' }))
    expect(live()?.querySelector('canvas')).not.toBeNull()
  })
})

describe('player bar: prefers-reduced-motion', () => {
  it('no bars, no spinner: a static "▶ playing" and the elapsed time', () => {
    reducedMotion.value = true
    mount()
    expect(live()?.querySelector('canvas')).toBeNull()
    expect(live()?.querySelector('.mr-pbar__word')?.textContent).toBe('▶ playing')
    expect(elapsed()).toBe('0:00')
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(live()?.querySelector('.mr-pbar__word')?.textContent).toBe('▶ playing')
    expect(elapsed()).toBe('0:05')
  })

  it('loading shows a still ellipsis instead of the spinner', () => {
    reducedMotion.value = true
    set({ state: 'loading' })
    mount()
    expect(live()?.querySelector('.mr-pbar__spin')).toBeNull()
    expect(live()?.querySelector('.mr-pbar__word')?.textContent).toBe('…')
  })
})

describe('player bar: elapsed time', () => {
  it('ticks once a second, freezes on pause and resumes without the paused time', () => {
    mount()
    expect(elapsed()).toBe('0:00')
    act(() => {
      vi.advanceTimersByTime(83_000)
    })
    expect(elapsed()).toBe('1:23')
    act(() => set({ state: 'paused' }))
    expect(elapsed()).toBe('1:23')
    act(() => {
      vi.advanceTimersByTime(30_000)
    })
    expect(elapsed()).toBe('1:23')
    act(() => set({ state: 'playing' }))
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(elapsed()).toBe('1:25')
  })

  it('restarts from 0:00 when the stream restarts', () => {
    mount()
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(elapsed()).toBe('0:10')
    act(() => set({ startedAt: Date.now() }))
    expect(elapsed()).toBe('0:00')
  })
})

describe('title marquee', () => {
  const protoHtml = HTMLElement.prototype
  const saved: Record<string, PropertyDescriptor | undefined> = {}
  let avail = 100
  const textW = (el: Element) => (el.textContent ?? '').length * 8

  beforeEach(() => {
    saved.clientWidth = Object.getOwnPropertyDescriptor(protoHtml, 'clientWidth')
    saved.scrollWidth = Object.getOwnPropertyDescriptor(protoHtml, 'scrollWidth')
    saved.offsetWidth = Object.getOwnPropertyDescriptor(protoHtml, 'offsetWidth')
    Object.defineProperty(protoHtml, 'clientWidth', { configurable: true, get() { return (this as Element).classList.contains('mr-marq') ? avail : 0 } })
    Object.defineProperty(protoHtml, 'scrollWidth', { configurable: true, get() { return textW(this as Element) } })
    Object.defineProperty(protoHtml, 'offsetWidth', { configurable: true, get() { return textW(this as Element) } })
  })
  afterEach(() => {
    if (saved.clientWidth) Object.defineProperty(protoHtml, 'clientWidth', saved.clientWidth)
    else delete (protoHtml as unknown as Record<string, unknown>).clientWidth
    if (saved.scrollWidth) Object.defineProperty(protoHtml, 'scrollWidth', saved.scrollWidth)
    else delete (protoHtml as unknown as Record<string, unknown>).scrollWidth
    if (saved.offsetWidth) Object.defineProperty(protoHtml, 'offsetWidth', saved.offsetWidth)
    else delete (protoHtml as unknown as Record<string, unknown>).offsetWidth
  })

  const LONG = 'The Extraordinarily Long Named Orchestra — A Very Long Track Title That Cannot Fit'
  const shift = () => Number(host.querySelector<HTMLElement>('.mr-marq__in')?.dataset.shift)
  const steps = (n: number) =>
    act(() => {
      vi.advanceTimersByTime(n * 200)
    })

  it('stays still when it fits', () => {
    avail = 400
    mount()
    expect(track().dataset.scrolling).toBeUndefined()
    expect(host.querySelector('.mr-marq__in')).toBeNull()
    steps(100)
    expect(track().textContent).toBe('Artist — Song')
  })

  it('scrolls one cell per 200 ms after a 2 s rest, with the separator and a second copy', () => {
    set({ artist: undefined, track: undefined, title: LONG })
    mount()
    expect(track().dataset.scrolling).toBe('1')
    expect(track().textContent).toBe(`${LONG}  ·  ${LONG}`)
    expect(shift()).toBe(0)
    steps(9)
    expect(shift()).toBe(0)
    steps(1) // 2 s: still at rest
    expect(shift()).toBe(0)
    steps(1)
    expect(shift()).toBe(1)
    expect(host.querySelector<HTMLElement>('.mr-marq__in')?.style.transform).toBe('translateX(-1ch)')
    steps(4)
    expect(shift()).toBe(5)
  })

  it('wraps back to the start and rests again', () => {
    set({ artist: undefined, track: undefined, title: LONG })
    mount()
    const period = [...LONG].length + 5
    steps(10 + period - 1)
    expect(shift()).toBe(period - 1)
    steps(1)
    expect(shift()).toBe(0)
  })

  it('holds its place while paused and goes on after', () => {
    set({ artist: undefined, track: undefined, title: LONG })
    mount()
    steps(13)
    expect(shift()).toBe(3)
    act(() => set({ state: 'paused' }))
    steps(50)
    expect(shift()).toBe(3)
    act(() => set({ state: 'playing' }))
    steps(2)
    expect(shift()).toBe(5)
  })

  it('a new title starts again from the rest', () => {
    set({ artist: undefined, track: undefined, title: LONG })
    mount()
    steps(15)
    expect(shift()).toBe(5)
    act(() => set({ title: LONG + ' (live)' }))
    expect(shift()).toBe(0)
  })

  it('reduced motion: no scrolling, plain text with an ellipsis', () => {
    reducedMotion.value = true
    set({ artist: undefined, track: undefined, title: LONG })
    mount()
    steps(50)
    expect(track().dataset.scrolling).toBeUndefined()
    expect(host.querySelector('.mr-marq__in')).toBeNull()
    expect(track().textContent).toBe(LONG)
    expect(track().title).toBe(LONG)
  })

  it('does not scroll a state line such as "tuning…"', () => {
    avail = 10
    set({ state: 'loading', artist: undefined, track: undefined, title: LONG })
    mount()
    steps(50)
    expect(track().dataset.scrolling).toBeUndefined()
    expect(track().textContent).toBe('tuning…')
  })
})
