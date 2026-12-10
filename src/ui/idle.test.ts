// Idle → Station page (spec §27): fake timers, the skip conditions, the setting values.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, activeTab, disclaimerOpen, helpOpen, mode, nowPlaying, settings, vizFullscreen } from '../core/store'
import type { Station } from '../core/types'
import { IDLE_EVENTS, idleBlocked, shouldShowStation, startIdle } from './idle'

const ST: Station = { uuid: 'u1', name: 'Jazz FM', url: 'https://x.example/s', tags: [] }
const play = (state: 'playing' | 'paused' | 'idle' = 'playing') => (nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state, access: 'cors' })
const input = (type: string = 'keydown') => window.dispatchEvent(new Event(type, { bubbles: true }))
const secs = (n: number) => vi.advanceTimersByTime(n * 1000)

let stop: () => void
beforeEach(() => {
  vi.useFakeTimers()
  settings.value = { ...DEFAULT_SETTINGS }
  activeTab.value = 'library'
  mode.value = 'normal'
  play()
  stop = startIdle()
})
afterEach(() => {
  stop()
  vi.useRealTimers()
  helpOpen.value = false
  disclaimerOpen.value = false
  vizFullscreen.value = false
  mode.value = 'normal'
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  document.body.innerHTML = ''
})

describe('idle → Station', () => {
  it('defaults to 60 s: nothing at 59 s, the Station page at 60 s', () => {
    secs(59)
    expect(activeTab.value).toBe('library')
    secs(2)
    expect(activeTab.value).toBe('station')
  })

  it('watches keydown, pointerdown, pointermove, wheel and touchstart: each one restarts the wait', () => {
    expect([...IDLE_EVENTS]).toEqual(['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'])
    for (const ev of IDLE_EVENTS) {
      activeTab.value = 'library'
      secs(50)
      input(ev)
      secs(50) // 100 s since the start of the test, 50 since the input
      expect(activeTab.value, ev).toBe('library')
      secs(11)
      expect(activeTab.value, ev).toBe('station')
    }
  })

  it('after it switched, input does not bounce back, and nothing switches again without more idling', () => {
    secs(61)
    expect(activeTab.value).toBe('station')
    input()
    activeTab.value = 'discover' // the Listener went somewhere else on purpose
    secs(30)
    expect(activeTab.value).toBe('discover')
    secs(40)
    expect(activeTab.value).toBe('station') // idle again for 60 s
  })

  it('only while a Station is playing: paused, idle and loading never switch', () => {
    for (const s of ['paused', 'idle'] as const) {
      play(s)
      secs(200)
      expect(activeTab.value, s).toBe('library')
    }
    play('playing')
    secs(61)
    expect(activeTab.value).toBe('station')
  })

  it('on the Station page already: nothing to do', () => {
    activeTab.value = 'station'
    secs(200)
    expect(activeTab.value).toBe('station')
  })

  describe('skips', () => {
    it('while an input is focused', () => {
      const i = document.createElement('input')
      document.body.appendChild(i)
      i.focus()
      expect(idleBlocked()).toBe(true)
      secs(130)
      expect(activeTab.value).toBe('library')
      i.blur()
      secs(61) // looks again after another delay
      expect(activeTab.value).toBe('station')
    })

    it('while a textarea is focused', () => {
      const t = document.createElement('textarea')
      document.body.appendChild(t)
      t.focus()
      secs(130)
      expect(activeTab.value).toBe('library')
    })

    it('while the command line is open', () => {
      mode.value = 'command'
      secs(130)
      expect(activeTab.value).toBe('library')
    })

    it('while a modal is open (help, disclaimer, a dialog)', () => {
      helpOpen.value = true
      secs(130)
      expect(activeTab.value).toBe('library')
      helpOpen.value = false
      disclaimerOpen.value = true
      secs(130)
      expect(activeTab.value).toBe('library')
      disclaimerOpen.value = false
      const m = document.createElement('div')
      m.className = 'mr-modal'
      document.body.appendChild(m)
      secs(130)
      expect(activeTab.value).toBe('library')
    })

    it('while Full screen is on', () => {
      vizFullscreen.value = true
      secs(130)
      expect(activeTab.value).toBe('library')
      expect(shouldShowStation()).toBe(false)
    })
  })

  describe('the setting', () => {
    it('off: never', () => {
      settings.value = { ...settings.value, idleStation: 0 }
      secs(1000)
      expect(activeTab.value).toBe('library')
    })

    it('30 s', () => {
      settings.value = { ...settings.value, idleStation: 30 }
      secs(29)
      expect(activeTab.value).toBe('library')
      secs(2)
      expect(activeTab.value).toBe('station')
    })

    it('2 min', () => {
      settings.value = { ...settings.value, idleStation: 120 }
      secs(119)
      expect(activeTab.value).toBe('library')
      secs(2)
      expect(activeTab.value).toBe('station')
    })

    it('turning it on later starts the wait then', () => {
      settings.value = { ...settings.value, idleStation: 0 }
      secs(500)
      settings.value = { ...settings.value, idleStation: 30 }
      secs(29)
      expect(activeTab.value).toBe('library')
      secs(2)
      expect(activeTab.value).toBe('station')
    })

    it('other settings changing (volume, an auto-cycled Visualizer) do not restart the wait', () => {
      secs(40)
      settings.value = { ...settings.value, vizMode: 'plasma', volume: 0.5 }
      secs(21)
      expect(activeTab.value).toBe('station')
    })
  })

  it('the disposer stops it', () => {
    stop()
    secs(500)
    expect(activeTab.value).toBe('library')
    stop = startIdle()
  })
})
