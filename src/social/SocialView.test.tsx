import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'

vi.mock('../audio', () => ({ playStation: vi.fn(async () => {}) }))
vi.mock('../api', () => ({ stationsByUuid: vi.fn(async () => []), stationsNear: vi.fn(async () => []) }))
vi.mock('./nostr', () => ({ createNostrTransport: vi.fn() }))

import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, account, listeners, mutes, nowPlaying, roomMessages, settings, socialState } from '../core/store'
import { consentRequest } from './modals'
import { peekRoom, roomStation, roomStats } from './engine'
import { SocialModals } from './SocialModals'
import { StationRoomPanel, WhoIsHerePanel, listenersOn, roomOnKey } from './SocialView'

const View = () => (
  <>
    <WhoIsHerePanel station={{ uuid: "s1" }} />
    <StationRoomPanel />
  </>
)
const key = (k: string) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1 })
const PK = 'c'.repeat(64)
let root: HTMLElement | null = null
const mount = (el: preact.VNode) => {
  root = document.createElement('div')
  document.body.appendChild(root)
  render(el, root)
  return root
}
afterEach(() => {
  if (root) render(null, root)
  root?.remove()
  root = null
  settings.value = { ...DEFAULT_SETTINGS }
})

describe('Station Room panels', () => {
  it('with Social mode off the Room keys do nothing', () => {
    expect(roomOnKey(key('j'))).toBe(false)
  })

  it('listenersOn keeps only the Listeners on that Station', () => {
    const base = { stationName: 'x', stationUrl: 'u', at: 1, expiresAt: 2 }
    const all = [
      { ...base, pubkey: 'a', label: 'a', stationUuid: 's1' },
      { ...base, pubkey: 'b', label: 'b', stationUuid: 's2' },
    ]
    expect(listenersOn(all, 's1').map((p) => p.pubkey)).toEqual(['a'])
    expect(listenersOn(all, undefined)).toEqual([])
  })

  it('who is here and the chat show each Listener country flag; the pirate flag when none is shared', () => {
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true, listenerCountry: 'off' }
    socialState.value = { conn: 'online', connected: 4, total: 4 }
    account.value = { pubkey: 'a'.repeat(64), label: 'NeonOtter' }
    const at = Math.floor(Date.now() / 1000)
    const base = { stationUuid: 's1', stationName: 'Jazz FM', stationUrl: 'u', at, expiresAt: at + 900 }
    listeners.value = [
      { ...base, pubkey: PK, label: 'bob', cc: 'DE' },
      { ...base, pubkey: 'd'.repeat(64), label: 'alice' },
    ]
    roomStation.value = { uuid: 's1', name: 'Jazz FM' }
    roomMessages.value = [
      { id: 'm1', stationUuid: 's1', pubkey: PK, label: 'bob', text: 'hallo', at, pow: 16, mine: false, cc: 'DE' },
      { id: 'm2', stationUuid: 's1', pubkey: 'd'.repeat(64), label: 'alice', text: 'hi', at, pow: 16, mine: false },
    ]
    roomStats.value = { muted: 0, dropped: 0 }
    const r = mount(<View />)
    const here = [...r.querySelectorAll('.mr-soc__who-item')]
    expect(here[0]!.querySelector('.mr-flag')?.textContent).toBe('🇩🇪')
    expect(here[1]!.querySelector('.mr-flag')?.textContent).toBe('🏴‍☠️')
    const lines = [...r.querySelectorAll('.mr-soc__msg')]
    expect(lines[0]!.querySelector('.mr-flag')?.textContent).toBe('🇩🇪')
    expect(lines[1]!.querySelector('.mr-flag')?.textContent).toBe('🏴‍☠️')
  })

  it('who is here lists the Listeners on this Station with personas, and the Room shows the log and a discreet hidden line', () => {
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    socialState.value = { conn: 'online', connected: 4, total: 4 }
    account.value = { pubkey: 'a'.repeat(64), label: 'NeonOtter' }
    const base = { stationUuid: 's1', stationName: 'Jazz FM', stationUrl: 'u', at: Math.floor(Date.now() / 1000), expiresAt: Math.floor(Date.now() / 1000) + 900 }
    listeners.value = [
      { ...base, pubkey: PK, label: 'bob' },
      { ...base, pubkey: 'd'.repeat(64), label: 'alice' },
      { ...base, pubkey: 'e'.repeat(64), label: 'elsewhere', stationUuid: 's2' },
    ]
    roomStation.value = { uuid: 's1', name: 'Jazz FM' }
    roomMessages.value = [{ id: 'm1', stationUuid: 's1', pubkey: 'd'.repeat(64), label: 'alice', text: 'hi there', at: base.at, pow: 16, mine: false }]
    roomStats.value = { muted: 1, dropped: 2 }
    const r = mount(<View />)
    expect(r.textContent).toContain("who's here")
    expect(r.textContent).toContain('2 Listeners')
    expect(r.textContent).toContain('bob')
    expect(r.textContent).toContain('alice')
    expect(r.textContent).not.toContain('elsewhere')
    expect(r.textContent).not.toMatch(/guest|wallet/i) // no label of any kind
    expect(r.textContent).toContain('hi there')
    expect(r.textContent).toContain('1 muted · 2 dropped by the spam filter')
    expect(r.textContent).not.toContain('press g')
    expect(r.querySelector('.mr-soc__who svg')).not.toBeNull() // persona sprite
  })

  it('shows the persona avatar, name and dim #tag on every chat line, the same way for everyone', () => {
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    socialState.value = { conn: 'online', connected: 4, total: 4 }
    account.value = { pubkey: 'a'.repeat(64), label: 'NeonOtter' }
    roomStation.value = { uuid: 's1', name: 'Jazz FM' }
    const at = Math.floor(Date.now() / 1000)
    roomMessages.value = [
      { id: 'g1', stationUuid: 's1', pubkey: '4abf' + 'c'.repeat(60), label: 'GlitchRonin', text: 'yo', at, pow: 16, mine: false },
      { id: 'g2', stationUuid: 's1', pubkey: 'd'.repeat(64), label: 'bob', text: 'hi', at, pow: 16, mine: false },
    ]
    const r = mount(<View />)
    const msgs = r.querySelectorAll('.mr-soc__msg')
    expect(msgs[0].querySelector('svg')).not.toBeNull()
    expect(msgs[0].textContent).toContain('GlitchRonin#4abf')
    expect(msgs[1].querySelector('svg')).not.toBeNull()
    expect(msgs[1].textContent).toContain('bob#dddd') // a nickname replaces the name, the tag stays
    expect(r.textContent).not.toMatch(/guest|wallet/i)
  })

  it('explains an empty room whose messages are all muted', () => {
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    socialState.value = { conn: 'online', connected: 4, total: 4 }
    account.value = { pubkey: 'a'.repeat(64), label: 'NeonOtter' }
    roomStation.value = { uuid: 's1', name: 'Jazz FM' }
    roomMessages.value = []
    roomStats.value = { muted: 2, dropped: 0 }
    const r = mount(<View />)
    expect(r.textContent).toContain('2 muted')
    expect(r.textContent).toContain('No visible messages.')
    expect(r.textContent).not.toContain('No messages yet')
    roomStats.value = { muted: 0, dropped: 0 }
    expect(mount(<View />).textContent).toContain('No messages yet.')
  })

  it('x on the selected message mutes its author; your own message is left alone', () => {
    mutes.value = []
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    account.value = { pubkey: 'a'.repeat(64), label: 'NeonOtter' }
    const at = Math.floor(Date.now() / 1000)
    roomMessages.value = [{ id: 'm1', stationUuid: 's1', pubkey: PK, label: 'bob', text: 'yo', at, pow: 16, mine: false }]
    expect(roomOnKey(key('x'))).toBe(true)
    expect(mutes.value).toEqual([PK])
    mutes.value = []
    roomMessages.value = [{ id: 'm2', stationUuid: 's1', pubkey: 'a'.repeat(64), label: 'NeonOtter', text: 'me', at, pow: 16, mine: true }]
    expect(roomOnKey(key('x'))).toBe(true)
    expect(mutes.value).toEqual([])
  })

  it('the panels default to the playing Station; an explicit Station shows its own Room and Listeners', () => {
    const PLAYING = '96062a7b-0601-11e8-ae97-52543be04c81'
    const OTHER = '11111111-2222-3333-4444-555555555555'
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    socialState.value = { conn: 'online', connected: 4, total: 4 }
    account.value = { pubkey: 'a'.repeat(64), label: 'NeonOtter' }
    const at = Math.floor(Date.now() / 1000)
    roomStation.value = { uuid: PLAYING, name: 'Jazz FM' }
    roomMessages.value = [{ id: 'x1', stationUuid: PLAYING, pubkey: PK, label: 'bob', text: 'playing room line', at, pow: 16, mine: false }]
    const base = { stationName: 'x', stationUrl: 'u', at, expiresAt: at + 900 }
    listeners.value = [
      { ...base, pubkey: PK, label: 'bob', stationUuid: PLAYING },
      { ...base, pubkey: 'e'.repeat(64), label: 'carol', stationUuid: OTHER },
      { ...base, pubkey: 'f'.repeat(64), label: 'dave', stationUuid: OTHER },
    ]
    const def = mount(<><WhoIsHerePanel /><StationRoomPanel /></>)
    expect(def.textContent).toContain('playing room line')
    expect(def.querySelector('.mr-soc__here')?.textContent).toContain('1 Listener')
    render(null, def)
    peekRoom(OTHER, 'Rock FM')
    const room = { uuid: OTHER, name: 'Rock FM' }
    const exp = mount(<><WhoIsHerePanel station={room} /><StationRoomPanel station={room} /></>)
    expect(exp.textContent).not.toContain('playing room line')
    expect(exp.textContent).toContain('No messages yet')
    expect(exp.querySelector('.mr-soc__here')?.textContent).toContain('2 Listeners')
    // a peeked Room is read-only: Join in place of the input
    expect(exp.querySelector('.mr-soc__input input')).toBeNull()
    expect(exp.querySelector('.mr-soc__join button')?.textContent).toContain('Join')
    // the explicit Station is the playing one: it shows the playing Room
    render(null, exp)
    const same = mount(<StationRoomPanel station={{ uuid: PLAYING }} />)
    expect(same.textContent).toContain('playing room line')
    peekRoom(null)
    roomStation.value = null
    roomMessages.value = []
    listeners.value = []
  })

  it('you: first in who is here and able to write only when listening to the Station (joined); no "you:" line', () => {
    const PLAYING = '96062a7b-0601-11e8-ae97-52543be04c81'
    const ME = 'a'.repeat(64)
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    socialState.value = { conn: 'online', connected: 4, total: 4 }
    account.value = { pubkey: ME, label: 'NeonOtter' }
    const st = { uuid: PLAYING, name: 'Jazz FM', url: 'https://x/s', tags: [] }
    const at = Math.floor(Date.now() / 1000)
    const base = { stationName: 'Jazz FM', stationUrl: 'u', at, expiresAt: at + 900, stationUuid: PLAYING }
    listeners.value = [
      { ...base, pubkey: PK, label: 'bob' },
      { ...base, pubkey: ME, label: 'NeonOtter' },
    ]
    roomStation.value = { uuid: PLAYING, name: 'Jazz FM' }
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st, state: 'playing', access: 'cors' }
    const room = { uuid: PLAYING, name: 'Jazz FM' }
    const on = mount(<><WhoIsHerePanel station={room} /><StationRoomPanel station={room} /></>)
    expect(on.querySelector('.mr-soc__who-item')!.textContent).toContain('(you)')
    expect(on.querySelector('.mr-soc__input input')).not.toBeNull()
    expect(on.querySelector('.mr-soc__bar')!.textContent).not.toContain('you:')
    render(null, on)
    // Idle (not playing it): not joined. The Room reads, Join stands in for the input.
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st, state: 'idle' }
    const off = mount(<StationRoomPanel station={room} />)
    expect(off.querySelector('.mr-soc__input input')).toBeNull()
    expect(off.querySelector('.mr-soc__join')).not.toBeNull()
    render(null, off)
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    roomStation.value = null
    listeners.value = []
  })

  it('roomOnKey works on an explicit Station: x mutes the author of its selected message', () => {
    mutes.value = []
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
    account.value = { pubkey: 'a'.repeat(64), label: 'NeonOtter' }
    // nothing is open for this Station: no messages, so nothing to mute
    expect(roomOnKey(key('x'), { uuid: '11111111-2222-3333-4444-555555555555' })).toBe(false)
    expect(mutes.value).toEqual([])
  })

  it('renders the consent modal with what becomes public', () => {
    consentRequest.value = { resolve: () => {} }
    const r = mount(<SocialModals />)
    expect(r.querySelector('.mr-modal')).not.toBeNull()
    expect(r.textContent).toContain('the Station you are playing')
    expect(r.textContent).toContain('join the same Station with one click')
    expect(r.textContent).not.toContain('Presence')
    expect(r.querySelector('a[href="https://nostr.com"]')).not.toBeNull()
    expect(r.textContent).toContain('your random name')
    expect(r.textContent).toContain('Those servers see your IP address') // the IP note lives in the Nostr part only
    expect(r.textContent).toContain('Be kind in chat')
    const coc = r.querySelector('button.mr-coc') as HTMLButtonElement
    expect(coc.textContent).toBe('▸ code of conduct')
    expect(r.querySelector('.mr-coc__text')).toBeNull()
    act(() => coc.click())
    expect(coc.textContent).toBe('▾ code of conduct')
    expect(r.querySelector('.mr-coc__text')?.textContent).toContain('Be kind. People come here to listen to music.')
    expect(r.querySelectorAll('.mr-coc__text li').length).toBe(5)
    expect(r.querySelector('.mr-coc__text')?.textContent).toContain('Anyone can mute anyone')
    expect(r.textContent).toContain('start a new random name any time')
    expect(r.textContent).toContain('Messages may stay on those servers')
    expect(r.textContent).toContain('your country flag')
    expect(r.textContent).toContain('unless you turn it off here')
    expect(r.querySelector('.mr-soc__check input')).not.toBeNull()
    expect(r.querySelectorAll('.mr-soc__check').length).toBe(2) // flag and IP lookup; no fresh-Persona checkbox
    expect(r.textContent).not.toMatch(/fresh Persona/i)
    expect(r.textContent).not.toMatch(/wallet|\bens\b|ethereum|guest/i)
    consentRequest.value = null
  })
})

describe('the chat panels', () => {
  it('chatPanelsOn follows Social mode only; an old stored socialPanels is ignored', async () => {
    const { chatPanelsOn } = await import('./panels')
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: false, ...({ socialPanels: true } as object) }
    expect(chatPanelsOn.value).toBe(false)
    settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true, ...({ socialPanels: false } as object) }
    expect(chatPanelsOn.value).toBe(true)
  })
})

describe('message times', () => {
  it('today: the time; an earlier day: the date too; another year: the year too', async () => {
    const { hm } = await import('./SocialView')
    const now = new Date(2026, 11, 27, 15, 0).getTime()
    const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m, d, h, min).getTime() / 1000
    expect(hm(at(2026, 11, 27, 12, 19), now)).toBe('12:19')
    expect(hm(at(2026, 11, 20, 12, 19), now)).toBe('Dec 20 12:19')
    expect(hm(at(2025, 0, 3, 9, 5), now)).toBe('Jan 3 2025 09:05')
  })
})
