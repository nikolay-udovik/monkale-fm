import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { render } from 'preact'
import { act } from 'preact/test-utils'

vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), stationsByUuid: vi.fn(async () => []), vote: vi.fn(async () => true) }))
vi.mock('../social/nostr', () => ({ createNostrTransport: vi.fn() }))
const playStation = vi.fn(async () => {})
vi.mock('../audio', async (orig) => ({ ...(await orig<typeof import('../audio')>()), playStation: (...a: unknown[]) => (playStation as (...x: unknown[]) => unknown)(...a) }))

import { DEFAULT_EQ, DEFAULT_SETTINGS, IDLE_NOW_PLAYING, account, activeTab, eq, eqProfiles, favorites, getCursor, listeners, nowPlaying, roomMessages, setCursor, settings, socialState, status } from '../core/store'
import { EQ_PRESET_NAMES } from '../audio/eq'
import { streamInfo } from '../audio'
import { viewport } from '../ui/mobile'
import type { Station } from '../core/types'
import { roomStation } from '../social/engine'
import { VIZ_IDS } from '../viz/modes'
import { EQ_DRAWER_KEY, eqDrawerOpen, previewSignal, setEqDrawer, setStageView, stationMapOpen } from './state'
import { initKeymap } from '../ui/keymap'
import { StationView, shownStation, stationOnKey } from './StationView'
import { stationTab } from '.'

const tick = () => new Promise((r) => setTimeout(r, 10))
const key = (k: string) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1 })
const ST: Station = {
  uuid: 'u1',
  name: 'Jazz FM ',
  url: 'https://x.example/stream',
  homepage: 'https://jazz.example',
  country: 'Germany',
  countrycode: 'DE',
  language: 'german',
  tags: ['jazz', 'smooth'],
  codec: 'MP3',
  bitrate: 128,
}
let root: HTMLElement | null = null
const mount = (el: preact.VNode) => {
  root = document.createElement('div')
  document.body.appendChild(root)
  render(el, root)
  return root
}
beforeEach(() => {
  localStorage.clear()
  settings.value = { ...DEFAULT_SETTINGS }
  setEqDrawer(false)
  eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
  eqProfiles.value = []
  favorites.value = []
  playStation.mockClear()
})
afterEach(() => {
  if (root) render(null, root)
  root?.remove()
  root = null
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  previewSignal().value = null
  settings.value = { ...DEFAULT_SETTINGS }
  activeTab.value = 'library'
  stationMapOpen.value = false
})

describe('Station page', () => {
  it('registers as the station page with a key handler', () => {
    expect(stationTab.id).toBe('station')
    expect(stationTab.onKey).toBeTypeOf('function')
  })

  it('(a) nothing playing: a friendly empty state', () => {
    const r = mount(<StationView />)
    expect(r.textContent).toContain('Nothing playing')
    expect(r.textContent).not.toContain('press 1')
    expect(r.querySelector('.st-empty .st-lucky')?.textContent).toContain('feeling lucky')
    const nav = [...r.querySelectorAll('.st-empty button:not(.st-lucky)')]
    expect(nav.map((b) => b.getAttribute('data-key'))).toEqual(['1', '3']) // keys shown with the key labels
    expect(r.querySelector('.st-actions')).toBeNull()
    ;(nav[1] as HTMLButtonElement).click()
    expect(activeTab.value).toBe('library')
  })

  it('(b) playing with Social mode off: cover, track, the facts next to the cover, actions, collapsed EQ, no Room', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors', artist: 'Miles', track: 'So What' }
    const r = mount(<StationView />)
    expect(r.querySelector('.st-name')?.textContent).toContain('Jazz FM')
    expect(r.querySelector('.st-flag')?.textContent).toBe('🇩🇪')
    expect(r.querySelector('.st-track')?.textContent).toBe('Miles – So What')
    // Every fact sits next to the cover, whatever Social mode does (user, 2026-12-18)
    const facts = r.querySelector('.st__head .st-details__body')!.textContent
    expect(facts).toContain('Germany')
    expect(facts).toContain('german')
    expect(facts).toContain('MP3 · 128 kbps')
    // Tags look like tags; the homepage is a button only, not a fact as well
    expect([...r.querySelectorAll('.st__head .st-tag')].map((e) => e.textContent)).toEqual(['jazz', 'smooth'])
    expect(facts).not.toContain('jazz.example')
    const labels = [...r.querySelectorAll('.st-act__l')].map((e) => e.textContent)
    // Favorite, Share, Record and Full screen live once, in the player bar: never here (user, 2026-12-10)
    expect(labels).toEqual(['Vote', 'Homepage', 'Radio Browser', 'Map'])
    const links = [...r.querySelectorAll<HTMLAnchorElement>('a.st-act')].map((a) => a.getAttribute('href'))
    expect(links).toEqual(['https://jazz.example', 'https://www.radio-browser.info/history/u1'])
    // EQ drawer: collapsed by default
    expect(r.querySelector('.st-eq.is-open')).toBeNull()
    expect(r.querySelector('.eq-view')).toBeNull()
    // Social off: no Room, no explainer card, no chat input
    expect(r.querySelector('.mr-soc__off')).toBeNull()
    expect(r.textContent).not.toContain('Turn on Social mode')
    expect(r.querySelector('.mr-soc__input')).toBeNull()
    // the Visualizer panel's three sections
    expect(r.querySelector('.st-viz .viz-canvas')).not.toBeNull() // the panel is one canvas (a Visualizer mode)
  })

  it('the Station page has no Record or Capture button (Record is in the player bar)', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'opaque' }
    const r = mount(<StationView />)
    expect(r.querySelector('.st-actions')?.textContent).not.toMatch(/record|capture/i)
  })

  it('no title is muted text, not an empty line', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'opaque' }
    const r = mount(<StationView />)
    expect(r.textContent).toContain('no title')
    expect(r.textContent).toContain('Audio only')
    expect(r.textContent).not.toContain('AUDIO ONLY') // the player bar under the page says it, once
  })

  it('(c) a preview Station shows a big play button that plays it', () => {
    previewSignal().value = ST
    expect(shownStation()).toEqual({ station: ST, preview: true })
    const r = mount(<StationView />)
    expect(r.querySelector('.st-bigplay')).not.toBeNull()
    expect(r.querySelector('.st-name')?.textContent).toContain('Jazz FM')
    ;(r.querySelector('.st-bigplay') as HTMLButtonElement).click()
    expect(playStation).toHaveBeenCalledTimes(1)
    expect((playStation.mock.calls[0] as unknown[])[0]).toBe(ST)
    expect(previewSignal().value).toBeNull()
  })

  it('a deep-link preview shows over the playing Station until play is pressed, and the playing Station is not touched', () => {
    previewSignal().value = { ...ST, uuid: 'other', name: 'Other' }
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    expect(shownStation().preview).toBe(true)
    expect(shownStation().station?.uuid).toBe('other')
    expect(mount(<StationView />).querySelector('.st-bigplay')).not.toBeNull()
    expect(nowPlaying.value.station?.uuid).toBe(ST.uuid)
  })

  it('M5: the preview draws seeded art and requests no favicon', () => {
    previewSignal().value = { ...ST, uuid: 'other', name: 'Other', favicon: 'https://tracker.example/p.gif' }
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    const r = mount(<StationView />)
    expect(r.querySelector('img')).toBeNull()
    expect(r.innerHTML).not.toContain('tracker.example')
    expect(r.querySelector('.st-head__cover [data-art]')?.getAttribute('data-art')).toBe('seed')
  })

  it('shows who is here and the Room when Social mode is on', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    socialState.value = { conn: 'online', connected: 4, total: 4 }
    account.value = { pubkey: 'a'.repeat(64), label: 'NeonOtter' }
    const at = Math.floor(Date.now() / 1000)
    listeners.value = [{ pubkey: 'b'.repeat(64), label: 'GlitchRonin', stationUuid: 'u1', stationName: 'Jazz FM', stationUrl: 'u', at, expiresAt: at + 900 }]
    roomStation.value = { uuid: 'u1', name: 'Jazz FM' }
    roomMessages.value = [{ id: 'm1', stationUuid: 'u1', pubkey: 'b'.repeat(64), label: 'GlitchRonin', text: 'nice one', at, pow: 16, mine: false }]
    const r = mount(<StationView />)
    expect(r.querySelector('.mr-soc__off')).toBeNull()
    expect(r.textContent).toContain("who's here")
    expect(r.textContent).toContain('GlitchRonin')
    expect(r.textContent).toContain('nice one')
    expect(r.querySelector('.mr-soc__input input')).not.toBeNull()
    roomMessages.value = []
    listeners.value = []
    roomStation.value = null
  })

  it('e opens the EQ over the whole Visualizer area (the Visualizer and the drawer line go); e again keeps it open, Esc closes it; the state is remembered', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    const r = mount(<StationView />)
    expect(r.querySelector('.st-viz')).not.toBeNull()
    expect(r.querySelector('.st-eq__head')).not.toBeNull() // the compact drawer line
    expect(r.querySelector('.st-eqbox')).toBeNull()
    expect(stationOnKey(key('e'))).toBe(true)
    expect(eqDrawerOpen.value).toBe(true)
    expect(localStorage.getItem(EQ_DRAWER_KEY)).toBe('1')
    await tick()
    expect(r.querySelector('.st-viz')).toBeNull() // the Visualizer is hidden while the EQ is open
    expect(r.querySelector('.st-eq__head')).toBeNull()
    expect(r.querySelector('.st__viz.is-eq .st-eqbox .eq-view')).not.toBeNull() // in the Visualizer's place
    expect(r.querySelector('.st-eqbox .mr-box__title')!.textContent).toBe('[e] Equalizer')
    expect(r.querySelectorAll('.eq-col').length).toBe(11) // ten bands and the preamp
    expect(r.querySelector('.eq-curve canvas')).not.toBeNull()
    expect(r.querySelector('.eq-spec')).not.toBeNull()
    expect(r.querySelector('.eq-presets')).not.toBeNull()
    expect(r.querySelector('.eq-bar')!.textContent).toContain('EQ on')
    stationOnKey(key('e'))
    expect(eqDrawerOpen.value).toBe(true) // e goes to the EQ, it does not flip it shut
    setEqDrawer(false) // what Esc does
    expect(localStorage.getItem(EQ_DRAWER_KEY)).toBe('0')
    await tick()
    expect(r.querySelector('.st-eqbox')).toBeNull()
    expect(r.querySelector('.st-viz')).not.toBeNull()
    expect(r.querySelector('.st-eq__head')!.textContent).toMatch(/^\[e\] ▸ Equalizer/)
  })

  it('clicking [e] EQUALIZER expands it, clicking the title collapses it', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    const r = mount(<StationView />)
    ;(r.querySelector('.st-eq__head') as HTMLButtonElement).click()
    await tick()
    expect(eqDrawerOpen.value).toBe(true)
    expect(r.querySelector('.st-eqbox')).not.toBeNull()
    ;(r.querySelector('.st-eqbox .mr-box__title button') as HTMLButtonElement).click()
    await tick()
    expect(eqDrawerOpen.value).toBe(false)
    expect(r.querySelector('.st-eqbox')).toBeNull()
  })

  it('a remembered open state restores the expanded EQ on the next load', async () => {
    localStorage.setItem(EQ_DRAWER_KEY, '1')
    vi.resetModules()
    const st = await import('./state')
    expect(st.eqDrawerOpen.value).toBe(true)
    localStorage.setItem(EQ_DRAWER_KEY, '0')
    vi.resetModules()
    expect((await import('./state')).eqDrawerOpen.value).toBe(false)
  })

  it('the EQ keys work while it is open (h/l band, j/k gain, 0 reset, P next preset) and not while it is closed', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
    mount(<StationView />)
    expect(stationOnKey(key('l'))).toBe(false) // closed: the keys are not the EQ's
    stationOnKey(key('e'))
    setCursor('eq', 0)
    expect(stationOnKey(key('k'))).toBe(true)
    expect(eq.value.gains[0]).toBe(1)
    expect(stationOnKey(key('l'))).toBe(true)
    expect(getCursor('eq')).toBe(1)
    stationOnKey(key('j'))
    expect(eq.value.gains[1]).toBe(-1)
    stationOnKey(key('0'))
    expect(eq.value.gains[1]).toBe(0)
    expect(stationOnKey(key('P'))).toBe(true)
    expect(eq.value.preset).toBe('flat') // from a custom curve, the first preset
    stationOnKey(key('P'))
    expect(eq.value.preset).toBe('bass')
    await tick()
  })

  it('a custom ★ profile is listed after the built-ins, loads on click, and is marked modified when edited', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
    eqProfiles.value = [{ name: 'Warm', preamp: -2, gains: [4, 3, 2, 0, 0, 0, 0, 0, -1, -2] }]
    stationOnKey(key('e'))
    const r = mount(<StationView />)
    const rows = [...r.querySelectorAll('.eq-presets .eq-preset')].map((b) => b.lastElementChild!.textContent!.trim())
    expect(rows.slice(0, 10)).toEqual(EQ_PRESET_NAMES)
    expect(rows[rows.length - 1]).toBe('★ Warm')
    ;(r.querySelector('[data-eq-profile="Warm"] .eq-preset') as HTMLButtonElement).click()
    await tick()
    expect(eq.value.profile).toBe('Warm')
    expect(eq.value.preamp).toBe(-2)
    expect(eq.value.gains).toEqual([4, 3, 2, 0, 0, 0, 0, 0, -1, -2])
    expect(r.querySelector('.st-eqbox .mr-box__right')!.textContent).toContain('★ Warm')
    stationOnKey(key('k')) // cursor 0: +1 dB
    await tick()
    expect(r.querySelector('.st-eqbox .mr-box__right')!.textContent).toContain('★ Warm*')
  })

  it('save as: the input saves the current curve, Enter commits, and r and d act on the profile in use', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    eq.value = { ...DEFAULT_EQ, gains: [1, 2, 3, 0, 0, 0, 0, 0, 0, 0] }
    eqProfiles.value = []
    stationOnKey(key('e'))
    const r = mount(<StationView />)
    const input = r.querySelector('.eq-save__in') as HTMLInputElement
    expect(stationOnKey(key('s'))).toBe(true) // focuses the save-as input
    expect(document.activeElement).toBe(input)
    input.value = 'My curve'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await tick()
    expect(eqProfiles.value).toEqual([{ name: 'My curve', preamp: 0, gains: [1, 2, 3, 0, 0, 0, 0, 0, 0, 0] }])
    expect(eq.value.profile).toBe('My curve')
    expect(r.querySelector('[data-eq-profile="My curve"]')).not.toBeNull()
    stationOnKey(key('r')) // the profile in use is renamed inline
    await tick()
    const ren = r.querySelector('.eq-rename') as HTMLInputElement
    expect(ren.value).toBe('My curve')
    ren.value = 'Other'
    ren.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await tick()
    expect(eqProfiles.value.map((p) => p.name)).toEqual(['Other'])
    expect(eq.value.profile).toBe('Other')
    stationOnKey(key('d'))
    await tick()
    expect(eqProfiles.value).toEqual([])
    expect(eq.value.profile).toBeUndefined()
  })

  it('on a phone the page is the player: three swiped pages (cover, Visualizer, details), controls, volume; no EQ on the page', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    setStageView('cover')
    viewport.value = { w: 390, h: 844, coarse: true }
    try {
      const r = mount(<StationView />)
      const pages = [...r.querySelectorAll('.pp-pager > .pp-page')].map((p) => p.getAttribute('aria-label'))
      expect(pages).toEqual(['Cover', 'Visualizer', 'Station'])
      // The pages go round: an inert stand-in of the last page before the first, and of the first after the last.
      const slots = [...r.querySelector('.pp-pager')!.children]
      expect(slots[0]!.classList.contains('pp-ghost')).toBe(true)
      expect(slots[0]!.querySelector('.st-details__body')).not.toBeNull()
      expect(slots[slots.length - 1]!.classList.contains('pp-ghost--cover')).toBe(true)
      expect(slots.filter((e) => e.classList.contains('pp-ghost')).every((e) => e.hasAttribute('inert') && e.getAttribute('aria-hidden') === 'true')).toBe(true)
      expect(r.querySelector('.pp-page--cover .pp-acts')?.textContent).toMatch(/station.*share.*rec/)
      expect(r.querySelector('.pp-page--viz .pp-viz')?.children.length).toBe(0) // not drawn while another page shows
      expect(r.querySelectorAll('.pp-dots button')).toHaveLength(3)
      expect(r.querySelector('.pp-ctl .pp-btn--play')).not.toBeNull()
      expect(r.querySelector('.pp-vol .mr-volbar')).not.toBeNull()
      expect(r.querySelector('.st-eq, .st-eqbox, .st-viz')).toBeNull() // the EQ opens from the small live bars instead
      setStageView('viz')
      await tick()
      expect(r.querySelector('.pp-page--viz .pp-viz')?.children.length).toBe(1)
    } finally {
      setStageView('cover')
      viewport.value = { w: 1280, h: 800, coarse: false }
      await tick()
    }
  })

  it('on a phone an audio-only stream has no Visualizer page: nothing to draw, nothing made up', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'opaque' }
    setStageView('viz')
    viewport.value = { w: 390, h: 844, coarse: true }
    try {
      const r = mount(<StationView />)
      expect([...r.querySelectorAll('.pp-pager > .pp-page')].map((p) => p.getAttribute('aria-label'))).toEqual(['Cover', 'Station'])
      expect(r.querySelectorAll('.pp-dots button')).toHaveLength(2)
    } finally {
      setStageView('cover')
      viewport.value = { w: 1280, h: 800, coarse: false }
      await tick()
    }
  })

  it('a toggles the favorite of what is shown', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    mount(<StationView />)
    expect(stationOnKey(key('a'))).toBe(true)
    expect(favorites.value.map((f) => f.station.uuid)).toEqual(['u1'])
    expect(stationOnKey(key('A'))).toBe(true) // add-only: stays favorited
    expect(favorites.value.length).toBe(1)
    expect(stationOnKey(key('a'))).toBe(true)
    expect(favorites.value.length).toBe(0)
  })

  it('has no Panel | Show sub-tabs: the panel is a Visualizer mode (spec §29)', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    const r = mount(<StationView />)
    expect(r.querySelector('.mr-subtabs')).toBeNull()
    expect(settings.value.vizMode).toBe('panel')
    expect(r.querySelector('.st-viz .mr-box__title')!.textContent).toMatch(/^\[v\] Visualizer · ‹ panel ›/)
  })

  it('the Visualizer box title shows [v] and names the current mode; [e] and [i] head the EQ and the Room', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    const r = mount(<StationView />)
    expect(r.querySelector('.st-viz .mr-box__title [data-winkey]')!.getAttribute('data-winkey')).toBe('v')
    expect(r.querySelector('.st-viz .mr-box__right')).toBeNull() // no [w] side: panel is just a mode
    expect(r.querySelector('.st-eq__head')!.textContent).toMatch(/^\[e\] ▸ Equalizer/)
    expect(r.querySelector('.st-room .mr-box__title')!.textContent).toMatch(/^\[i\] Station Room/)
    expect(r.querySelectorAll('[data-key-always]').length).toBe(0)
    expect(stationOnKey(key('v'))).toBe(true)
    await tick()
    expect(settings.value.vizMode).toBe(VIZ_IDS[1])
    expect(r.querySelector('.st-viz .mr-box__title')!.textContent).toMatch(new RegExp(`^\\[v\\] Visualizer · ‹ ${VIZ_IDS[1]} ›`))
    expect(stationOnKey(key('V'))).toBe(true)
    expect(settings.value.vizMode).toBe('panel')
  })

  it('the Visualizer title offers [★] set as default for a browsed mode, and a muted ★ default for the default', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    const r = mount(<StationView />)
    const title = () => r.querySelector('.st-viz .mr-box__title')!
    expect(title().querySelector('.viz-default')!.textContent).toBe('★ default')
    expect(title().querySelector('button.viz-default-btn')).toBeNull()
    stationOnKey(key('v'))
    await tick()
    const b = title().querySelector('button.viz-default-btn') as HTMLButtonElement
    expect(b.textContent).toBe('★ set as default')
    expect(b.getAttribute('data-key')).toBe('D') // shown with ?
    b.click()
    await tick()
    expect(settings.value.vizDefault).toBe(VIZ_IDS[1])
    expect(status.value?.text).toBe(`${VIZ_IDS[1]} is now your default Visualizer`)
    expect(title().querySelector('.viz-default')!.textContent).toBe('★ default')
    stationOnKey(key('v')) // browsing again leaves the saved one alone
    await tick()
    expect(settings.value.vizDefault).toBe(VIZ_IDS[1])
    expect(title().querySelector('button.viz-default-btn')).not.toBeNull()
  })

  it('the title is one control line: ‹ mode › · ★ · ⟳ auto, wired to V, v and c, and there is no footer row', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    const r = mount(<StationView />)
    const title = () => r.querySelector('.st-viz .mr-box__title')!
    expect(title().textContent).toBe('[v] Visualizer · ‹ panel › · ★ default · ⟳ auto off')
    expect(r.querySelector('.st-viz__foot')).toBeNull()
    expect(r.querySelector('.st-viz')!.textContent).not.toMatch(/prev mode|next mode|auto-cycle/)
    const [prev, next] = [...title().querySelectorAll('.viz-step')] as HTMLButtonElement[]
    next.click()
    await tick()
    expect(settings.value.vizMode).toBe(VIZ_IDS[1])
    expect(title().textContent).toContain(`‹ ${VIZ_IDS[1]} ›`)
    prev.click()
    await tick()
    expect(settings.value.vizMode).toBe('panel')
    prev.click() // the panel is in the cycle: ‹ from it wraps to the last mode
    await tick()
    expect(settings.value.vizMode).toBe(VIZ_IDS[VIZ_IDS.length - 1])
    const auto = () => title().querySelector('.viz-auto') as HTMLButtonElement
    expect(auto().classList.contains('is-on')).toBe(false)
    auto().click()
    await tick()
    expect(settings.value.vizAutoCycle).toBe(true)
    expect(auto().textContent).toBe('⟳ auto on')
    expect(auto().classList.contains('is-on')).toBe(true)
    auto().click()
    await tick()
    expect(settings.value.vizAutoCycle).toBe(false)
    expect(auto().textContent).toBe('⟳ auto off')
  })

  it('on touch the control line gets 44 px targets (mobile.css), and the footer rule is gone', () => {
    const css = readFileSync('src/ui/mobile.css', 'utf8')
    expect(css).toMatch(/html\.is-touch \.st-viz \.st-link[^{]*\{ min-height: 44px;/)
    expect(css).toMatch(/html\.is-touch \.st-viz \.viz-step \{ min-width: 44px;/)
    expect(css).not.toContain('st-viz__foot')
  })

  it('w does nothing for the Visualizer, and no [w] text is on the page', async () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    const r = mount(<StationView />)
    expect(stationOnKey(key('w'))).toBe(false)
    expect(settings.value.vizMode).toBe('panel')
    expect(r.textContent).not.toMatch(/\[w\]|show: /)
    expect(r.querySelector('[data-winkey="w"]')).toBeNull()
    stationOnKey(key('v'))
    await tick()
    expect(r.textContent).not.toMatch(/\[w\]|show: /)
  })

  it('the keys v, V cycle through the panel too: v from the last mode returns to it', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    mount(<StationView />)
    for (let i = 1; i < VIZ_IDS.length; i++) stationOnKey(key('v'))
    expect(settings.value.vizMode).toBe(VIZ_IDS[VIZ_IDS.length - 1])
    stationOnKey(key('v'))
    expect(settings.value.vizMode).toBe('panel')
  })

  it('y copies the link to the shown Station at once (a status line), without opening the share sheet', async () => {
    const { shareTarget } = await import('../share')
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => {}) } })
    shareTarget.value = null
    expect(stationOnKey(key('y'))).toBe(true)
    await new Promise((r) => setTimeout(r, 0))
    expect(shareTarget.value).toBeNull()
    expect(status.value?.text).toContain('link copied')
  })

  it('keys do nothing for the page when nothing is shown', () => {
    expect(stationOnKey(key('a'))).toBe(false)
    expect(stationOnKey(key('y'))).toBe(false)
  })
})

describe('Station page: hidden chat panels', () => {
  const play = () => (nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' })

  it('Social off (the default): no Room, no off card, and no small map in its place; the same two columns', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: { ...ST, geo: { lat: 52.5, lon: 13.4 } }, state: 'playing', access: 'cors' }
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: false }
    const r = mount(<StationView />)
    expect(r.querySelector('.st__room')).toBeNull()
    expect(r.querySelector('canvas.st-map, .st-map')).toBeNull()
    expect(r.querySelector('.st-room')).toBeNull()
    expect(r.querySelector('[data-winkey="i"]')).toBeNull()
    expect(r.textContent).not.toContain('Station Room')
    expect(r.querySelector('.mr-soc__off')).toBeNull()
    expect(r.querySelector('.mr-soc__room')).toBeNull()
    expect(r.querySelector('.mr-soc__here')).toBeNull()
    expect(r.querySelector('.st.st--nochat')).not.toBeNull()
    expect(r.querySelector('.st__viz')).not.toBeNull()
    expect(r.querySelector('.st__head')).not.toBeNull()
    expect(r.querySelector('.st__act')).not.toBeNull()
    expect(stationOnKey(key('i'))).toBe(false)
  })

  it('on a phone with Social mode on, the Room is its own full page between the Visualizer and the details', async () => {
    play()
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    viewport.value = { w: 390, h: 844, coarse: true }
    try {
      const r = mount(<StationView />)
      expect([...r.querySelectorAll('.pp-pager > .pp-page')].map((p) => p.getAttribute('aria-label'))).toEqual(['Cover', 'Visualizer', 'Station Room', 'Station'])
      expect(r.querySelector('.pp-page--chat .mr-soc__room')).not.toBeNull()
      expect(r.querySelector('.pp-page--info .mr-soc__room')).toBeNull()
      expect(r.querySelectorAll('.pp-dots button')).toHaveLength(4)
    } finally {
      viewport.value = { w: 1280, h: 800, coarse: false }
      await tick()
    }
  })

  it('Social mode on shows the Room (and its i key box)', () => {
    play()
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    const r = mount(<StationView />)
    expect(r.querySelector('.st__room .mr-soc__room')).not.toBeNull()
    expect(r.querySelector('.st--nochat')).toBeNull()
    expect(r.querySelector('[data-winkey="i"]')).not.toBeNull()
  })
})

describe('Station page: more about the Station (user, 2026-12-18)', () => {
  it('lists every language, and what the stream says about itself (ICY headers)', () => {
    const st: Station = { ...ST, language: 'english', languages: ['english', 'german'] }
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st, state: 'playing', access: 'cors' }
    streamInfo.value = { uuid: 'u1', name: 'Jazz FM Berlin', description: 'Smooth jazz all day', genre: 'Jazz', sampleRate: 44100, channels: 2 }
    try {
      const r = mount(<StationView />)
      const t = r.querySelector('.st__head .st-details__body')!.textContent!
      expect(t).toContain('languages')
      expect(t).toContain('english, german')
      expect(t).toContain('44.1 kHz · stereo')
      expect(t).toContain('Jazz FM Berlin')
      expect(t).toContain('Smooth jazz all day')
    } finally {
      streamInfo.value = null
    }
  })

  it('another Station\'s stream info is not shown', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    streamInfo.value = { uuid: 'other', description: 'not this one' }
    try {
      const r = mount(<StationView />)
      expect(r.textContent).not.toContain('not this one')
    } finally {
      streamInfo.value = null
    }
  })

  it('Map (m) shows where the Station is in place of the cover and details; m, Esc or close ✕ bring them back', () => {
    const st: Station = { ...ST, geo: { lat: 50.45, lon: 30.52 }, state: 'Kyiv', country: 'Ukraine', countrycode: 'UA' }
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st, state: 'playing', access: 'cors' }
    settings.value = { ...DEFAULT_SETTINGS }
    activeTab.value = 'station'
    const r = mount(<StationView />)
    expect(r.querySelector('.st-map')).toBeNull()
    const btn = () => r.querySelector<HTMLButtonElement>('.st-act[data-key="m"]')!
    act(() => btn().click())
    expect(r.querySelector('.st__head .st-mapbox .st-map canvas')).not.toBeNull()
    expect(r.querySelector('.st__head .st-head')).toBeNull() // the cover and details give way
    expect(r.querySelector('.st-mapbox .mr-box__title')?.textContent).toContain('Map · Kyiv, Ukraine')
    expect(btn().getAttribute('aria-pressed')).toBe('true')
    act(() => void stationOnKey(key('m')))
    expect(r.querySelector('.st-mapbox')).toBeNull()
    act(() => void stationOnKey(key('m')))
    act(() => (r.querySelector('.st-mapbox .mr-sheet__close') as HTMLButtonElement).click())
    expect(r.querySelector('.st-head')).not.toBeNull()
    act(() => void stationOnKey(key('m')))
    const off = initKeymap()
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    off()
    expect(stationMapOpen.value).toBe(false)
    expect(activeTab.value).toBe('station') // Esc closed the map, not Now playing
  })

  it('a Station with no place: the Map button is off and m is left to the shell', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: { ...ST, country: undefined, countrycode: undefined, geo: undefined }, state: 'playing', access: 'cors' }
    const r = mount(<StationView />)
    expect(r.querySelector<HTMLButtonElement>('.st-act[aria-label="Map"], .st-act[title*="no place"]')?.disabled).toBe(true)
    expect(stationOnKey(key('m'))).toBe(false)
  })
})

