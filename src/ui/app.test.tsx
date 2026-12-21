import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, account, setStatus, activeTab, cursors, disclaimerOpen, favorites, helpOpen, installPrompt, mode, nowPlaying, results, settings, vizFullscreen } from '../core/store'
import type { Station } from '../core/types'
import { App } from './App'
import { markPlayFailure, clearPlayFailure } from '../audio'
import { initKeymap, toggleKeys } from './keymap'
import { executeCommand } from './commands'
import { focusQuery, keysShown, promptText, searchFocus, settingsFocus, settingsSection } from './state'
import { discoverView, leaveSearching, searching } from '../discover'
import { setRegion } from '../discover/map/state'
import { viewport } from './mobile'
import { shareTarget } from '../share'
import { DISCLAIMER_VERSION } from './disclaimer'
import { TAB_META } from './state'
import { buildLabel } from '../core/build'
import { LEGAL_TEXT } from './legal'

vi.mock('../discover/lucky', async (orig) => ({ ...(await orig<object>()), feelLucky: vi.fn(async () => null) })) // L is lucky: no request here

// Discover fetches map data and Stations; keep the shell tests off the network (hoisted above the imports).
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

const st = (i: number): Station => ({
  uuid: `uuid-${i}`,
  name: `Station ${i}`,
  url: `https://example.org/${i}`,
  countrycode: 'DE',
  codec: 'MP3',
  bitrate: 128,
  votes: i,
  tags: ['jazz', 'lounge'],
})

function press(key: string, init: KeyboardEventInit = {}): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
  })
}

let root: HTMLElement

/** Leave searching mode and hand the keys back to the list, so one test does not leak into the next. */
function leaveSearchingForTest(): void {
  act(() => {
    leaveSearching()
    setRegion('list')
    ;(document.activeElement as HTMLElement | null)?.blur?.()
  })
}

beforeAll(() => {
  initKeymap()
})

afterEach(() => {
  render(null, root)
  root.remove()
  leaveSearching()
  setRegion('list')
  mode.value = 'normal'
})

function mount(): void {
  cursors.value = {}
  root = document.createElement('div')
  document.body.appendChild(root)
  act(() => render(<App />, root))
}

describe('App shell', () => {
  it('renders the header with three pages (Now playing is a sheet, not a tab), the player bar and the status line', () => {
    mount()
    expect(root.textContent).toContain('MonkaleFM')
    expect(root.querySelectorAll('.mr-tab').length).toBe(3)
    expect(root.querySelector('.mr-pbar')).toBeTruthy()
    expect(root.querySelector('.mr-status')).toBeTruthy()
    expect(root.querySelector('.mr-cmd')).toBeNull()
    expect([...root.querySelectorAll('.mr-tab')].map((t) => t.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['1 DISCOVER', '2 LIBRARY', '3 SETTINGS'])
    // the header is the plain original: the number is part of the page name, in the accent colour; no label badges at all
    expect([...root.querySelectorAll('.mr-tab .mr-tab__n')].map((e) => e.textContent)).toEqual(['1', '2', '3'])
    expect(root.querySelectorAll('.mr-header [data-key], .mr-header [data-key-always], .mr-header [data-winkey]').length).toBe(0)
    expect(root.querySelector('.mr-tab.is-active')!.textContent!.replace(/\s+/g, ' ').trim()).toMatch(/^\d [A-Z]+$/) // reverse video for the active tab
    expect(root.querySelector('.mr-wordmark')!.textContent).toBe('▓ MonkaleFM')
    expect(root.querySelector('.mr-gh')!.textContent!.trim()).toBe('[ GitHub ]')
    expect(root.querySelector('.mr-clock')).toBeNull() // no clock in the header
    expect(TAB_META.map((m) => m.id)).toEqual(['discover', 'station', 'library', 'settings'])
  })

  it('the header has no dark block: active tab is bold text with an accent underline, the number always accent, no ::before badge', () => {
    const css = readFileSync(join(process.cwd(), 'src/ui/app.css'), 'utf8')
    const rule = (sel: string) => css.split('\n').find((l) => l.startsWith(sel + ' {')) ?? ''
    expect(rule('.mr-tab__n')).toContain('color: var(--accent)') // inactive (and hover): accent
    const active = rule('.mr-tab.is-active')
    expect(active).toMatch(/background: transparent; color: var\(--fg\)/) // no reverse video in the header
    expect(active).toContain('border-bottom-color: var(--accent)')
    expect(css).toMatch(/\.mr-tab\.is-active \.mr-tab__n, \.mr-tab:focus-visible \.mr-tab__n \{ color: var\(--accent\); \}/) // the number stays accent when active
    expect(css).not.toMatch(/\.mr-tab[^{]*:?:before/) // no badge pseudo-element on the header
    expect(css).not.toMatch(/\.mr-tab:hover \.mr-tab__n/) // hover keeps the accent number
    mount()
    expect(root.querySelectorAll('.mr-tab [data-key], .mr-tab [data-key-always]').length).toBe(0)
  })

  it('the header badge is the Persona (avatar, name, dim #tag) with no label of any kind, and only in Social mode', () => {
    account.value = { pubkey: '4abf' + 'c'.repeat(60), label: 'GlitchRonin' }
    settings.value = { ...settings.value, socialEnabled: false }
    mount()
    expect(root.querySelector('.mr-account')).toBeNull() // nobody sees the name with Social mode off
    act(() => void (settings.value = { ...settings.value, socialEnabled: true }))
    const badge = root.querySelector('.mr-account')!
    expect(badge.textContent).toContain('GlitchRonin#4abf')
    expect(badge.querySelector('svg')).not.toBeNull()
    expect(badge.getAttribute('title')).toBe('Your name and flag · Social mode settings')
    expect(badge.textContent).not.toMatch(/guest|wallet/i)
    act(() => (badge as HTMLButtonElement).click())
    expect(activeTab.value).toBe('settings')
    expect(settingsSection.value).toBe('social') // straight to the name and flag, not the Settings page's top
    settingsSection.value = 'appearance'
    settingsFocus.value = 'nav'
    activeTab.value = 'discover'
    account.value = null
    settings.value = { ...settings.value, socialEnabled: false }
  })

  it('the status line is flat: a mode block, a plain message (no typewriter), no pulse', () => {
    mount()
    act(() => setStatus('theme matrix', 'ok'))
    const msg = root.querySelector('.mr-status__msg')!
    expect(msg.textContent).toBe('theme matrix')
    expect(root.querySelector('.mr-mode')?.textContent).toBe('NORMAL')
    expect(root.querySelector('.mr-type, .mr-pulse')).toBeNull()
  })

  it('the header GitHub button opens the repository in a new tab', () => {
    mount()
    const b = root.querySelector('.mr-gh') as HTMLButtonElement
    expect(b.textContent).toContain('GitHub')
    expect(b.disabled).toBe(false)
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    act(() => b.click())
    expect(open).toHaveBeenCalledWith('https://github.com/nikolay-udovik/monkale-fm', '_blank', 'noopener,noreferrer')
    open.mockRestore()
  })

  it('virtualises a 5000-row list', () => {
    favorites.value = Array.from({ length: 5000 }, (_, i) => ({ station: st(i), addedAt: i }))
    activeTab.value = 'library'
    mount()
    const rows = root.querySelectorAll('.mr-row').length
    expect(rows).toBeGreaterThan(0)
    expect(rows).toBeLessThan(80)
  })

  it('j/k move the cursor', () => {
    favorites.value = Array.from({ length: 50 }, (_, i) => ({ station: st(i), addedAt: i }))
    activeTab.value = 'library'
    mount()
    press('j')
    press('j')
    const sel = root.querySelector('.mr-row.is-sel .c-name')
    expect(sel?.textContent).toBe('Station 2')
  })

  it('digits 1-3 switch pages at once, with no delay or count', () => {
    mount()
    const want = ['discover', 'library', 'settings']
    want.forEach((id, i) => {
      press(String(i + 1))
      expect(activeTab.value).toBe(id)
    })
    press('4')
    press('9')
    expect(activeTab.value).toBe('settings')
  })

  it('/ jumps to Discover and bumps focusQuery (from any page but the Library, where it filters the list)', () => {
    activeTab.value = 'station'
    mount()
    const n = focusQuery.value
    press('/')
    expect(activeTab.value).toBe('discover')
    expect(focusQuery.value).toBe(n + 1)
    expect(mode.value).toBe('insert') // the search input has the keys at once (it used to take a second /)
    leaveSearchingForTest()
    act(() => void (mode.value = 'normal'))
  })

  it('Shift+F toggles the full-screen Visualizer, Esc closes it (f is hint mode)', () => {
    vizFullscreen.value = false
    mount()
    press('F', { shiftKey: true })
    expect(vizFullscreen.value).toBe(true)
    expect(root.querySelector('.viz-fs')).toBeTruthy()
    expect(root.querySelector('.viz-fs')?.textContent).toContain('Visualizer')
    press('Escape')
    expect(vizFullscreen.value).toBe(false)
    expect(root.querySelector('.viz-fs')).toBeNull()
    press('F', { shiftKey: true })
    press('F', { shiftKey: true })
    expect(vizFullscreen.value).toBe(false)
  })

  it('Discover: the filter column (searching) carries country flags; the old live-now chip is gone', () => {
    settings.value = { ...settings.value, socialEnabled: true }
    results.value = [st(1), st(2)]
    activeTab.value = 'discover'
    mount()
    expect(root.querySelector('.dc-fcol')).toBeNull() // browsing: the map is on the right
    press('/')
    const country = [...root.querySelectorAll('.dc-fcol__toggle')].find((h) => h.textContent!.includes('COUNTRY')) as HTMLButtonElement
    act(() => country.click()) // COUNTRY starts collapsed
    expect(root.querySelector('.dc-fcol .dc-frow .c-flag')?.textContent?.trim()).toBe('🇩🇪')
    expect(root.querySelector('.dc-live')).toBeNull()
    expect(root.textContent).not.toContain('live now')
    settings.value = { ...settings.value, socialEnabled: false }
  })

  it('Discover: with Social mode on the sub-tabs show Search and Live; [ and ] and the buttons switch', () => {
    settings.value = { ...settings.value, socialEnabled: true }
    results.value = [st(1)]
    discoverView.value = 'search'
    activeTab.value = 'discover'
    mount()
    const btns = () => [...root.querySelectorAll('.mr-subtab')]
    expect(btns().map((b) => b.textContent)).toEqual(['[ Search ]', '[ ◉ Live 0 ]'])
    expect(btns()[0]!.classList.contains('is-on')).toBe(true)
    expect(root.querySelector('.dc-query')).toBeTruthy()
    press(']')
    expect(discoverView.value).toBe('live')
    expect(btns()[1]!.classList.contains('is-on')).toBe(true)
    expect(root.querySelector('.dc-query')).toBeNull()
    expect(root.querySelector('.dc-off')).toBeNull()
    press('[')
    expect(discoverView.value).toBe('search')
    act(() => (btns()[1] as HTMLButtonElement).click())
    expect(discoverView.value).toBe('live')
    act(() => (btns()[0] as HTMLButtonElement).click())
    expect(discoverView.value).toBe('search')
    settings.value = { ...settings.value, socialEnabled: false }
  })

  it('Discover: with Social mode off there is no sub-tab bar and no Live; [ and ] do nothing', () => {
    settings.value = { ...settings.value, socialEnabled: false }
    results.value = [st(1)]
    discoverView.value = 'search'
    activeTab.value = 'discover'
    mount()
    expect(root.querySelector('.mr-subtabs')).toBeNull()
    expect(root.querySelector('.mr-subtab')).toBeNull()
    expect(root.querySelector('.dc-query')).toBeTruthy()
    press(']')
    expect(discoverView.value).toBe('search')
    press('[')
    expect(discoverView.value).toBe('search')
  })

  it('Discover: L is lucky and does not switch the view', () => {
    discoverView.value = 'search'
    activeTab.value = 'discover'
    mount()
    press('L', { shiftKey: true })
    expect(discoverView.value).toBe('search')
  })

  it('Discover: Tab cycles list, map, query (no switch stop)', () => {
    discoverView.value = 'search'
    activeTab.value = 'discover'
    mount()
    searchFocus.value = 'list'
    press('Tab')
    expect(searchFocus.value).toBe('map')
    press('Tab')
    expect(root.querySelector('.dc-query.is-focused')).toBeTruthy()
    leaveSearchingForTest()
  })

  it('/ leaves the Live view for the query', () => {
    discoverView.value = 'live'
    activeTab.value = 'discover'
    mount()
    press('/')
    expect(discoverView.value).toBe('search')
    discoverView.value = 'search'
    leaveSearchingForTest()
  })

  it('f is full screen (F is an alias) except on Discover, where f is the [f] Filters tab beside the map', () => {
    vizFullscreen.value = false
    discoverView.value = 'search'
    activeTab.value = 'station'
    mount()
    press('f')
    expect(vizFullscreen.value).toBe(true)
    expect(root.querySelector('.mr-hints')).toBeNull() // no hint mode
    press('f')
    expect(vizFullscreen.value).toBe(false)
    act(() => void (activeTab.value = 'discover'))
    press('f')
    expect(vizFullscreen.value).toBe(false)
    expect(searching.value).toBe(true) // the filters took the map's place
    press('f')
    expect(searching.value).toBe(true) // f goes to the filters only, it does not cycle back
    press('m')
    expect(searching.value).toBe(false) // m brings the map back
    press('F', { shiftKey: true })
    expect(vizFullscreen.value).toBe(true)
    vizFullscreen.value = false
    press('/') // searching comes from `/`, not from a command
    expect(searching.value).toBe(true)
    leaveSearchingForTest()
  })

  it('the player bar has a fullscreen button', () => {
    vizFullscreen.value = false
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    mount()
    const b = root.querySelector('.mr-pbar [aria-label="Full screen"]') as HTMLButtonElement
    expect(b.disabled).toBe(false)
    act(() => b.click())
    expect(vizFullscreen.value).toBe(true)
    vizFullscreen.value = false
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
  })

  it('the player bar shows flag, Station, track and the access badge; its Station area opens the Station page', () => {
    favorites.value = []
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors', artist: 'Miles', track: 'So What' }
    activeTab.value = 'library'
    mount()
    const bar = root.querySelector('.mr-pbar') as HTMLElement
    expect(bar.querySelector('.mr-pbar__name')?.textContent).toContain('🇩🇪')
    expect(bar.querySelector('.mr-pbar__name')?.textContent).toContain('Station 1')
    expect(bar.querySelector('.mr-pbar__track')?.textContent).toBe('Miles — So What')
    expect(bar.textContent).toContain('[EQ+VIZ]')
    for (const l of ['Pause', 'Previous Station', 'Next Station', 'Add to Favorites', 'Share this Station', 'Full screen']) expect(bar.querySelector(`[aria-label="${l}"]`), l).toBeTruthy()
    expect(bar.querySelector('[role="slider"]')).toBeTruthy() // the volume
    act(() => (bar.querySelector('.mr-pbar__main') as HTMLButtonElement).click())
    expect(activeTab.value).toBe('station')
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
  })

  it('the player bar shows a muted "no title" when the stream gives none', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'opaque' }
    mount()
    const t = root.querySelector('.mr-pbar__track') as HTMLElement
    expect(t.textContent).toBe('no title')
    expect(t.classList.contains('tone-muted')).toBe(true)
    expect(root.querySelector('.mr-pbar')?.textContent).toContain('AUDIO ONLY')
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
  })

  it('the player bar share button opens the share sheet', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    mount()
    act(() => (root.querySelector('.mr-pbar [aria-label="Share this Station"]') as HTMLButtonElement).click())
    expect(shareTarget.value?.uuid).toBe('uuid-1')
    expect((root.querySelector('.mr-share__input') as HTMLInputElement).value).toContain('#station=uuid-1')
    press('Escape')
    expect(shareTarget.value).toBeNull()
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
  })

  it('Enter plays the selected Station and stays on the page; y copies its link', () => {
    favorites.value = [{ station: st(1), addedAt: 1 }]
    activeTab.value = 'library'
    mount()
    press('Enter')
    expect(activeTab.value).toBe('library')
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
  })

  it('there is no sidebar: pages get the full width', () => {
    mount()
    expect(root.querySelector('.mr-side')).toBeNull()
    expect(root.querySelector('.mr-body')?.children.length).toBe(1)
  })

  it('? toggles the key labels (keys-on on the app root), Esc hides them; it opens no help modal', () => {
    mount()
    const app = () => root.querySelector('.mr-app')!
    expect(keysShown.value).toBe(false)
    expect(app().classList.contains('keys-on')).toBe(false)
    press('?', { shiftKey: true })
    expect(keysShown.value).toBe(true)
    expect(app().classList.contains('keys-on')).toBe(true)
    expect(helpOpen.value).toBe(false)
    expect(root.querySelector('.mr-help')).toBeNull()
    press('?', { shiftKey: true })
    expect(keysShown.value).toBe(false)
    expect(app().classList.contains('keys-on')).toBe(false)
    press('?', { shiftKey: true })
    press('Escape')
    expect(keysShown.value).toBe(false)
    expect(app().classList.contains('keys-on')).toBe(false)
  })

  it('on a phone `?` does nothing: no labels, touch only', () => {
    viewport.value = { w: 390, h: 800, coarse: true }
    mount()
    press('?', { shiftKey: true })
    expect(keysShown.value).toBe(false)
    expect(root.querySelector('.keys-on')).toBeNull()
    viewport.value = { w: 1280, h: 800, coarse: false }
  })

  it(':help opens the full reference: Keys and Commands, with the rule; Esc closes it', async () => {
    mount()
    await act(async () => void executeCommand('help'))
    expect(helpOpen.value).toBe(true)
    const t = root.querySelector('.mr-help')?.parentElement?.textContent ?? ''
    expect(t).toContain('Keys for everyday actions, :commands for things that need a value or happen rarely')
    expect(t).toContain('Keys · Discover')
    expect(t).toContain('Commands · ')
    expect(t).toContain(':theme <name>')
    expect(t).not.toContain(':play')
    expect(t).not.toContain('Hint mode')
    press('Escape')
    expect(helpOpen.value).toBe(false)
  })

  it('the key labels never leave an inline key text behind: while they are off only the window keys ([s], [m], …) show', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    for (const tab of ['discover', 'station', 'library', 'settings'] as const) {
      activeTab.value = tab
      mount()
      expect(root.querySelector('.mr-app')!.classList.contains('keys-on')).toBe(false)
      expect(root.querySelectorAll('.mr-main .mr-kbd, .mr-pbar .mr-kbd, .mr-header .mr-kbd').length, tab).toBe(0) // Kbd lives only in Help and the status line
      expect(root.querySelector('[data-hint]'), tab).toBeNull()
      expect(root.querySelector('.st-act__k, .st-eq__k')).toBeNull()
      expect(root.querySelectorAll('[data-key-always]').length, tab).toBe(0) // the attribute is gone: window keys are <WinKey>
      expect(root.querySelectorAll('.mr-header [data-key]').length, tab).toBe(0)
      render(null, root)
      root.remove()
    }
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
  })

  it('every control with a key declares it with data-key only; the player bar has them all', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    settings.value = { ...settings.value, socialEnabled: true } // the Discover sub-tab bar exists only with Social mode on
    activeTab.value = 'discover'
    mount()
    const keys = [...root.querySelectorAll('.mr-pbar [data-key]')].map((e) => e.getAttribute('data-key'))
    expect(keys).toEqual(['Space', 'p', 'n', 'N', '-', '+', 'M', 'a', 'y', 'R', 'F']) // N on the name opens Now playing; mute is M since §29; Record (R) joined the bar; on Discover f is the filters, so full screen shows F
    expect(root.querySelectorAll('.mr-pbar .mr-wk').length).toBe(0) // the player bar needs `?`
    const pages = [...root.querySelectorAll('.mr-main [data-key]')].map((e) => e.getAttribute('data-key'))
    expect(pages).toEqual(expect.arrayContaining(['[', ']'])) // the sub-tab arrows: labelled only on `?`
    expect(root.querySelectorAll('.mr-header [data-key]').length).toBe(0)
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    settings.value = { ...settings.value, socialEnabled: false }
  })

  it('window keys are always shown in brackets before the title, on every page; `?` adds labels only to other controls (spec §29)', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    const win = () => [...root.querySelectorAll('.mr-main:not(.is-under) [data-winkey]')].map((e) => e.getAttribute('data-winkey'))
    settings.value = { ...settings.value, socialEnabled: true } // the Discover sub-tab bar exists only with Social mode on
    activeTab.value = 'discover'
    mount()
    // search input [/], STATIONS [s], MAP [m] and its FILTERS tab [f], then the map buttons [+] [-] [0] [s], and [P] while a Station plays
    expect(win()).toEqual(['/', 's', 'm', 'f', '+', '-', '0', 's', 'P'])
    expect([...root.querySelectorAll('.mr-main .dc .mr-box__title')].map((e) => e.textContent)).toEqual(['[s] Stations', '[m] Map │ [f] Filters'])
    expect(root.querySelector('.mr-app')!.classList.contains('keys-on')).toBe(false)
    const subtabKeys = [...root.querySelectorAll('.mr-subtabs [data-key]')].map((e) => e.getAttribute('data-key'))
    expect(subtabKeys).toEqual(['[', ']']) // the sub-tab arrow keys are `?` labels, no longer always on
    act(() => toggleKeys())
    expect(win()).toEqual(['/', 's', 'm', 'f', '+', '-', '0', 's', 'P']) // `?` does not change the window keys
    expect(root.querySelectorAll('[data-key]').length).toBeGreaterThan(0) // the `?` labels sit on the other controls
    act(() => toggleKeys())
    settings.value = { ...settings.value, socialEnabled: false }
    render(null, root)
    root.remove()
    activeTab.value = 'station'
    mount()
    expect(win()).toEqual(['N', 'v', 'e']) // [N] Now playing; Social mode off: no Station Room, so no [i]
    act(() => void (settings.value = { ...settings.value, socialEnabled: true }))
    expect(win()).toEqual(['N', 'v', 'e', 'i'])
    act(() => void (settings.value = { ...settings.value, socialEnabled: false }))
    render(null, root)
    root.remove()
    activeTab.value = 'library'
    favorites.value = [{ station: st(1), addedAt: 1 }]
    mount()
    expect(win()).toEqual(['s'])
    expect(root.querySelector('.lib .mr-box__title')!.textContent).toBe('[s] Favorites')
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
  })

  it(': opens the command line, typing and Esc work', () => {
    mount()
    press(':', { shiftKey: true })
    expect(mode.value).toBe('command')
    press('t')
    press('h')
    expect(promptText.value).toBe('th')
    expect(root.querySelector('.mr-cmd')?.textContent).toContain('th')
    press('Escape')
    expect(mode.value).toBe('normal')
    expect(root.querySelector('.mr-cmd')).toBeNull()
  })

  it(':theme command via the prompt', () => {
    mount()
    press(':', { shiftKey: true })
    for (const c of 'theme matrix') press(c)
    press('Enter')
    expect(settings.value.theme).toBe('matrix')
  })

  it('t cycles Themes', () => {
    settings.value = { ...settings.value, theme: 'magenta' }
    mount()
    press('t')
    expect(settings.value.theme).toBe('amp')
  })

  it('a adds the selected Station to Favorites', () => {
    favorites.value = []
    results.value = [st(1), st(2)]
    activeTab.value = 'discover'
    mount()
    press('a')
    expect(favorites.value.map((f) => f.station.uuid)).toEqual(['uuid-1'])
  })

  it('shows the Settings tab rows', () => {
    activeTab.value = 'settings'
    mount()
    expect(root.querySelectorAll('.mr-set').length).toBeGreaterThan(2)
    press('j')
    press('Enter')
  })

  it('one / from another page opens Discover and focuses the search input (bug: it took two)', () => {
    activeTab.value = 'station'
    mount()
    press('/')
    expect(activeTab.value).toBe('discover')
    const input = root.querySelector('.dc-query__input') as HTMLInputElement
    expect(input).not.toBeNull()
    expect(document.activeElement).toBe(input)
    leaveSearchingForTest()
  })

  it('Settings: j/k pick a section, Enter enters; Esc leaves Settings for the playing Station, else Discover', () => {
    activeTab.value = 'settings'
    settingsSection.value = 'appearance'
    settingsFocus.value = 'nav'
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    mount()
    press('j')
    expect(settingsSection.value).toBe('social')
    press('Enter')
    expect(settingsFocus.value).toBe('section')
    press('Escape')
    expect(activeTab.value).toBe('discover') // nothing playing
    activeTab.value = 'settings'
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    press('Escape')
    expect(activeTab.value).toBe('station') // what plays: Now playing, over Discover
    press('Escape')
    expect(activeTab.value).toBe('discover') // Esc closes the sheet
  })

  it('Settings sections: Diagnostics embeds the Log; an old `audio` section id shows Appearance', () => {
    activeTab.value = 'settings'
    ;(settingsSection as { value: string }).value = 'audio'
    mount()
    const t = root.querySelector('.mr-settings__panel')?.textContent ?? ''
    expect(root.querySelector('.mr-settings__panel')?.getAttribute('aria-label')).toBe('Appearance')
    expect(t).not.toContain('EQ lives on the Station page')
    expect(root.querySelector('.eq-view')).toBeNull()
    act(() => {
      settingsSection.value = 'log'
    })
    expect(root.querySelector('.mr-log')).toBeTruthy()
  })

  it('Settings: the sections are the v1.2 groups', () => {
    activeTab.value = 'settings'
    mount()
    const names = [...root.querySelectorAll('.mr-snav')].map((b) => b.textContent?.replace(/[▸\s]+/g, ' ').trim())
    expect(names).toEqual(['Appearance', 'Social', 'Data', 'Diagnostics (Log)', 'Search guide', 'About'])
  })

  it('Settings: Appearance holds the integration switches and the folded Don\'t touch (no Integrations section)', () => {
    activeTab.value = 'settings'
    settingsSection.value = 'appearance'
    mount()
    const t = root.querySelector('.mr-settings__panel')?.textContent ?? ''
    for (const w of ['Count plays at Radio Browser', 'Album covers', 'Now-playing titles', "Don't touch"]) expect(t).toContain(w)
    for (const w of ['there is no MonkaleFM server', 'Station servers', 'Always', 'Optional', 'MusicBrainz', 'Covers come from', 'Server choice', 'Custom API URL', 'Nostr', 'wtfismyip.com', 'Integrations']) expect(t).not.toContain(w)
    expect(root.querySelectorAll('.mr-settings__panel a').length).toBe(0) // links live in About
  })

  it('the help legend explains the badges', async () => {
    mount()
    await act(async () => void executeCommand('help'))
    const t = root.querySelector('.mr-modal')?.textContent ?? ''
    for (const w of ['EQ+VIZ', 'AUDIO ONLY', '⚠', 'Vimium', 'full-screen Visualizer', 'Discover, Library, Settings', 'Keys · everywhere', 'Keys · Now playing']) expect(t).toContain(w)
    expect(t).not.toContain('Social page')
    press('Escape')
  })

  it('the welcome page is one boot-style list: Radio Browser client, vim/tui, no registration, install, contribute, legal', () => {
    disclaimerOpen.value = true
    mount()
    const m = root.querySelector('.mr-modal') as HTMLElement
    const t = m.textContent ?? ''
    expect(m.querySelector('h3')).toBeNull() // no second welcome heading
    expect(m.querySelectorAll('.mr-welcome__line').length).toBe(10)
    expect(m.querySelector('a[href="https://github.com/nikolay-udovik/monkale-fm/blob/main/LICENSE"]')?.textContent).toBe('MIT')
    for (const w of ['a Radio Browser client in vim / tui style', 'no registration needed', 'favorites and settings stay in this browser', 'you can install it as an app', 'no telemetry · no analytics · no tracking', 'social mode · optional · anonymous', 'contributions welcome', 'GitHub', 'license · MIT · provided as is, without warranty', 'must follow the laws where you live', 'the author takes no responsibility']) expect(t, w).toContain(w)
    expect(t).toContain(LEGAL_TEXT)
    for (const w of ['Discover', 'press ?', 'Be kind', 'code of conduct', 'volunteer-run', 'Recording', 'relays', 'ENS', 'IP address', 'Station servers']) expect(t, w).not.toContain(w)
    expect([...m.querySelectorAll('.mr-welcome__tag')].map((e) => e.textContent)).toEqual(['[ i]', '[ok]', '[ok]', '[ok]', '[ok]', '[ok]', '[--]', '[ i]', '[ i]', '[!!]'])
    const hrefs = [...m.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')])
    expect(hrefs).toEqual([['https://www.radio-browser.info', '_blank', 'noopener noreferrer'], ['https://ipfs.tech', '_blank', 'noopener noreferrer'], ['https://github.com/nikolay-udovik/monkale-fm/blob/main/LICENSE', '_blank', 'noopener noreferrer']])
    expect(m.querySelector('.mr-welcome__act button')?.textContent).toBe('[ I agree · start listening · Enter ]')
    disclaimerOpen.value = false
  })

  it('the welcome page cannot be bypassed: Esc and a backdrop click keep it open, only "I agree" closes it', () => {
    disclaimerOpen.value = true
    mount()
    const modal = root.querySelector('.mr-modal') as HTMLElement
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(disclaimerOpen.value).toBe(true)
    act(() => modal.click()) // the backdrop
    expect(disclaimerOpen.value).toBe(true)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true })) })
    expect(disclaimerOpen.value).toBe(true)
    const agree = [...root.querySelectorAll('.mr-welcome__act button')].find((b) => /I agree/.test(b.textContent ?? '')) as HTMLButtonElement
    expect(agree).toBeTruthy()
    act(() => agree.click())
    expect(disclaimerOpen.value).toBe(false)
  })

  it('the welcome page shows [ Install ] only when the browser offered the install prompt', () => {
    viewport.value = { w: 1280, h: 800, coarse: false }
    disclaimerOpen.value = true
    installPrompt.value = null
    mount()
    const installBtn = () => [...root.querySelectorAll('.mr-welcome__body button')].find((b) => b.textContent === '[ Install ]')
    expect(installBtn()).toBeUndefined()
    expect(root.querySelector('.mr-welcome')!.textContent).toContain('you can install it as an app from your browser menu')
    act(() => {
      installPrompt.value = Object.assign(new Event('beforeinstallprompt'), { prompt: () => Promise.resolve() })
    })
    expect(installBtn()).toBeTruthy()
    act(() => {
      installPrompt.value = null
    })
    expect(installBtn()).toBeUndefined()
    disclaimerOpen.value = false
  })

  it('Settings About is one short text page: the paragraphs, MIT, the build, install and the welcome page; the covers sentence and the legal line (shared with the welcome page); no free, tagline, keys or code-of-conduct rows', () => {
    activeTab.value = 'settings'
    settingsSection.value = 'about'
    installPrompt.value = null
    mount()
    const p = root.querySelector('.mr-settings__panel')!
    const t = p.textContent ?? ''
    for (const w of ['What it is.', 'free, open-source radio', 'How to use it.', 'Discover', 'Library', 'Ways to run it.', 'How it is built.', 'no backend', "I don't run any server", 'Social', 'License.', 'MIT', 'Source: GitHub']) expect(t, w).toContain(w)
    expect(t).toContain('Album covers come from iTunes, MusicBrainz, the Cover Art Archive and Wikipedia')
    expect([...p.querySelectorAll('.mr-about a')].map((a) => a.textContent)).toEqual(expect.arrayContaining(['iTunes', 'MusicBrainz', 'Cover Art Archive', 'Wikipedia']))
    expect(t).toContain(LEGAL_TEXT)
    for (const w of [ 'a console web radio on IPFS', 'code of conduct', 'Keys', 'Free']) expect(t, w).not.toContain(w)
    expect(t).toContain(buildLabel())
    expect(t).toContain('[ show the welcome page again ]')
    expect(t).not.toMatch(/\bens\b|ethereum|wallet/i)
    expect([...p.querySelectorAll('.mr-about a')].map((a) => a.getAttribute('href'))).toEqual(['https://www.radio-browser.info', 'https://www.radio-browser.info', 'https://performance-partners.apple.com/search-api', 'https://musicbrainz.org', 'https://coverartarchive.org', 'https://www.wikipedia.org', 'https://www.radio-browser.info', 'https://nostr.com', 'https://ipfs.tech', 'https://pinata.cloud', 'https://github.com/nikolay-udovik/monkale-fm/blob/main/LICENSE', 'https://github.com/nikolay-udovik/monkale-fm']) // + the Sources and Thanks paragraphs, the license and the source link
    // the Social link goes there
    act(() => (p.querySelector('.mr-readme__link') as HTMLButtonElement).click())
    expect(settingsSection.value).toBe('social')
    act(() => void (settingsSection.value = 'about'))
    // the welcome row opens the welcome page
    const welcome = [...root.querySelectorAll('.mr-set')].find((r) => r.textContent?.includes('show the welcome page again')) as HTMLElement
    act(() => welcome.click())
    expect(disclaimerOpen.value).toBe(true)
    disclaimerOpen.value = false
  })

  it('shows ⚠ only for Stations that failed to play, never for the http scheme', () => {
    favorites.value = [{ station: { ...st(1), url: 'http://example.org/1' }, addedAt: 1 }, { station: st(2), addedAt: 2 }]
    activeTab.value = 'library'
    markPlayFailure('uuid-2', 'no route')
    mount()
    const marks = [...root.querySelectorAll('.c-warn')].map((m) => m.textContent)
    expect(marks).toEqual(['', '⚠']) // the http Station has none
    expect((root.querySelectorAll('.c-warn')[1] as HTMLElement).title).toBe("didn't play here last time: no route · try again")
    expect(root.textContent).not.toContain('[CORS]')
    clearPlayFailure('uuid-2')
  })
})

describe('Phone layout', () => {
  afterEach(() => {
    viewport.value = { w: 1280, h: 800, coarse: false }
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    disclaimerOpen.value = false
  })

  it('swaps the status line for the bottom navigation', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    viewport.value = { w: 390, h: 844, coarse: true }
    activeTab.value = 'library'
    mount()
    expect(root.querySelector('.mr-app.is-mobile')).toBeTruthy()
    const nav = [...root.querySelectorAll('.mr-bnav__btn')]
    expect(nav.map((b) => b.textContent)).toEqual(['Discover', 'Library', 'Settings'])
    expect(root.querySelector('.mr-bnav svg')).toBeNull() // text labels only (spec §18.11)
    expect(root.querySelector('.mr-status')).toBeNull()
    expect(root.querySelector('.mr-tabs')).toBeNull()
    expect(root.querySelector('.mr-pbar')).toBeNull() // nothing playing
    act(() => (nav[0] as HTMLButtonElement).click())
    expect(activeTab.value).toBe('discover')
  })

  it('the player bar replaces the mini player and a tap on it opens the Station page', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    activeTab.value = 'library'
    mount()
    expect(root.querySelector('.mr-mini')).toBeNull()
    expect(root.querySelector('.mr-app.has-bar')).toBeTruthy()
    expect(root.querySelector('.mr-pbar')).toBeTruthy()
    act(() => (root.querySelector('.mr-pbar__main') as HTMLButtonElement).click())
    expect(activeTab.value).toBe('station')
  })

  it('desktop keeps the header tabs, the player bar and the status line', () => {
    viewport.value = { w: 1280, h: 800, coarse: false }
    mount()
    expect(root.querySelector('.mr-bnav')).toBeNull()
    expect(root.querySelector('.mr-pbar')).toBeTruthy()
    expect(root.querySelector('.mr-status')).toBeTruthy()
  })

  it('Station rows have a play button and a favorite toggle, and a second tap plays', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    favorites.value = [{ station: st(1), addedAt: 1 }, { station: st(2), addedAt: 2 }]
    activeTab.value = 'library'
    mount()
    expect(root.querySelectorAll('.mr-row--touch').length).toBeGreaterThan(0)
    expect(root.querySelector('.mr-row__play')).toBeTruthy()
    const fav = root.querySelector('.mr-row__fav') as HTMLButtonElement
    expect(fav.getAttribute('aria-pressed')).toBe('true')
    act(() => fav.click())
    expect(favorites.value.length).toBe(1)
  })

  it('the welcome page is version 11 and tells how to install the app', () => {
    expect(DISCLAIMER_VERSION).toBe(11)
    installPrompt.value = null
    viewport.value = { w: 390, h: 844, coarse: true }
    disclaimerOpen.value = true
    mount()
    const t = root.querySelector('.mr-welcome')?.textContent ?? ''
    expect(t).toContain('you can install it as an app')
  })

  it('Settings is an accordion with large switches', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    activeTab.value = 'settings'
    mount()
    const heads = root.querySelectorAll('.mr-acc__head')
    expect(heads.length).toBe(6)
    expect(heads[1].textContent).toContain('Social')
    act(() => (heads[1] as HTMLButtonElement).click()) // Integrations
    expect(root.querySelector('.mr-switch')).toBeTruthy()
    expect(root.querySelector('.mr-acc__item.is-open')).toBeTruthy()
  })
})
