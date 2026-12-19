import { readFileSync } from 'node:fs'
import { join as pathJoin } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, account, cursors, favorites, history, listeners, mutes, nowPlaying, results, settings } from '../core/store'
import type { ListenerPresence, Station } from '../core/types'

const join = vi.hoisted(() => vi.fn(async () => true))
const setSocial = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../social', async (orig) => ({ ...(await orig<object>()), joinStation: join, setSocialEnabled: setSocial }))
vi.mock('../api', async (orig) => ({ ...(await orig<object>()), stationsByUuid: vi.fn(async () => []) }))
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { DiscoverView } from './DiscoverView'
import { discoverTab } from './index'
import { discoverRegion, discoverView, mapView, mobilePane, setDiscoverView, setRegion, WORLD_VIEW } from './map/state'
import { chatUnread, peekStation, roomStation } from '../social/engine'
import { roomMessages } from '../core/store'
import { viewport } from '../ui/mobile'

const st = (uuid: string, extra: Partial<Station> = {}): Station => ({ uuid, name: `Station ${uuid}`, url: `https://${uuid}.example/s`, tags: [], countrycode: 'DE', codec: 'MP3', bitrate: 128, ...extra })
const pres = (pubkey: string, stationUuid: string, at = 1, extra: Partial<ListenerPresence> = {}): ListenerPresence => ({
  pubkey,
  label: `Name${pubkey}`,
  stationUuid,
  stationName: `Live ${stationUuid}`,
  stationUrl: `https://${stationUuid}.example/s`,
  at,
  expiresAt: 9e9,
  ...extra,
})
const key = (k: string, extra: object = {}) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1, ...extra })

describe('Discover Live view', () => {
  let root: HTMLElement
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    join.mockClear()
    setSocial.mockClear()
    cursors.value = {}
    results.value = [st('jazz', { name: 'Jazz FM' })]
    favorites.value = []
    history.value = []
    mutes.value = []
    account.value = null
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    settings.value = { ...settings.value, socialEnabled: true }
    listeners.value = []
    discoverView.value = 'search'
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<DiscoverView />, root))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    discoverView.value = 'search'
  })

  const rows = () => [...root.querySelectorAll('.dc-live')]

  it('rows: flag and name, codec and bitrate, listener count, avatars with country flags (pirate flag without a cc)', () => {
    listeners.value = [pres('aa', 'jazz', 5, { cc: 'DE' }), pres('bb', 'jazz', 4, { cc: 'FR' }), pres('cc', 'rock', 3)]
    act(() => setDiscoverView('live'))
    expect(rows().length).toBe(2)
    const t = rows()[0]!.textContent ?? ''
    expect(t).toContain('🇩🇪')
    expect(t).toContain('Live jazz')
    expect(t).toContain('MP3 · 128')
    expect(t).toContain('◆ 2 listening')
    expect(rows()[0]!.querySelectorAll('.mr-pa').length).toBe(2)
    expect([...rows()[0]!.querySelectorAll('.mr-flag')].map((f) => f.textContent)).toEqual(['🇩🇪', '🇫🇷'])
    expect(rows()[1]!.textContent).toContain('◆ 1 listening')
    // a Listener without a cc shows the pirate flag
    expect([...rows()[1]!.querySelectorAll('.mr-flag')].map((f) => f.textContent)).toEqual(['🏴‍☠️'])
    expect(root.textContent).not.toContain('GUEST')
  })

  it('shows up to 5 avatars, the selected row shows all listeners', () => {
    listeners.value = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((p, i) => pres(p, 'jazz', 10 - i))
    act(() => setDiscoverView('live'))
    expect(rows()[0]!.querySelectorAll('.mr-pa').length).toBe(7) // selected (cursor 0): everyone
    expect(rows()[0]!.querySelectorAll('.mr-who').length).toBe(7)
    act(() => void (listeners.value = [...listeners.value, ...['x', 'y', 'z'].map((p) => pres(p, 'rock', 1))]))
    // move the cursor to the second row: the first collapses to 5 and a "+2 more"
    act(() => (rows()[1] as HTMLElement).click())
    expect(rows()[0]!.querySelectorAll('.mr-pa').length).toBe(5)
    expect(rows()[0]!.textContent).toContain('+2 more')
  })

  it('Enter in the list Joins the selected Station; the button Joins too; a and d do nothing', () => {
    listeners.value = [pres('aa', 'jazz'), pres('bb', 'jazz'), pres('cc', 'rock')]
    act(() => setDiscoverView('live'))
    expect(discoverTab.onKey!(key('Enter'))).toBe(true)
    expect(join).toHaveBeenCalledWith('jazz', 'Live jazz')
    expect(discoverTab.onKey!(key('a'))).toBe(true)
    expect(favorites.value.length).toBe(0)
    act(() => (rows()[1]!.querySelector('button') as HTMLButtonElement).click())
    expect(join).toHaveBeenCalledWith('rock', 'Live rock')
  })

  it('Social mode off: no Live view at all, no sub-tab bar and no explainer card', () => {
    act(() => void (settings.value = { ...settings.value, socialEnabled: false }))
    act(() => setDiscoverView('live'))
    expect(discoverView.value).toBe('search')
    expect(rows().length).toBe(0)
    expect(root.querySelector('.dc-off')).toBeNull()
    expect(root.querySelector('.mr-subtab')).toBeNull()
  })

  it('Social mode on and nobody else there says so', () => {
    act(() => setDiscoverView('live'))
    expect(root.textContent).toContain('Nobody else is listening right now · share a Station to invite friends')
  })

  it('the badge counts live Stations and follows the list', () => {
    act(() => void (listeners.value = [pres('aa', 'jazz'), pres('cc', 'rock')]))
    expect(root.querySelectorAll('.mr-subtab')[1]!.textContent).toBe('[ ◉ Live 2 ]')
    act(() => void (listeners.value = [pres('aa', 'jazz')]))
    expect(root.querySelectorAll('.mr-subtab')[1]!.textContent).toBe('[ ◉ Live 1 ]')
  })

  it('a muted Listener leaves the list', () => {
    listeners.value = [pres('aa', 'jazz'), pres('cc', 'rock')]
    act(() => setDiscoverView('live'))
    act(() => void (mutes.value = ['cc']))
    expect(rows().length).toBe(1)
  })

  it('there is no old live-now chip', () => {
    expect(root.querySelector('.dc-live.dc-src')).toBeNull()
    expect(root.textContent).not.toContain('live now')
  })
})

const U1 = '11111111-1111-1111-1111-111111111111'
const U2 = '22222222-2222-2222-2222-222222222222'

describe('Discover Live: the map and the chat side by side (spec §25, §29)', () => {
  let root: HTMLElement
  const msg = (id: string, text: string, at: number, uuid = U1) => ({ id, stationUuid: uuid, pubkey: 'f'.repeat(64), label: 'bob', text, at, pow: 16, mine: false })
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    join.mockClear()
    cursors.value = {}
    results.value = []
    favorites.value = []
    history.value = []
    mutes.value = []
    account.value = null
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    settings.value = { ...settings.value, socialEnabled: true }
    listeners.value = [pres('aa', U1, 5), pres('bb', U1, 4), pres('cc', U2, 3)]
    roomStation.value = null
    roomMessages.value = []
    discoverView.value = 'search'
    mapView.value = WORLD_VIEW
    mobilePane.value = 'list'
    setRegion('list')
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<DiscoverView />, root))
    act(() => setDiscoverView('live'))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    discoverView.value = 'search'
    viewport.value = { w: 1280, h: 800, coarse: false }
  })

  const rowEls = () => [...root.querySelectorAll('.dc-live')] as HTMLElement[]

  it('the right column is two windows at once: the small map on top, the chat below; no [ map ] [ chat ] switch', () => {
    expect(root.querySelector('.mr-subtab.is-on')!.textContent).toContain('Live') // the Live sub-tab is the active one
    const side = root.querySelector('.dc-side')!
    expect([...side.children].map((c) => c.className.split(' ').filter((x) => x.startsWith('dc-') && x !== 'dc-mapbox--small')[0])).toEqual(['dc-mapbox', 'dc-chatbox'])
    expect(side.querySelector('.dc-mapbox .dc-map__canvas')).not.toBeNull()
    expect(side.querySelector('.dc-chatbox .dc-chat')).not.toBeNull()
    // Not joined (not listening to it): the Room is read-only, Join in place of the input.
    expect(side.querySelector('.dc-chatbox .mr-soc__input input')).toBeNull()
    expect(side.querySelector('.dc-chatbox .mr-soc__join button')?.textContent).toContain('Join')
    expect(root.querySelector('.dc-pane')).toBeNull()
    expect(root.querySelector('.dc-vbtn')).toBeNull()
    expect(root.textContent).not.toContain('[ map ]')
  })

  it('the map window is the small one (about 40% of the column) and carries the always-visible [m] key', () => {
    const css = readFileSync(pathJoin(process.cwd(), 'src/discover/discover.css'), 'utf8')
    expect(css).toMatch(/\.dc-side \{[^}]*grid-template-rows: minmax\(0, 2fr\) minmax\(0, 3fr\)/)
    expect(root.querySelector('.dc-mapbox .mr-box__title')!.textContent).toMatch(/^\[m\] Map/)
    expect(root.querySelector('.dc-mapbox .mr-box__title [data-winkey]')!.getAttribute('data-winkey')).toBe('m')
    expect(root.querySelector('.dc-chatbox .mr-box__title [data-winkey]')!.getAttribute('data-winkey')).toBe('i') // the chat window shows [i]
    expect(root.querySelector('.dc-list .mr-box__title [data-winkey]')!.getAttribute('data-winkey')).toBe('s')
  })

  it('w does nothing in the Live view any more (the toggle is gone)', () => {
    expect(discoverTab.onKey!(key('w'))).toBe(false)
    expect(root.querySelector('.dc-map__canvas')).not.toBeNull()
    expect(root.querySelector('.dc-chat')).not.toBeNull()
  })

  it('the map follows the selected live Station: centred and zoomed in, with its listener markers', () => {
    act(() => void (results.value = [st(U1, { name: 'Jazz', geo: { lat: 10, lon: 20 } }), st(U2, { name: 'Rock', geo: { lat: -30, lon: 140 } })]))
    expect(mapView.value.zoom).toBeGreaterThanOrEqual(6)
    expect(mapView.value.lat).toBeCloseTo(10, 0)
    expect(mapView.value.lon).toBeCloseTo(20, 0)
    act(() => rowEls()[1]!.click())
    expect(mapView.value.zoom).toBeGreaterThanOrEqual(6)
    expect(mapView.value.lat).toBeCloseTo(-30, 0)
    expect(mapView.value.lon).toBeCloseTo(140, 0)
    expect(root.querySelector('.dc-map__bl')!.textContent).toContain('◆ Listeners')
  })

  it('shows the selected Station: who is here, messages, and Join (read-only until joined); selecting another row switches the Room', () => {
    expect(peekStation.value?.uuid).toBe(U1)
    expect(root.querySelector('.dc-chatbox .mr-box__title')?.textContent).toBe('[i] Chat · Live ' + U1)
    expect(root.querySelector('.mr-soc__here')?.textContent).toContain('2 Listeners')
    expect(root.querySelector('.mr-soc__input input')).toBeNull()
    expect(root.querySelector('.mr-soc__join')).not.toBeNull()
    act(() => rowEls()[1]!.click())
    expect(peekStation.value?.uuid).toBe(U2)
    expect(root.querySelector('.mr-soc__here')?.textContent).toContain('1 Listener')
  })

  it('the chat is on screen, so what it holds counts as read at once', () => {
    const at = Math.floor(Date.now() / 1000) + 5
    act(() => void (roomStation.value = { uuid: U1, name: 'Live' }))
    act(() => void (roomMessages.value = [msg('a', 'hi', at), msg('b', 'there', at + 1)]))
    expect(root.querySelector('.mr-soc__log')?.textContent).toContain('there')
    expect(chatUnread(U1)).toBe(0)
  })

  it('Join plays the Station and keeps the chat on screen', () => {
    setRegion('chat')
    expect(discoverTab.onKey!(key('Enter'))).toBe(true)
    expect(join).toHaveBeenCalledWith(U1, 'Live ' + U1)
    act(() => (rowEls()[1]!.querySelector('button') as HTMLButtonElement).click())
    expect(join).toHaveBeenCalledWith(U2, 'Live ' + U2)
    expect(root.querySelector('.dc-chat')).not.toBeNull()
    expect(root.querySelector('.dc-map__canvas')).not.toBeNull()
  })

  it('Tab walks list, map, chat; j and k stay in the chat; i writes nothing in a Room not joined', () => {
    setRegion('list')
    discoverTab.onKey!(key('Tab'))
    expect(discoverRegion.value).toBe('map')
    discoverTab.onKey!(key('Tab'))
    expect(discoverRegion.value).toBe('chat')
    expect(discoverTab.onKey!(key('j'))).toBe(true)
    expect(cursors.value['discover'] ?? 0).toBe(0)
    discoverTab.onKey!(key('Tab'))
    expect(discoverRegion.value).toBe('list')
    setRegion('map')
    discoverTab.onKey!(key('i'))
    expect(root.querySelector('.mr-soc__input input')).toBeNull()
    expect(document.activeElement?.tagName).not.toBe('INPUT')
  })

  it('leaving the Live view closes the Room', () => {
    expect(peekStation.value?.uuid).toBe(U1)
    act(() => setDiscoverView('search'))
    expect(peekStation.value).toBeNull()
    act(() => setDiscoverView('live'))
    expect(peekStation.value?.uuid).toBe(U1)
    act(() => render(null, root))
    expect(peekStation.value).toBeNull()
  })

  it('Social mode off while Live is showing: back to Search, the chat window and the Room are gone', () => {
    act(() => void (settings.value = { ...settings.value, socialEnabled: false }))
    expect(discoverView.value).toBe('search')
    expect(root.querySelector('.dc-chat')).toBeNull()
    expect(root.querySelector('.dc-chatbox')).toBeNull()
    expect(root.querySelector('.dc-off')).toBeNull()
    expect(root.querySelector('.mr-subtab')).toBeNull()
    expect(peekStation.value).toBeNull()
  })

  it('phone: no List | Map | Chat switch; the chat button of a live Station opens its chat, ‹ list goes back', () => {
    act(() => void (viewport.value = { w: 400, h: 800, coarse: true }))
    expect(root.querySelector('.dc-seg')).toBeNull()
    const chat = root.querySelector('.dc-live__chat') as HTMLButtonElement
    expect(chat.textContent).toMatch(/^chat/)
    act(() => chat.click())
    expect(mobilePane.value).toBe('chat')
    expect(root.querySelector('.dc-chat')).not.toBeNull()
    expect(root.querySelector('.dc-mbar__title')?.textContent).toBe('chat · Live ' + U1)
    act(() => (root.querySelector('.dc-mbar__back') as HTMLButtonElement).click())
    expect(mobilePane.value).toBe('list')
    expect(root.querySelector('.dc-chat')).toBeNull()
  })
})

describe('Discover with Social mode off: no Live, no chat', () => {
  let root: HTMLElement
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    cursors.value = {}
    results.value = [st('jazz', { name: 'Jazz FM' })]
    mutes.value = []
    account.value = null
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    listeners.value = []
    settings.value = { ...settings.value, socialEnabled: false }
    viewport.value = { w: 1280, h: 800, coarse: false }
    discoverView.value = 'search'
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<DiscoverView />, root))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    discoverView.value = 'search'
    settings.value = { ...settings.value, socialEnabled: true }
    setRegion('list')
  })

  it('desktop: no sub-tab bar, no chat box, no off card, no side column: the Search view with the map taking the whole right side (full, not the small one)', () => {
    expect(root.querySelector('.mr-subtabs')).toBeNull()
    expect(root.querySelector('.dc-chatbox')).toBeNull()
    expect(root.querySelector('.dc-side')).toBeNull()
    expect(root.querySelector('.mr-soc__off')).toBeNull()
    expect(root.querySelector('.dc-off')).toBeNull()
    expect(root.querySelector('.dc-live')).toBeNull()
    const maps = root.querySelectorAll('.dc-main > .mr-box')
    expect(maps.length).toBe(2) // the Stations list and the map
    expect(root.querySelector('.dc-mapbox')).not.toBeNull()
    expect(root.querySelector('.dc-mapbox--small')).toBeNull()
  })

  it('Tab cycles the search bar, the list and the map only; `i` is no key', () => {
    setRegion('list')
    expect(discoverTab.onKey!(key('Tab'))).toBe(true)
    expect(discoverRegion.value).toBe('map')
    expect(discoverTab.onKey!(key('Tab'))).toBe(true)
    expect(discoverRegion.value).toBe('query')
    setRegion('list')
    expect(discoverTab.onKey!(key('i'))).toBe(false)
    setRegion('map')
    expect(discoverTab.onKey!(key('i'))).toBe(false)
  })

  it('phone: List | Map | Filters under the search box, and no chat', () => {
    act(() => void (viewport.value = { w: 400, h: 800, coarse: true }))
    expect(root.querySelector('.dc-seg')).toBeNull()
    expect(root.querySelector('.dc-query .dc-filtertoggle')).toBeNull() // no button in the search row: the bar has it
    expect([...root.querySelectorAll('[data-subtab]')].map((t) => t.getAttribute('data-subtab'))).toEqual(['list', 'map', 'filters'])
    expect(root.querySelector('.dc-mbar')).toBeNull()
    expect(root.querySelector('.dc-live__chat')).toBeNull()
    expect(root.querySelector('.mr-soc__off')).toBeNull()
  })

  it('Social mode on brings the sub-tab bar and, in Live, the chat column back', () => {
    act(() => void (settings.value = { ...settings.value, socialEnabled: true }))
    expect(root.querySelector('.mr-subtabs')).not.toBeNull()
    act(() => setDiscoverView('live'))
    expect(root.querySelector('.dc-side .dc-chatbox')).not.toBeNull()
    expect(root.querySelector('.dc-mapbox--small')).not.toBeNull()
  })
})
