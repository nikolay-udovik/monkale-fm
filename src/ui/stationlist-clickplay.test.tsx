// Discover: one mouse click on a Station plays it (Settings → Appearance → Click plays a Station, on by default; user,
// 2026-12-19). Touch keeps tap-to-select, a keyboard "click" only selects, Library only selects, the playing one keeps playing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, getCursor, nowPlaying, settings } from '../core/store'
import type { Station } from '../core/types'
import { viewport } from './mobile'

const played = vi.hoisted(() => [] as string[])
vi.mock('../audio', async (orig) => ({
  ...(await orig<typeof import('../audio')>()),
  playStation: async (s: Station) => void played.push(s.uuid),
}))
const { StationList } = await import('./StationList')

const st = (uuid: string): Station => ({ uuid, name: `Station ${uuid}`, url: `https://${uuid}.example/s`, tags: [] })
const LIST = [st('a'), st('b'), st('c')]

function mount(tab: 'discover' | 'library' = 'discover'): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  act(() => render(<StationList tab={tab} stations={LIST} />, el))
  return el
}
/** A click on row `i`; pointerType 'mouse', '' (Enter on a focused row) or 'touch'. */
function click(el: HTMLElement, i: number, pointerType = 'mouse'): void {
  const row = el.querySelector(`.mr-vl__row[data-i="${i}"] .mr-row`)!
  const ev = new MouseEvent('click', { bubbles: true })
  Object.defineProperty(ev, 'pointerType', { value: pointerType })
  act(() => void row.dispatchEvent(ev))
}

beforeEach(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  played.length = 0
  settings.value = { ...DEFAULT_SETTINGS }
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  viewport.value = { w: 1280, h: 800, coarse: false }
})
afterEach(() => void (document.body.innerHTML = ''))

describe('Discover: a mouse click plays the Station', () => {
  it('on by default: the click selects and plays it', () => {
    expect(DEFAULT_SETTINGS.clickPlays).toBe(true)
    const el = mount()
    click(el, 1)
    expect(getCursor('discover')).toBe(1)
    expect(played).toEqual(['b'])
  })
  it('the Station already playing keeps playing (no restart)', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: LIST[2]!, state: 'playing' }
    click(mount(), 2)
    expect(played).toEqual([])
  })
  it('off in Settings: the click only selects, as before', () => {
    settings.value = { ...settings.value, clickPlays: false }
    click(mount(), 1)
    expect(getCursor('discover')).toBe(1)
    expect(played).toEqual([])
  })
  it('a keyboard click on a focused row only selects', () => {
    const el = mount()
    click(el, 1, '')
    expect(played).toEqual([])
  })

  it('in the Library (Favorites, Recent) a click or a tap plays too', () => {
    click(mount('library'), 1)
    expect(played.length).toBe(1)
  })

  it('a finger plays with one tap too (user, 2026-12-27), on a phone as on a desktop', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    const el = mount()
    click(el, 2, 'touch')
    expect(played.length).toBe(1)
    viewport.value = { w: 1280, h: 800, coarse: false }
  })
})
