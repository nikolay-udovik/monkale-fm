import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { DEFAULT_SETTINGS, activeTab, disclaimerOpen, helpOpen, mode, settings, status, vizFullscreen } from '../core/store'
import { leaveSearching, liveNowOn, setRegion, setSearching } from '../discover/map/state'
import { setDiscoverView } from '../discover/map/state'
import { eqDrawerOpen } from '../station/state'
import { fitGuide, guideCols, guideFocus, keyGuide, type GuideFocus } from './keyGuide'
import { keysShown, settingsFocus, settingsSection } from './state'
import { STATUS_HOLD_MS, StatusLine } from './StatusLine'
import { BUILD_COMMIT } from '../core/build'
import { viewport } from './mobile'
import type { TabId } from '../core/types'

const text = (page: TabId, focus: GuideFocus) => keyGuide(page, focus).map((i) => `${i.keys} ${i.label}`).join(' · ')

describe('keyGuide', () => {
  it('is never empty, and has no hint-mode or `? help` tail (the status line has `? keys` itself)', () => {
    const pages: TabId[] = ['discover', 'library', 'station', 'settings']
    const foci: GuideFocus[] = ['list', 'search', 'live', 'map', 'filters', 'query', 'panel', 'eq', 'chat', 'room', 'nav', 'section', 'log', 'edit', 'command', 'help', 'disclaimer', 'modal', 'fullscreen']
    for (const p of pages)
      for (const f of foci) {
        const g = keyGuide(p, f)
        expect(g.length, `${p}:${f}`).toBeGreaterThan(0)
        expect(g.some((i) => i.label === 'hints' || i.label === 'help'), `${p}:${f}`).toBe(false)
      }
  })

  it('Discover list: `[ ] tabs · j/k move · Enter play · …` and `/ search` while browsing', () => {
    expect(text('discover', 'list')).toMatch(/^\[ \] tabs · j\/k move · Enter play · a ♥ · y share · \/ search · m map/)
    expect(text('discover', 'list')).not.toContain('Esc map')
    expect(text('discover', 'list')).not.toContain('L live')
  })

  it('Discover while searching: `Esc map` instead of `/ search`', () => {
    expect(text('discover', 'search')).toMatch(/^\[ \] tabs · j\/k move · Enter play · a ♥ · Tab filters · Esc map/)
    expect(text('discover', 'search')).not.toContain('/ search')
    expect(text('discover', 'query')).toContain('Esc map')
    expect(text('discover', 'filters')).toContain('Enter toggle')
    expect(text('discover', 'filters')).toContain('Esc map')
  })

  it('the other Discover regions', () => {
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true } // the chat key shows with Social mode on
    expect(text('discover', 'map')).toContain('+/- zoom')
    expect(text('discover', 'map')).toContain('←↑↓→ pan')
    expect(text('discover', 'live')).toMatch(/^\[ \] tabs · j\/k move · Enter join/)
    expect(text('discover', 'live')).toContain('i chat')
    expect(text('discover', 'live')).toContain('r refresh') // Live: ask the relays again
    expect(text('discover', 'list')).not.toContain('r refresh')
    expect(text('discover', 'live')).not.toContain('w map/chat') // the toggle is gone (spec §29)
    expect(text('discover', 'list')).toContain('m map')
    expect(text('library', 'list')).toContain('m map')
    expect(text('station', 'panel')).not.toMatch(/\bw\b/)
    expect(text('station', 'panel')).toContain('c auto')
    expect(text('discover', 'query')).toContain('Enter take the top row')
    settings.value = { ...DEFAULT_SETTINGS }
  })

  it('every page with sub-tabs starts its guide with `[ ] tabs`', () => {
    for (const t of [text('discover', 'list'), text('discover', 'live'), text('library', 'list')]) expect(t.startsWith('[ ] tabs')).toBe(true)
    expect(text('settings', 'nav')).not.toContain('[ ]')
    expect(text('station', 'panel')).not.toContain('[ ]') // Panel | Show sub-tabs are gone
  })

  it('Library, Station and Settings have their own guides', () => {
    expect(text('library', 'list')).toMatch(/^\[ \] tabs · j\/k move · Enter play · a\/d ♥/)
    expect(text('station', 'panel')).toContain('e EQ')
    expect(text('station', 'panel')).toContain('f full screen')
    expect(text('station', 'eq')).toContain('h/l band')
    expect(text('station', 'chat')).toContain('Enter send')
    expect(text('settings', 'nav')).toContain('j/k section')
    expect(text('settings', 'section')).toContain('Enter toggle')
    expect(text('settings', 'log')).toContain('w follow')
  })

  it('the modals say how to leave', () => {
    expect(text('library', 'help')).toContain('Esc close')
    expect(text('station', 'modal')).toContain('Esc close')
    expect(text('discover', 'disclaimer')).toContain('Enter accept')
    expect(text('discover', 'fullscreen')).toContain('f exit')
  })

  it('full screen lists the side-column keys: h hides or shows it, i writes in the Room', () => {
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    const t = text('station', 'fullscreen')
    expect(t).toContain('h hide side')
    expect(t).not.toMatch(/\bw\b/)
    expect(t).toContain('i chat')
    settings.value = { ...DEFAULT_SETTINGS }
  })

  it('an unknown pair falls back to the page default', () => {
    expect(text('station', 'map')).toBe(text('station', 'panel'))
    expect(text('settings', 'list')).toBe(text('settings', 'nav'))
  })
})

describe('fitGuide', () => {
  const g = keyGuide('discover', 'list')
  it('keeps everything when there is room, or when the width is unknown', () => {
    expect(fitGuide(g, 500)).toEqual(g)
    expect(fitGuide(g, 0)).toEqual(g)
  })
  it('drops items from the end until it fits, but keeps the first', () => {
    const cols = guideCols(g) - 20
    const f = fitGuide(g, cols)
    expect(f.length).toBeLessThan(g.length)
    expect(guideCols(f)).toBeLessThanOrEqual(cols)
    expect(f).toEqual(g.slice(0, f.length)) // a prefix
    expect(fitGuide(g, 5).map((i) => i.keys)).toEqual(['[ ]'])
  })
})

describe('guideFocus', () => {
  afterEach(() => {
    activeTab.value = 'library'
    mode.value = 'normal'
    helpOpen.value = false
    disclaimerOpen.value = false
    vizFullscreen.value = false
    eqDrawerOpen.value = false
    settingsFocus.value = 'nav'
    settingsSection.value = 'appearance'
    setDiscoverView('search')
    leaveSearching()
    setRegion('list')
  })

  it('follows the page, the focused region and the input mode', () => {
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    activeTab.value = 'library'
    expect(guideFocus()).toEqual({ page: 'library', focus: 'list' })
    activeTab.value = 'discover'
    setRegion('map')
    expect(guideFocus().focus).toBe('map')
    setRegion('filters')
    expect(guideFocus().focus).toBe('filters')
    leaveSearching()
    expect(guideFocus().focus).toBe('list')
    setSearching(true) // searching: the list says `Esc map`
    expect(guideFocus().focus).toBe('search')
    leaveSearching()
    setDiscoverView('live')
    expect(liveNowOn.value).toBe(true)
    expect(guideFocus().focus).toBe('live')
    // the chat window: its region has the message keys; the focused input has the typing keys
    setRegion('chat')
    expect(guideFocus().focus).toBe('room')
    expect(text('discover', 'room')).toMatch(/^j\/k message · i write · x mute · Enter join/)
    mode.value = 'insert'
    expect(guideFocus().focus).toBe('chat')
    expect(text('discover', 'chat')).toBe('Enter send · Ctrl-e emoji · Esc leave')
    mode.value = 'normal'
    setRegion('list')
    activeTab.value = 'station'
    expect(guideFocus().focus).toBe('panel')
    eqDrawerOpen.value = true
    expect(guideFocus().focus).toBe('eq')
    mode.value = 'insert'
    expect(guideFocus().focus).toBe('edit') // the EQ's save-as input
    eqDrawerOpen.value = false
    expect(guideFocus().focus).toBe('chat')
    mode.value = 'normal'
    activeTab.value = 'settings'
    expect(guideFocus().focus).toBe('nav')
    settingsFocus.value = 'section'
    expect(guideFocus().focus).toBe('section')
    settingsSection.value = 'log'
    expect(guideFocus().focus).toBe('log')
    mode.value = 'command'
    expect(guideFocus().focus).toBe('command')
    mode.value = 'normal'
    helpOpen.value = true
    expect(guideFocus().focus).toBe('help')
    settings.value = { ...DEFAULT_SETTINGS }
  })
})

describe('the status line (spec §28, §29): MODE │ message │ [?] keys │ [:] commands (no social item)', () => {
  let root: HTMLElement
  afterEach(() => {
    render(null, root)
    root.remove()
    status.value = null
    keysShown.value = false
    activeTab.value = 'library'
    viewport.value = { w: 1280, h: 800, coarse: false }
  })
  const mount = () => {
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<StatusLine />, root))
  }
  const msg = () => root.querySelector('.mr-status__msg')!

  it('with the key labels off the message area is empty: no context keys', () => {
    mount()
    expect(root.querySelector('.mr-guide')).toBeNull()
    expect(msg().textContent).toBe('')
  })

  it('has the mode, the message area, `[?] keys`, and `[:] commands`, in that order, with no `social` item', () => {
    mount()
    const kids = [...root.querySelector('.mr-status')!.children]
    expect(kids[0]!.classList.contains('mr-mode')).toBe(true)
    expect(kids[1]!.classList.contains('mr-status__msg')).toBe(true)
    const right = [...kids[2]!.children].map((c) => c.textContent?.trim())
    expect(right).toEqual(['? keys', ': commands', BUILD_COMMIT]) // the badges draw the brackets; the build sits in the far corner
    expect(root.textContent).not.toMatch(/social/i)
  })

  it('`? keys` toggles the labels and shows reverse video while on', () => {
    mount()
    const sw = root.querySelector('.mr-keysw')!
    expect(sw.classList.contains('is-on')).toBe(false)
    act(() => void (sw.parentElement as HTMLButtonElement).click())
    expect(keysShown.value).toBe(true)
    expect(root.querySelector('.mr-keysw')!.classList.contains('is-on')).toBe(true)
    act(() => void (root.querySelector('.mr-keysw')!.parentElement as HTMLButtonElement).click())
    expect(keysShown.value).toBe(false)
  })

  it('with them on, the message area shows the context keys (Kbd badges, muted labels); it follows the page', () => {
    activeTab.value = 'library'
    keysShown.value = true
    mount()
    const g = root.querySelector('.mr-guide')!
    expect(g).toBeTruthy()
    expect(g.querySelectorAll('kbd.mr-kbd').length).toBeGreaterThan(3)
    expect(g.querySelectorAll('.tone-muted').length).toBeGreaterThan(3)
    expect(g.textContent).toContain('[ ] tabs')
    expect(g.textContent).not.toContain('hints')
    act(() => void (activeTab.value = 'settings'))
    expect(root.querySelector('.mr-guide')!.textContent).toContain('j/k section')
  })

  it('an info message shows when the labels are off; with them on the keys win, and come back after it', () => {
    mount()
    act(() => void (status.value = { text: 'volume 60%', level: 'info', at: 1 }))
    expect(msg().textContent).toBe('volume 60%')
    act(() => void (keysShown.value = true))
    expect(root.querySelector('.mr-guide')).toBeTruthy()
    act(() => void (keysShown.value = false))
    expect(msg().textContent).toBe('volume 60%')
  })

  it('a warning or error holds the message area while the labels are on, for a while', () => {
    vi.useFakeTimers()
    try {
      keysShown.value = true
      mount()
      act(() => void (status.value = { text: 'stream failed', level: 'error', at: Date.now() }))
      expect(root.querySelector('.mr-guide')).toBeNull()
      expect(msg().textContent).toBe('stream failed')
      act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS + 100))
      expect(root.querySelector('.mr-guide')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('has no HINT mode any more', () => {
    mount()
    expect(root.querySelector('.mr-mode')!.textContent).toBe('NORMAL')
  })

  it('on a phone the key list never shows', () => {
    viewport.value = { w: 390, h: 800, coarse: true }
    keysShown.value = true
    mount()
    expect(root.querySelector('.mr-guide')).toBeNull()
  })
})

describe('keyGuide with the chat panels hidden', () => {
  afterEach(() => {
    settings.value = { ...DEFAULT_SETTINGS }
  })
  it('drops `i` (chat, write) from every guide; keeps it when Social mode is on', () => {
    const pages: TabId[] = ['discover', 'library', 'station', 'settings']
    const foci: GuideFocus[] = ['list', 'live', 'room', 'chat', 'panel', 'fullscreen']
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: false }
    for (const p of pages) for (const f of foci) expect(keyGuide(p, f).some((i) => i.keys === 'i'), `${p}:${f}`).toBe(false)
    expect(text('discover', 'live')).toMatch(/^\[ \] tabs · j\/k move · Enter join/)
    expect(text('fullscreen' as TabId, 'fullscreen')).not.toContain('chat')
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    expect(text('discover', 'live')).toContain('i chat')
  })
})
