// Now playing is a sheet over the page it was opened from, not a tab: the player bar, N, a swipe up and idle open it; N, Esc,
// back, the handle close it, and the page under it comes back as it was.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, activeTab, cursors, favorites, mode, nowPlaying, settings } from '../core/store'
import type { Station } from '../core/types'
import { App } from './App'
import { initKeymap } from './keymap'
import { viewport } from './mobile'
import { startIdle } from './idle'
import { pageUnder } from './actions'

vi.mock('../discover/lucky', async (orig) => ({ ...(await orig<object>()), feelLucky: vi.fn(async () => null) }))
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

const st = (i: number): Station => ({ uuid: `uuid-${i}`, name: `Station ${i}`, url: `https://example.org/${i}`, countrycode: 'DE', codec: 'MP3', bitrate: 128, votes: i, tags: ['jazz'] })
const press = (key: string, init: KeyboardEventInit = {}) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })))

let root: HTMLElement
function mount(): void {
  cursors.value = {}
  root = document.createElement('div')
  document.body.appendChild(root)
  act(() => render(<App />, root))
}
beforeAll(() => initKeymap())
afterEach(() => {
  act(() => render(null, root))
  root.remove()
  mode.value = 'normal'
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  viewport.value = { w: 1280, h: 800, coarse: false }
})

describe('Now playing sheet', () => {
  it('the player bar opens it over the page; the page stays mounted (hidden) and comes back with its list as it was', () => {
    favorites.value = [{ station: st(1), addedAt: 1 }, { station: st(2), addedAt: 2 }, { station: st(3), addedAt: 3 }]
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    activeTab.value = 'library'
    mount()
    press('j')
    press('j')
    const libraryBefore = root.querySelector('.lib')
    act(() => (root.querySelector('.mr-pbar__main') as HTMLButtonElement).click())
    expect(activeTab.value).toBe('station')
    expect(pageUnder.value).toBe('library')
    expect(root.querySelector('.mr-sheet .mr-box__title')!.textContent).toBe('[N] Now playing')
    expect(root.querySelector('.mr-main.is-under .lib')).toBe(libraryBefore) // the same element: not rebuilt
    expect(root.querySelector('.mr-tab.is-active')!.textContent).toContain('LIBRARY') // the page under it stays lit
    press('Escape')
    expect(activeTab.value).toBe('library')
    expect(root.querySelector('.mr-sheet')).toBeNull()
    expect(root.querySelector('.lib')).toBe(libraryBefore)
    expect(cursors.value.library).toBe(2)
  })

  it('N opens and closes it; digits go to a page and close it', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    activeTab.value = 'discover'
    mount()
    press('N', { shiftKey: true })
    expect(activeTab.value).toBe('station')
    press('N', { shiftKey: true })
    expect(activeTab.value).toBe('discover')
    press('N', { shiftKey: true })
    press('3')
    expect(activeTab.value).toBe('settings')
    expect(root.querySelector('.mr-sheet')).toBeNull()
  })

  it('the close button on the right closes it', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    activeTab.value = 'discover'
    mount()
    press('N', { shiftKey: true })
    act(() => (root.querySelector('.mr-sheet__close') as HTMLButtonElement).click())
    expect(activeTab.value).toBe('discover')
  })

  it('phone: a swipe up on the player bar opens it, the handle closes it', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    activeTab.value = 'discover'
    mount()
    const bar = root.querySelector('.mr-pbar')!
    act(() => {
      bar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientY: 700 }))
      bar.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientY: 600 }))
    })
    expect(activeTab.value).toBe('station')
    expect(root.querySelector('.mr-pbar')).toBeNull() // the sheet is the player now
    const handle = root.querySelector('.mr-sheet__handle')!
    act(() => {
      handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientY: 100 }))
      handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientY: 200 }))
    })
    expect(activeTab.value).toBe('discover')
  })

  it('idle opens it after the set delay; off never does', () => {
    vi.useFakeTimers()
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    activeTab.value = 'library'
    settings.value = { ...settings.value, idleStation: 30 }
    mount()
    const stop = startIdle()
    vi.advanceTimersByTime(31_000)
    expect(activeTab.value).toBe('station')
    expect(pageUnder.value).toBe('library')
    act(() => void (activeTab.value = 'library'))
    act(() => void (settings.value = { ...settings.value, idleStation: 0 }))
    vi.advanceTimersByTime(5 * 60_000)
    expect(activeTab.value).toBe('library')
    stop()
    vi.useRealTimers()
  })
})
