import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const subs = new Map<string, { cb: (m: unknown) => void; closed: boolean }[]>()
  const fake = {
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(),
    publishPresence: vi.fn(async () => {}),
    publishRoom: vi.fn(async () => {}),
    status: () => ({ connected: 4, total: 4 }),
    subscribePresence: vi.fn(() => () => {}),
    subscribeRoom: vi.fn((uuid: string, _url: string, cb: (m: unknown) => void) => {
      const entry = { cb, closed: false }
      subs.set(uuid, [...(subs.get(uuid) ?? []), entry])
      return () => {
        entry.closed = true
      }
    }),
  }
  return { fake, subs, create: vi.fn(() => fake) }
})

vi.mock('./nostr', () => ({ createNostrTransport: h.create }))
vi.mock('../audio', () => ({ playStation: vi.fn(async () => {}) }))
vi.mock('../api', () => ({ stationsByUuid: vi.fn(async () => []) }))

import { DEFAULT_SETTINGS, nowPlaying, roomMessages, settings } from '../core/store'
import type { Station } from '../core/types'
import { initAccount } from './account'
import { CONSENT_KEY, chatUnread, initSocial, markChatRead, peekRoom, peekStation, roomMessagesFor, sendRoomMessage, setSocialEnabled, unreadCount } from './engine'

const PLAY = '96062a7b-0601-11e8-ae97-52543be04c81'
const OTHER = '11111111-2222-3333-4444-555555555555'
const playing = { uuid: PLAY, name: 'Jazz FM', url: 'https://x/stream', tags: [] } as Station
const nowS = () => Math.floor(Date.now() / 1000)
const PK = 'c'.repeat(64)
let seq = 0
const message = (stationUuid: string, text: string, over = {}) => ({ id: 'p' + ++seq, stationUuid, pubkey: PK, label: 'GlitchRonin', text, at: nowS(), pow: 18, mine: false, ...over })
const live = (uuid: string) => h.subs.get(uuid)?.filter((s) => !s.closed) ?? []

beforeAll(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  localStorage.setItem(CONSENT_KEY, JSON.stringify({ v: 1, at: 1 }))
  settings.value = { ...DEFAULT_SETTINGS }
  initAccount()
  initSocial()
  await setSocialEnabled(true)
  await vi.advanceTimersByTimeAsync(10)
})
afterAll(async () => {
  await setSocialEnabled(false)
  await vi.advanceTimersByTimeAsync(7000)
  vi.useRealTimers()
})

describe('peekRoom', () => {
  it('subscribes to the Station without publishing Presence, and unsubscribes on null', async () => {
    peekRoom(OTHER, 'Rock FM')
    await vi.advanceTimersByTimeAsync(200)
    expect(live(OTHER)).toHaveLength(1)
    expect(peekStation.value).toEqual({ uuid: OTHER, name: 'Rock FM' })
    expect(h.fake.publishPresence).not.toHaveBeenCalled()
    peekRoom(null)
    expect(live(OTHER)).toHaveLength(0)
    expect(peekStation.value).toBeNull()
  })

  it('switching Station closes the old Room; the same Station twice subscribes once', async () => {
    peekRoom(OTHER, 'Rock FM')
    peekRoom(OTHER, 'Rock FM')
    expect(live(OTHER)).toHaveLength(1)
    peekRoom(PLAY, 'Jazz FM')
    expect(live(OTHER)).toHaveLength(0)
    peekRoom(null)
  })

  it('has its own buffer next to the playing Station, with the same receive rules and dedupe', async () => {
    nowPlaying.value = { station: playing, state: 'playing', access: 'cors', recording: false }
    await vi.advanceTimersByTimeAsync(1500)
    expect(live(PLAY)).toHaveLength(1)
    peekRoom(OTHER, 'Rock FM')
    const peeked = live(OTHER)[0]!
    peeked.cb(message(OTHER, 'hello peek'))
    peeked.cb(message(OTHER, 'low work', { pow: 11 }))
    const dup = message(OTHER, 'same id')
    peeked.cb(dup)
    peeked.cb(dup)
    live(PLAY)[0]!.cb(message(PLAY, 'hello playing'))
    await vi.advanceTimersByTimeAsync(200)
    expect(roomMessagesFor(OTHER).map((m) => m.text)).toEqual(['hello peek', 'same id'])
    expect(roomMessages.value.map((m) => m.text)).toEqual(['hello playing'])
    expect(roomMessagesFor('nobody')).toEqual([])
  })

  it('a Room message for another Station is ignored', async () => {
    live(OTHER)[0]!.cb(message(PLAY, 'wrong room'))
    await vi.advanceTimersByTimeAsync(200)
    expect(roomMessagesFor(OTHER).map((m) => m.text)).not.toContain('wrong room')
  })

  it('a peeked Room is read-only: posting goes only to the playing Station (joined)', async () => {
    expect(await sendRoomMessage('to the peeked room', OTHER)).toBe(false)
    expect(h.fake.publishRoom).not.toHaveBeenCalled()
    expect(await sendRoomMessage('to the playing room')).toBe(true)
    expect(h.fake.publishRoom).toHaveBeenLastCalledWith(PLAY, '', 'to the playing room', expect.anything())
    await vi.advanceTimersByTimeAsync(2100)
    expect(await sendRoomMessage('also the playing room', PLAY)).toBe(true)
    await vi.advanceTimersByTimeAsync(2100)
    expect(await sendRoomMessage('nowhere', 'not-subscribed')).toBe(false)
    expect(h.fake.publishRoom).toHaveBeenCalledTimes(2)
  })

  it('peeking the playing Station makes no second subscription and reads the playing Room', async () => {
    peekRoom(PLAY, 'Jazz FM')
    expect(live(PLAY)).toHaveLength(1)
    expect(live(OTHER)).toHaveLength(0)
    expect(roomMessagesFor(PLAY).map((m) => m.text)).toEqual(['hello playing'])
    peekRoom(null)
  })

  it('is cleared when Social mode goes off and picked up again when it comes back', async () => {
    peekRoom(OTHER, 'Rock FM')
    live(OTHER)[0]!.cb(message(OTHER, 'before mute'))
    await vi.advanceTimersByTimeAsync(200)
    expect(roomMessagesFor(OTHER).length).toBe(1)
    await setSocialEnabled(false)
    await vi.advanceTimersByTimeAsync(50)
    expect(roomMessagesFor(OTHER)).toEqual([])
    expect(live(OTHER)).toHaveLength(0)
    await setSocialEnabled(true) // the wanted Station is picked up again
    await vi.advanceTimersByTimeAsync(50)
    expect(live(OTHER)).toHaveLength(1)
    peekRoom(null)
  })
})

describe('unread', () => {
  it('unreadCount counts only newer messages from others', () => {
    const m = (at: number, mine = false) => message(OTHER, 'x', { at, mine })
    expect(unreadCount([m(10), m(20), m(30), m(40, true)], 20)).toBe(1)
    expect(unreadCount([], 0)).toBe(0)
  })

  it('counts what arrives after the Room is peeked, and resets when read', async () => {
    peekRoom(OTHER, 'Rock FM')
    const s = live(OTHER)[0]!
    s.cb(message(OTHER, 'old history', { at: nowS() - 600 }))
    await vi.advanceTimersByTimeAsync(200)
    expect(chatUnread(OTHER)).toBe(0)
    await vi.advanceTimersByTimeAsync(2000)
    s.cb(message(OTHER, 'new one'))
    s.cb(message(OTHER, 'new two'))
    await vi.advanceTimersByTimeAsync(200)
    expect(chatUnread(OTHER)).toBe(2)
    await vi.advanceTimersByTimeAsync(1000)
    markChatRead(OTHER)
    expect(chatUnread(OTHER)).toBe(0)
    peekRoom(null)
  })
})
