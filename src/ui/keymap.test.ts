import { describe, expect, it } from 'vitest'
import { TAB_IDS } from '../core/types'
import { digitTab, editPrompt, resolveGlobal, type KeyEv } from './keymap'

const k = (key: string, extra: Partial<KeyEv> = {}): KeyEv => ({ key, ctrl: false, shift: false, alt: false, meta: false, ...extra })

describe('page digits', () => {
  it('1-3 are page keys, at once', () => {
    for (const d of '123') expect(digitTab(k(d))).toBe(Number(d))
  })
  it('4-9 and 0 are not page keys', () => {
    for (const d of '0456789') expect(digitTab(k(d))).toBeNull()
  })
  it('modified digits are left alone', () => {
    expect(digitTab(k('1', { ctrl: true }))).toBeNull()
    expect(digitTab(k('2', { alt: true }))).toBeNull()
    expect(digitTab(k('3', { meta: true }))).toBeNull()
  })
  it('there are three pages (Now playing is a sheet over them)', () => expect(TAB_IDS).toEqual(['discover', 'library', 'settings']))
})

describe('global map', () => {
  const cases: [string, Partial<KeyEv>, string][] = [
    ['j', {}, 'cursor.down'],
    ['ArrowUp', {}, 'cursor.up'],
    ['g', {}, 'cursor.top'],
    ['G', { shift: true }, 'cursor.bottom'],
    ['d', { ctrl: true }, 'page.down'],
    ['u', { ctrl: true }, 'page.up'],
    ['Tab', {}, 'tab.next'],
    ['Tab', { shift: true }, 'tab.prev'],
    ['/', {}, 'query.focus'],
    [':', { shift: true }, 'prompt.command'],
    ['?', { shift: true }, 'keys.toggle'],
    ['Enter', {}, 'play.selected'],
    [' ', {}, 'pause.toggle'],
    ['s', {}, 'list.focus'],
    ['S', {}, 'stop'],
    ['n', {}, 'next'],
    ['p', {}, 'prev'],
    ['+', { shift: true }, 'vol.up'],
    ['=', {}, 'vol.up'],
    ['-', {}, 'vol.down'],
    ['M', { shift: true }, 'mute'], // mute moved to M (spec §29)
    ['r', {}, 'refresh'],
    ['R', { shift: true }, 'rec.toggle'],
    ['a', {}, 'fav.toggle'],
    ['A', { shift: true }, 'fav.addPlaying'],
    ['d', {}, 'fav.remove'],
    ['v', {}, 'viz.next'],
    ['V', { shift: true }, 'viz.prev'],
    ['c', {}, 'viz.auto'],
    ['t', {}, 'theme.next'],
    ['T', { shift: true }, 'theme.prev'],
    ['y', {}, 'link.copy'],
    ['Y', { shift: true }, 'url.copy'],
    ['o', {}, 'homepage.open'],
    ['f', {}, 'viz.fullscreen'],
    ['F', { shift: true }, 'viz.fullscreen'],
    ['m', {}, 'map.focus'], // m focuses the map
  ]
  for (const [key, extra, action] of cases) {
    it(`${extra.ctrl ? 'Ctrl-' : ''}${extra.shift && key === 'Tab' ? 'Shift-' : ''}${key} -> ${action}`, () => {
      expect(resolveGlobal(k(key, extra))).toBe(action)
    })
  }

  it('ignores unknown keys and browser shortcuts', () => {
    expect(resolveGlobal(k('x'))).toBeNull()
    expect(resolveGlobal(k('F5'))).toBeNull()
    expect(resolveGlobal(k('r', { ctrl: true }))).toBeNull()
    expect(resolveGlobal(k('j', { alt: true }))).toBeNull()
    expect(resolveGlobal(k('c', { meta: true }))).toBeNull()
  })
})

describe('prompt editing', () => {
  it('appends printable keys', () => {
    expect(editPrompt('vo', k('l'))).toBe('vol')
    expect(editPrompt('', k(' '))).toBe(' ')
  })
  it('backspace, ctrl-u, ctrl-w', () => {
    expect(editPrompt('vol', k('Backspace'))).toBe('vo')
    expect(editPrompt('theme scope', k('u', { ctrl: true }))).toBe('')
    expect(editPrompt('theme scope', k('w', { ctrl: true }))).toBe('theme ')
    expect(editPrompt('theme ', k('w', { ctrl: true }))).toBe('')
  })
  it('does not treat named keys or shortcuts as text', () => {
    expect(editPrompt('x', k('ArrowLeft'))).toBeNull()
    expect(editPrompt('x', k('a', { ctrl: true }))).toBeNull()
    expect(editPrompt('x', k('a', { meta: true }))).toBeNull()
  })
})

describe('volume keys, and zoom on the focused map', () => {
  const key = (key: string, extra: Partial<KeyEv> = {}) => ({ ...k(key, extra), count: 1 })

  it('+ = - are volume everywhere except the focused Discover map, where they zoom (z and Z too)', async () => {
    const { activeTab, settings, DEFAULT_SETTINGS } = await import('../core/store')
    const { searchFocus } = await import('./state')
    const { mapView } = await import('../discover/map/state')
    const { dispatchKey } = await import('./keymap')
    settings.value = { ...DEFAULT_SETTINGS, volume: 0.5, muted: true }
    activeTab.value = 'discover'
    // list focused: volume
    searchFocus.value = 'list'
    const zoom0 = mapView.value.zoom
    expect(dispatchKey(key('+', { shift: true }))).toBe(true)
    expect(settings.value.volume).toBe(0.55)
    expect(settings.value.muted).toBe(false) // changing the volume unmutes
    expect(dispatchKey(key('-'))).toBe(true)
    expect(dispatchKey(key('-'))).toBe(true)
    expect(settings.value.volume).toBe(0.45)
    expect(dispatchKey(key('='))).toBe(true)
    expect(settings.value.volume).toBe(0.5)
    expect(mapView.value.zoom).toBe(zoom0)
    // map focused: zoom, volume untouched
    searchFocus.value = 'map'
    expect(dispatchKey(key('+', { shift: true }))).toBe(true)
    expect(dispatchKey(key('='))).toBe(true)
    expect(settings.value.volume).toBe(0.5)
    await new Promise((r) => setTimeout(r, 400))
    const zoomIn = mapView.value.zoom
    expect(zoomIn).toBeGreaterThan(zoom0)
    expect(dispatchKey(key('-'))).toBe(true)
    expect(settings.value.volume).toBe(0.5)
    await new Promise((r) => setTimeout(r, 400))
    expect(mapView.value.zoom).toBeLessThan(zoomIn)
    const zoomOut = mapView.value.zoom
    expect(dispatchKey(key('z'))).toBe(true)
    await new Promise((r) => setTimeout(r, 400))
    expect(mapView.value.zoom).toBeGreaterThan(zoomOut)
    // another tab: volume again
    searchFocus.value = 'map'
    activeTab.value = 'library'
    expect(dispatchKey(key('-'))).toBe(true)
    expect(settings.value.volume).toBe(0.45)
    searchFocus.value = 'list'
    activeTab.value = 'discover'
  })

  it('Alt-Up and Alt-Down are volume keys that also work while typing', async () => {
    const { altVolumeDelta } = await import('./keymap')
    expect(altVolumeDelta(k('ArrowUp', { alt: true }))).toBe(0.05)
    expect(altVolumeDelta(k('ArrowDown', { alt: true }))).toBe(-0.05)
    expect(altVolumeDelta(k('ArrowUp'))).toBe(0)
    expect(altVolumeDelta(k('ArrowUp', { alt: true, ctrl: true }))).toBe(0)
    expect(altVolumeDelta(k('a', { alt: true }))).toBe(0)
  })
})

describe('a button clicked with the mouse gives its focus back', () => {
  it('so the next Enter goes to the page, not to that button; keyboard activation keeps the focus', async () => {
    const { initKeymap } = await import('./keymap')
    const stop = initKeymap()
    const b = document.createElement('button')
    document.body.appendChild(b)
    try {
      b.focus()
      b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })) // a mouse click
      expect(document.activeElement).not.toBe(b)
      b.focus()
      b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })) // Enter or Space on it
      expect(document.activeElement).toBe(b)
    } finally {
      b.remove()
      stop()
    }
  })
})

describe('shortcuts on a Russian or Hebrew layout (user, 2026-12-27)', () => {
  it('a non-Latin character falls back to the physical key, read as on a US layout', async () => {
    const { shortcutKey } = await import('./keymap')
    expect(shortcutKey('о', 'KeyJ', false)).toBe('j') // Russian J key
    expect(shortcutKey('О', 'KeyJ', true)).toBe('J')
    expect(shortcutKey('ח', 'KeyJ', false)).toBe('j') // Hebrew J key
    expect(shortcutKey('.', 'Slash', false)).toBe('.') // a Latin character is left as typed
    expect(shortcutKey(',', 'Slash', true)).toBe(',')
    expect(shortcutKey('ץ', 'Period', false)).toBe('.') // Hebrew final tsadi on the . key
    expect(shortcutKey('№', 'Digit3', true)).toBe('#')
    expect(shortcutKey('х', 'BracketLeft', false)).toBe('[')
    expect(shortcutKey('Ж', 'Semicolon', true)).toBe(':')
    expect(shortcutKey('Enter', 'Enter', false)).toBe('Enter') // named keys untouched
    expect(shortcutKey('j', 'KeyJ', false)).toBe('j')
  })
  it('j moves the list on a Russian layout, through the real key handler', async () => {
    const { initKeymap } = await import('./keymap')
    const store = await import('../core/store')
    const stop = initKeymap()
    try {
      store.activeTab.value = 'library'
      store.favorites.value = [1, 2, 3].map((i) => ({ station: { uuid: `u${i}`, name: `S${i}`, url: 'https://x/s', tags: [] }, addedAt: i }))
      store.cursors.value = {}
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'о', code: 'KeyJ', bubbles: true }))
      expect(store.cursors.value['library']).toBe(1)
    } finally {
      stop()
    }
  })
})
