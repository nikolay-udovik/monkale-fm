// Full screen uses the same Visualizer modes as the Station page, panel included (spec §29).
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, mode, nowPlaying, settings, status, vizFullscreen } from '../core/store'
import { kv } from '../core/storage'
import type { KeyInput, Station } from '../core/types'
import { viewport } from '../ui/mobile'
import { dispatchKey } from '../ui/keymap'
import { KEY_SECTIONS, visibleRows } from '../ui/Help'
import { initWallpaper, wallpaperSettings } from '../ui/wallpaper'
import { roomStation } from '../social/engine'
import { VizFullscreen, fsOnKey } from './Fullscreen'
import { PANEL_ID, VIZ_IDS } from './modes'
import { FS_SIDE_KEY, fsSide, setFsSide } from './layout'

const key = (k: string): KeyInput => ({ key: k, ctrl: false, shift: k !== k.toLowerCase(), alt: false, meta: false, count: 1 })
const STATION: Station = { uuid: 'u-1', name: 'Radio Test', url: 'https://example.test/s', countrycode: 'DE', country: 'Germany', codec: 'mp3', bitrate: 128, tags: [] }
const play = () => act(() => void (nowPlaying.value = { ...IDLE_NOW_PLAYING, station: STATION, state: 'playing', access: 'cors', startedAt: Date.now() - 65_000, title: 'Some Artist - Some Track' }))
const redraw = () => act(() => render(<VizFullscreen />, root))

let root: HTMLElement
beforeEach(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  viewport.value = { w: 1280, h: 800, coarse: false }
  settings.value = { ...DEFAULT_SETTINGS }
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  vizFullscreen.value = true
  setFsSide(true)
  root = document.createElement('div')
  document.body.appendChild(root)
  act(() => render(<VizFullscreen />, root))
})
afterEach(() => {
  act(() => render(null, root))
  root.remove()
  vizFullscreen.value = false
  settings.value = { ...DEFAULT_SETTINGS }
  wallpaperSettings.value = {}
  roomStation.value = null
  mode.value = 'normal'
})

describe('full screen: saving the Visualizer as the default', () => {
  const mark = () => root.querySelector('.mr-box__title .viz-default, .mr-box__title .viz-default-btn') as HTMLElement
  it('shows a muted ★ default while the mode on screen is the default', () => {
    expect(mark().textContent).toBe('★ default')
    expect(root.querySelector('.mr-box__title .viz-default')).not.toBeNull()
    expect(root.querySelector('.mr-box__title button.viz-default-btn')).toBeNull()
  })
  it('shows [★] set as default when it is not, and clicking saves it with the message', () => {
    act(() => void (settings.value = { ...settings.value, vizMode: 'scope' }))
    const b = root.querySelector('.mr-box__title button.viz-default-btn') as HTMLButtonElement
    expect(b.textContent).toBe('★ set as default')
    expect(b.getAttribute('data-key')).toBe('D') // shown with ?
    act(() => b.click())
    expect(settings.value.vizDefault).toBe('scope')
    expect(status.value?.text).toBe('scope is now your default Visualizer')
    expect(mark().textContent).toBe('★ default')
  })
  it('the key D saves from full screen', () => {
    act(() => void (settings.value = { ...settings.value, vizMode: 'plasma' }))
    act(() => void dispatchKey(key('D')))
    expect(settings.value.vizDefault).toBe('plasma')
  })
})

describe('full-screen Visualizer', () => {
  const title = () => root.querySelector('.mr-box__title')!
  it('names the mode in the title as one control line, [v] first; no separate mode list (the title picks the mode)', () => {
    expect(title().textContent).toBe('[v] Visualizer · ‹ panel › · ★ default · ⟳ auto off')
    expect(title().querySelector('[data-winkey]')!.getAttribute('data-winkey')).toBe('v')
    expect(root.querySelector('.viz-modes, .viz-mode')).toBeNull()
    expect(root.querySelector('.viz-canvas')).not.toBeNull() // the panel is one canvas, like any mode
  })

  it('the ‹ › buttons step the mode (V and v), the panel included in the cycle', () => {
    const [prev, next] = [...title().querySelectorAll('.viz-step')] as HTMLButtonElement[]
    expect([prev.textContent, next.textContent]).toEqual(['‹', '›'])
    expect([prev.getAttribute('data-key'), next.getAttribute('data-key')]).toEqual(['V', 'v'])
    act(() => next.click())
    expect(settings.value.vizMode).toBe(VIZ_IDS[1])
    expect(title().textContent).toContain(`‹ ${VIZ_IDS[1]} ›`)
    act(() => prev.click())
    expect(settings.value.vizMode).toBe(PANEL_ID)
    act(() => prev.click())
    expect(settings.value.vizMode).toBe(VIZ_IDS[VIZ_IDS.length - 1])
  })

  it('⟳ auto toggles the auto-cycle: accent when on, muted when off', () => {
    const auto = () => title().querySelector('.viz-auto') as HTMLButtonElement
    expect(auto().textContent).toBe('⟳ auto off')
    expect(auto().classList.contains('is-on')).toBe(false)
    expect(auto().getAttribute('data-key')).toBe('c')
    act(() => auto().click())
    expect(settings.value.vizAutoCycle).toBe(true)
    expect(auto().textContent).toBe('⟳ auto on')
    expect(auto().classList.contains('is-on')).toBe(true)
    expect(auto().getAttribute('aria-pressed')).toBe('true')
    act(() => auto().click())
    expect(settings.value.vizAutoCycle).toBe(false)
  })

  it('the right side is [h] hide side and [ ✕ exit ]: no [w], no AUTO badge, no panel/show button', () => {
    const right = root.querySelector('.mr-box__right')!
    expect(right.textContent).toBe('[h] hide side [ ✕ exit ]')
    act(() => void (settings.value = { ...settings.value, vizMode: 'scope', vizAutoCycle: true }))
    expect(root.querySelector('.mr-box__right')!.textContent).toBe('[h] hide side [ ✕ exit ]')
    expect(root.querySelector('[data-winkey="w"]')).toBeNull()
    expect(root.textContent).not.toMatch(/\[w\]/)
    expect(root.textContent).not.toMatch(/show: /)
  })

  it('the side column: the Now Playing card, and the waveform and Level meter for a show mode; no Room with Social off', () => {
    expect(root.querySelector('.viz-fs__wave')).toBeNull() // the Panel already draws both
    act(() => void (settings.value = { ...settings.value, vizMode: 'scope' }))
    expect(root.querySelectorAll('.viz-fs__side .mr-box').length).toBe(3)
    expect(root.querySelector('.viz-fs__side .viz-fs__wave canvas')).not.toBeNull()
    act(() => void (settings.value = { ...settings.value, vizMode: 'oscillo' }))
    expect(root.querySelector('.viz-fs__wave')).toBeNull() // the big box is the waveform already
    expect(root.querySelector('.viz-fs__side')!.classList.contains('has-room')).toBe(false)
  })
})

describe('full screen: wallpaper behind it (spec §22)', () => {
  it('draws the active wallpaper layer inside the overlay, and none without one', () => {
    settings.value = { ...DEFAULT_SETTINGS, theme: 'sakura' }
    wallpaperSettings.value = {}
    initWallpaper() // keeps `has-wallpaper` on <html> in step
    expect(document.documentElement.classList.contains('has-wallpaper')).toBe(true)
    redraw()
    expect(root.querySelector('.viz-fs > .mr-wall')).not.toBeNull()
    settings.value = { ...DEFAULT_SETTINGS, theme: 'magenta' }
    wallpaperSettings.value = { source: 'none' }
    redraw()
    expect(document.documentElement.classList.contains('has-wallpaper')).toBe(false)
    expect(root.querySelector('.viz-fs .mr-wall')).toBeNull()
  })

  it('the boxes use the wallpaper panel treatment, and the Visualizer canvas has no solid fill', () => {
    const css = readFileSync('src/ui/wallpaper/wallpaper.css', 'utf8')
    expect(css).toMatch(/html\.has-wallpaper \.mr-box[^{]*\{ background: var\(--panel\); \}/s)
    const painter = readFileSync('src/viz/painter.ts', 'utf8')
    expect(painter).toContain('g.clearRect(0, 0, this.W, this.H)') // transparent canvas: the box (translucent under a wallpaper) shows through
  })
})

describe('full screen: now-playing card', () => {
  it('shows cover, flag and name, track, facts, access, time and the action row with key labels', () => {
    play()
    redraw()
    const card = root.querySelector('.viz-npbox')!
    expect(card.querySelector('.mr-box__title')!.textContent).toBe('Now playing')
    expect(card.querySelector('.mr-cover')).not.toBeNull()
    expect(card.querySelector('.viz-np__name')!.textContent).toContain('Radio Test')
    expect(card.querySelector('.viz-np__name')!.textContent).toContain('🇩🇪')
    expect(card.querySelector('.viz-np__title')!.textContent).toBe('Some Artist - Some Track')
    expect(card.querySelector('.viz-np__meta')!.textContent).toBe('MP3 · 128k · Germany')
    expect(card.querySelector('.viz-np__time')!.textContent).toMatch(/^\d+:\d\d$/)
    expect(card.textContent).toContain('EQ+VIZ')
    expect([...card.querySelectorAll('.viz-np__act')].map((b) => b.getAttribute('data-key'))).toEqual(['a', 'l', 'y', 'R'])
  })

  it('says "no title" when the stream sends none, and wraps instead of clipping', () => {
    act(() => void (nowPlaying.value = { ...IDLE_NOW_PLAYING, station: STATION, state: 'playing', access: 'cors', startedAt: Date.now() }))
    expect([...root.querySelectorAll('.viz-np__act')].map((b) => b.getAttribute('data-key'))).toEqual(['a', 'y', 'R']) // no title: nothing to like, no ♡
    expect(root.querySelector('.viz-npbox .tone-muted')!.textContent).toBe('no title')
    const css = readFileSync('src/viz/viz.css', 'utf8')
    expect(css).toMatch(/\.viz-np__name \{[^}]*overflow-wrap: anywhere/)
    expect(css).not.toMatch(/\.viz-np__(name|title) \{[^}]*nowrap/)
  })
})

describe('full screen: Station Room', () => {
  it('Social on: who is here plus the Room, last in the column (under the card, the waveform and the level), titled [i] Station Room', () => {
    play()
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    redraw()
    const box = root.querySelector('.viz-fs__side .viz-roombox')!
    expect(box.querySelector('.mr-box__title')!.textContent).toBe('[i] Station Room')
    expect(box.querySelector('.mr-soc__here')).not.toBeNull()
    expect(box.querySelector('.mr-soc__room .mr-soc__input input')).not.toBeNull()
    expect(box.querySelector('.mr-soc__off')).toBeNull()
    const order = [...root.querySelectorAll('.viz-fs__side > .mr-box')].map((b) => b.className)
    expect(order[0]).toContain('viz-npbox')
    expect(order[order.length - 1]).toContain('viz-roombox')
  })

  it('Social off: no Room box and no off card at all', () => {
    play()
    redraw()
    expect(root.querySelector('.viz-roombox')).toBeNull()
    expect(root.querySelector('.mr-soc__off')).toBeNull()
    expect(root.textContent).not.toContain('Station Room')
    expect(fsOnKey(key('i'))).toBe(false)
  })

  it('i focuses the chat input in full screen (and brings a hidden panel back)', () => {
    vi.useFakeTimers()
    try {
      play()
      roomStation.value = { uuid: STATION.uuid, name: STATION.name }
      settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
      redraw()
      expect(fsOnKey(key('i'))).toBe(true)
      expect(document.activeElement).toBe(root.querySelector('.viz-roombox .mr-soc__input input'))
      expect(mode.value).toBe('insert')
      ;(document.activeElement as HTMLElement).blur()
      act(() => void setFsSide(false))
      expect(root.querySelector('.viz-roombox')).toBeNull()
      act(() => void fsOnKey(key('i')))
      expect(fsSide.value).toBe(true)
      act(() => void vi.advanceTimersByTime(100))
      expect(document.activeElement).toBe(root.querySelector('.viz-roombox .mr-soc__input input'))
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('full screen: the h side-panel toggle', () => {
  const btn = () => root.querySelector('.mr-box__right [data-winkey="h"]')!.closest('button') as HTMLButtonElement

  it('h hides the side column and shows it again; the Visualizer title keeps the mode name and the v and w keys', () => {
    play()
    expect(root.querySelector('.viz-fs__side')).not.toBeNull()
    expect(btn().textContent).toBe('[h] hide side')
    act(() => void dispatchKey(key('h')))
    expect(root.querySelector('.viz-fs__side')).toBeNull()
    expect(root.querySelector('.viz-fs')!.classList.contains('is-solo')).toBe(true)
    expect(btn().textContent).toBe('[h] show side')
    expect(root.querySelector('.mr-box__title')!.textContent).toMatch(/^\[v\] Visualizer · ‹ panel ›/)
    expect(root.querySelector('.mr-box__right')!.textContent).toBe('[h] show side [ ✕ exit ]')
    act(() => void dispatchKey(key('h')))
    expect(root.querySelector('.viz-fs__side')).not.toBeNull()
  })

  it('the button toggles too, and the choice is remembered in mr:v1:fs-side', () => {
    expect(FS_SIDE_KEY).toBe('mr:v1:fs-side')
    act(() => btn().click())
    expect(fsSide.value).toBe(false)
    expect(kv.getItem('mr:v1:fs-side')).toBe('0')
    act(() => btn().click())
    expect(kv.getItem('mr:v1:fs-side')).toBe('1')
  })

  it('h does nothing outside full screen', () => {
    vizFullscreen.value = false
    expect(fsOnKey(key('h'))).toBe(false)
  })

  it('the stored choice is read at load: "0" means hidden', async () => {
    kv.setItem('mr:v1:fs-side', '0')
    vi.resetModules()
    const layout = await import('./layout')
    expect(layout.fsSide.value).toBe(false)
    kv.setItem('mr:v1:fs-side', '1')
  })
})

describe('full screen: help', () => {
  it(':help lists h (side column) and the Station Room in full screen, and no w', () => {
    const rows = KEY_SECTIONS.flatMap((sec) => sec.rows)
    expect(rows.some(([keys, what]) => keys.includes('h') && /full screen.*side column/.test(what))).toBe(true)
    expect(rows.some(([, what]) => /full screen.*Station Room/.test(what))).toBe(true)
    expect(rows.some(([keys]) => keys.includes('w') && keys.length === 1)).toBe(false) // w is gone; only Diagnostics keeps `w G`
    expect(rows.some(([, what]) => /\[w\]|last show mode/.test(what))).toBe(false)
    expect(rows.some(([keys, what]) => keys.includes('v') && keys.includes('c') && /panel is one of them/.test(what))).toBe(true)
  })
})

describe('full screen: hidden chat panels', () => {
  it('Social off: the side column holds no Room and no off card, and `i` is no key', () => {
    play()
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: false }
    redraw()
    expect(root.querySelector('.viz-roombox')).toBeNull()
    expect(root.querySelector('.mr-soc__off')).toBeNull()
    const side = [...root.querySelectorAll('.viz-fs__side > .mr-box')].map((b) => b.className)
    expect(side[0]).toContain('viz-npbox')
    expect(side.some((c) => c.includes('viz-roombox'))).toBe(false)
    expect(fsOnKey(key('i'))).toBe(false)
    expect(root.querySelector('.viz-fs__side')).not.toBeNull() // the column stays, with Now Playing and the modes
  })

  it('Social mode on brings the Room back', () => {
    play()
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    redraw()
    expect(root.querySelector('.viz-roombox .mr-soc__room')).not.toBeNull()
  })

  it(':help drops the Station Room rows while hidden and keeps the map one', () => {
    const rows = KEY_SECTIONS.flatMap((sec) => visibleRows(sec.rows, false))
    expect(rows.some(([, what]) => /Station Room/.test(what))).toBe(false)
    expect(rows.some(([, what]) => /full screen \(h hides its side column\)/.test(what))).toBe(true)
    expect(KEY_SECTIONS.flatMap((sec) => visibleRows(sec.rows, true)).some(([, what]) => /write in the Station Room/.test(what))).toBe(true)
  })
})
