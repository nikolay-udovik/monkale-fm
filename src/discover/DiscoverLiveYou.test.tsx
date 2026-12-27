// Discover → Live shows us (spec §20): our own group pinned first, the refresh control, and the map following the selection.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, account, cursors, favorites, history, listeners, mutes, nowPlaying, results, settings, socialState } from '../core/store'
import type { ListenerPresence, Station } from '../core/types'

const join = vi.hoisted(() => vi.fn(async () => true))
const refresh = vi.hoisted(() => vi.fn(() => true))
vi.mock('../social', async (orig) => ({ ...(await orig<object>()), joinStation: join }))
vi.mock('../social/engine', async (orig) => ({ ...(await orig<object>()), refreshPresence: refresh }))
vi.mock('../api', async (orig) => ({ ...(await orig<object>()), stationsByUuid: vi.fn(async () => []) }))
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { DiscoverView } from './DiscoverView'
import { discoverTab } from './index'
import { dragPan, mapView, mobilePane, selectedLiveUnknown, setDiscoverView, setRegion, WORLD_VIEW, discoverView } from './map/state'
import { presenceSyncedAt } from '../social/engine'
import { shareTarget } from '../share'
import { viewport } from '../ui/mobile'
import { executeCommand } from '../ui/commands'
import { setCursor } from '../core/store'

const U1 = '11111111-1111-1111-1111-111111111111'
const U2 = '22222222-2222-2222-2222-222222222222'
const U3 = '33333333-3333-3333-3333-333333333333'
const ME = 'e'.repeat(64)
const st = (uuid: string, extra: Partial<Station> = {}): Station => ({ uuid, name: `Station ${uuid.slice(0, 2)}`, url: `https://${uuid}.example/s`, tags: [], countrycode: 'DE', ...extra })
const pres = (pubkey: string, stationUuid: string, at = 1, extra: Partial<ListenerPresence> = {}): ListenerPresence => ({
  pubkey,
  label: `Name${pubkey}`,
  stationUuid,
  stationName: `Live ${stationUuid.slice(0, 2)}`,
  stationUrl: `https://${stationUuid}.example/s`,
  at,
  expiresAt: 9e9,
  ...extra,
})
const key = (k: string, extra: object = {}) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1, ...extra })
const play = (s: Station, state: 'playing' | 'paused' | 'idle' = 'playing') => (nowPlaying.value = { ...IDLE_NOW_PLAYING, station: s, state })

describe('Discover Live: you are in it', () => {
  let root: HTMLElement
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
    join.mockClear()
    refresh.mockClear()
    shareTarget.value = null
    cursors.value = {}
    results.value = []
    favorites.value = []
    history.value = []
    mutes.value = []
    account.value = { pubkey: ME, label: 'GlitchRonin' }
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    settings.value = { ...settings.value, socialEnabled: true }
    listeners.value = []
    socialState.value = { conn: 'online', connected: 4, total: 6 }
    presenceSyncedAt.value = Date.now() - 12_000
    viewport.value = { w: 1280, h: 800, coarse: false }
    mapView.value = WORLD_VIEW
    discoverView.value = 'search'
    mobilePane.value = 'list'
    setRegion('list')
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<DiscoverView />, root))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    discoverView.value = 'search'
    vi.useRealTimers()
  })
  const rows = () => [...root.querySelectorAll('.dc-live')] as HTMLElement[]
  const names = (row: Element) => [...row.querySelectorAll('.dc-live__p .mr-who__name')].map((n) => n.textContent ?? '')
  const open = () => act(() => setDiscoverView('live'))

  it('we are first in our own group, marked (you), with `playing` instead of Join', () => {
    results.value = [st(U1, { name: 'Jazz FM' })]
    listeners.value = [pres('aa', U2, 5), pres('bb', U2, 6), pres('cc', U1, 4)]
    play(st(U1, { name: 'Jazz FM' }))
    open()
    expect(rows().length).toBe(2)
    const mine = rows()[0]!
    expect(mine.textContent).toContain('Jazz FM')
    expect(mine.querySelector('.dc-live__p')!.className).toContain('dc-live__you')
    expect(mine.querySelector('.dc-live__you')!.textContent).toContain('GlitchRonin')
    expect(mine.querySelector('.dc-live__you')!.textContent).toContain('(you)')
    expect(mine.textContent).toContain('◆ 2 listening') // us and Namecc
    expect(mine.textContent).toContain('playing')
    expect(mine.querySelector('button.mr-act.is-primary')).toBeNull() // no Join for our own group
    expect(rows()[1]!.querySelector('button.mr-act.is-primary')!.textContent).toContain('Join')
  })

  it('alone: our group shows `only you here right now · share this Station` and a share button', () => {
    results.value = [st(U1, { name: 'Jazz FM' })]
    play(st(U1, { name: 'Jazz FM' }))
    open()
    expect(rows().length).toBe(1)
    expect(rows()[0]!.textContent).toContain('◆ 1 listening')
    const alone = rows()[0]!.querySelector('.dc-live__alone')!
    expect(alone.textContent).toContain('only you here right now · share this Station')
    act(() => (alone.querySelector('button') as HTMLButtonElement).click())
    expect(shareTarget.value?.uuid).toBe(U1)
  })

  it('phone: only what the row needs: no "playing", no "(you)", no "only you here" note; others still listed', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    results.value = [st(U1, { name: 'Jazz FM' })]
    play(st(U1, { name: 'Jazz FM' }))
    open()
    const row = rows()[0]!
    expect(row.textContent).toContain('◆ 1 listening')
    expect(row.querySelector('.dc-live__now')).toBeNull()
    expect(row.querySelector('.dc-live__who')).toBeNull()
    expect(row.querySelector('.dc-live__alone')).toBeNull()
    act(() => void (listeners.value = [pres('b'.repeat(64), U1, 5)]))
    expect(names(rows()[0]!)).toEqual(['Name' + 'b'.repeat(64)])
    expect(rows()[0]!.textContent).not.toContain('(you)')
  })

  it('alone: its chat is the Station Room, so we can chat', () => {
    results.value = [st(U1, { name: 'Jazz FM' })]
    play(st(U1, { name: 'Jazz FM' }))
    open()
    expect(root.querySelector('.dc-chatbox .dc-chat')).not.toBeNull()
    expect(root.querySelector('.dc-chatbox .mr-soc__input input')).not.toBeNull()
    expect(root.querySelector('.dc-chatbox .mr-box__title')!.textContent).toContain('Jazz FM')
    // who's here lists us at once, before any relay echoes the Presence
    expect(root.querySelector('.dc-chatbox .mr-soc__who')!.textContent).toContain('(you)')
  })

  it('nobody else, not playing: no line about us, only the empty list', () => {
    open()
    expect(rows().length).toBe(0)
    expect(root.querySelector('.dc-live__note')).toBeNull()
  })

  it('not playing with others on: their groups, no line about us', () => {
    listeners.value = [pres('aa', U2, 5)]
    open()
    expect(rows().length).toBe(1)
    expect(root.querySelector('.dc-livelist .dc-live__note')).toBeNull()
  })

  it('a paused Station still counts; a stopped one does not', () => {
    play(st(U1), 'paused')
    open()
    expect(rows().length).toBe(1)
    act(() => void play(st(U1), 'idle'))
    expect(rows().length).toBe(0)
  })

  it('a private (imported) Station is not announced: a note, no group', () => {
    play(st('url:abc123'))
    open()
    expect(rows().length).toBe(0)
    expect(root.querySelector('.dc-live__note')!.textContent).toContain('private Station')
  })

  it('Social mode off: nothing of ours is shown', () => {
    play(st(U1))
    settings.value = { ...settings.value, socialEnabled: false }
    open()
    expect(rows().length).toBe(0)
    expect(root.querySelector('.dc-live__note')).toBeNull()
  })

  it('a muted Listener stays out, we stay in', () => {
    play(st(U1))
    listeners.value = [pres('aa', U1, 5), pres('bb', U1, 6)]
    mutes.value = ['aa']
    open()
    expect(rows()[0]!.textContent).toContain('◆ 2 listening')
    expect(names(rows()[0]!)).not.toContain('Nameaa')
    expect(names(rows()[0]!)).toContain('Namebb')
  })

  it('our group is selected by default; the map legend says `you`', () => {
    results.value = [st(U1, { name: 'Jazz FM', geo: { lat: 10, lon: 20 } })]
    listeners.value = [pres('aa', U2, 5), pres('bb', U2, 6)]
    play(st(U1, { name: 'Jazz FM', geo: { lat: 10, lon: 20 } }))
    open()
    expect(rows()[0]!.className).toContain('is-sel')
    expect(root.querySelector('.dc-map__bl')!.textContent).toContain('◉ you')
    expect(root.querySelector('.dc-map__bl')!.textContent).not.toContain('playing')
    act(() => void play(st(U1), 'idle'))
    expect(root.querySelector('.dc-map__bl')!.textContent).toContain('▶ playing')
  })
})

describe('Discover Live: refresh', () => {
  let root: HTMLElement
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
    refresh.mockClear()
    cursors.value = {}
    results.value = []
    mutes.value = []
    account.value = { pubkey: ME, label: 'GlitchRonin' }
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    settings.value = { ...settings.value, socialEnabled: true }
    listeners.value = []
    socialState.value = { conn: 'online', connected: 4, total: 6 }
    presenceSyncedAt.value = Date.now() - 12_000
    viewport.value = { w: 1280, h: 800, coarse: false }
    discoverView.value = 'live'
    setRegion('list')
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<DiscoverView />, root))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    discoverView.value = 'search'
    vi.useRealTimers()
  })

  it('the header shows `updated 12 s ago · relays 4/6` and keeps counting', () => {
    const head = () => root.querySelector('.dc-list .mr-box__head')!.textContent ?? ''
    expect(head()).toContain('updated 12 s ago · relays 4/6')
    act(() => void vi.advanceTimersByTime(3000))
    expect(head()).toContain('updated 15 s ago · relays 4/6')
    act(() => void (socialState.value = { conn: 'degraded', connected: 1, total: 6 }))
    expect(head()).toContain('relays 1/6')
  })

  it('the [r] refresh control and the r key both re-subscribe', () => {
    const btn = root.querySelector('.dc-livestat__b') as HTMLButtonElement
    expect(btn.textContent).toContain('[r]')
    expect(btn.textContent).toContain('refresh')
    act(() => btn.click())
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(discoverTab.onKey!(key('r'))).toBe(true)
    expect(refresh).toHaveBeenCalledTimes(2)
    setRegion('map')
    expect(discoverTab.onKey!(key('r'))).toBe(true)
    expect(refresh).toHaveBeenCalledTimes(3)
  })

  it('`:live refresh` refreshes too, and opens Live', async () => {
    act(() => void (discoverView.value = 'search'))
    await executeCommand('live refresh')
    expect(discoverView.value).toBe('live')
    expect(refresh).toHaveBeenCalledTimes(1)
    await executeCommand('live')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('outside Live, r is not ours: the Search view keeps it for the global refresh', () => {
    act(() => void (discoverView.value = 'search'))
    expect(discoverTab.onKey!(key('r'))).toBe(false)
    expect(refresh).not.toHaveBeenCalled()
  })

  it('Social mode off: Live is gone, back on Search with no Live header control', () => {
    act(() => void (settings.value = { ...settings.value, socialEnabled: false }))
    expect(discoverView.value).toBe('search')
    expect(root.querySelector('.dc-livestat')).toBeNull()
    expect(root.querySelector('.dc-list .mr-box__head')!.textContent).not.toContain('Live')
  })
})

describe('Discover Live: the map shows where the selected Station is', () => {
  let root: HTMLElement
  const A = st(U1, { name: 'Alpha', state: 'Bavaria', geo: { lat: 48, lon: 11 } })
  const B = st(U2, { name: 'Bravo', country: 'Japan', geo: { lat: 35, lon: 139 } })
  const C = st(U3, { name: 'Charlie', geo: { lat: -34, lon: 151 } })
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    cursors.value = {}
    results.value = [A, B, C]
    favorites.value = []
    history.value = []
    mutes.value = []
    account.value = { pubkey: ME, label: 'GlitchRonin' }
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    settings.value = { ...settings.value, socialEnabled: true }
    listeners.value = [pres('aa', U1, 9), pres('bb', U2, 8), pres('cc', U3, 7)]
    socialState.value = { conn: 'online', connected: 4, total: 6 }
    viewport.value = { w: 1280, h: 800, coarse: false }
    mapView.value = WORLD_VIEW
    discoverView.value = 'search'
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
  const near = (lat: number, lon: number) => {
    expect(mapView.value.lat).toBeCloseTo(lat, 0)
    expect(mapView.value.lon).toBeCloseTo(lon, 0)
  }

  it('flies to the Station when the selection changes (keys), and the zoom is a sensible one', () => {
    near(48, 11)
    expect(mapView.value.zoom).toBeGreaterThanOrEqual(6)
    act(() => setCursor('discover', 1))
    near(35, 139)
    act(() => setCursor('discover', 2))
    near(-34, 151)
  })

  it('a click on a row flies there', () => {
    act(() => (root.querySelectorAll('.dc-live')[1] as HTMLElement).click())
    near(35, 139)
  })

  it('moving the selection fast ends on the last one (nothing queues)', () => {
    act(() => {
      setCursor('discover', 1)
      setCursor('discover', 2)
      setCursor('discover', 0)
      setCursor('discover', 2)
    })
    near(-34, 151)
  })

  it('our own Station, selected by default, is where the map starts', () => {
    act(() => render(null, root))
    cursors.value = {}
    mapView.value = WORLD_VIEW
    discoverView.value = 'search'
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: C, state: 'playing' }
    act(() => render(<DiscoverView />, root))
    act(() => setDiscoverView('live'))
    near(-34, 151)
    expect(root.querySelector('.dc-live.is-sel')!.textContent).toContain('playing')
  })

  it('a manual pan or zoom is kept until the selection changes again', () => {
    act(() => dragPan(120, 80))
    const panned = { ...mapView.value }
    expect(panned.lat).not.toBeCloseTo(48, 0)
    act(() => void (listeners.value = [...listeners.value, pres('dd', U1, 10)])) // new Presence: the groups rebuild
    act(() => void (results.value = [...results.value]))
    expect(mapView.value).toEqual(panned)
    act(() => setCursor('discover', 1))
    near(35, 139)
  })

  it('no coordinates: the map title says `location unknown` and the view stays; it flies once they load', () => {
    act(() => void (results.value = [A, { ...B, geo: undefined }, C]))
    act(() => setCursor('discover', 1))
    const title = () => root.querySelector('.dc-mapbox .mr-box__title')!.textContent
    expect(selectedLiveUnknown.value).toBe(true)
    expect(title()).toContain('location unknown')
    near(48, 11) // did not move
    act(() => void (results.value = [A, B, C]))
    expect(selectedLiveUnknown.value).toBe(false)
    expect(title()).not.toContain('location unknown')
    near(35, 139)
  })

  it('phone: the Map tab shows the selected Station centred', () => {
    act(() => void (viewport.value = { w: 400, h: 800, coarse: true }))
    act(() => setCursor('discover', 1))
    act(() => void (mobilePane.value = 'map'))
    near(35, 139)
    expect(root.querySelector('.dc-map__canvas')).not.toBeNull()
  })

  it('phone: an unknown location is said in the map header', () => {
    act(() => void (results.value = [A, { ...B, geo: undefined }, C]))
    act(() => void (viewport.value = { w: 400, h: 800, coarse: true }))
    act(() => setCursor('discover', 1))
    act(() => void (mobilePane.value = 'map'))
    expect(root.querySelector('.dc-map__tl')!.textContent).toContain('location unknown')
  })
})
