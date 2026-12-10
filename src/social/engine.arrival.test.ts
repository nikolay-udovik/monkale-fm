// onRoomArrival: only fresh messages from other, unmuted people in an open Room reach chat notifications.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const fake = {
    roomCb: null as null | ((m: unknown) => void),
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(),
    publishPresence: vi.fn(async () => {}),
    publishRoom: vi.fn(async () => {}),
    status: () => ({ connected: 4, total: 4 }),
    subscribePresence: vi.fn(() => () => {}),
    subscribeRoom: vi.fn((_u: string, _url: string, cb: (m: unknown) => void) => {
      fake.roomCb = cb
      return () => {}
    }),
  }
  return { fake }
})

vi.mock('./nostr', () => ({ createNostrTransport: () => h.fake }))
vi.mock('../audio', () => ({ playStation: vi.fn(async () => {}) }))
vi.mock('../api', () => ({ stationsByUuid: vi.fn(async () => []) }))

import { DEFAULT_SETTINGS, account, nowPlaying, settings } from '../core/store'
import type { Station } from '../core/types'
import { initAccount } from './account'
import { CONSENT_KEY, initSocial, mutePubkey, onRoomArrival, setSocialEnabled, type RoomArrival } from './engine'

const UUID = '96062a7b-0601-11e8-ae97-52543be04c81'
const station = { uuid: UUID, name: 'Jazz FM', url: 'https://x/stream', tags: [] } as Station
const nowS = () => Math.floor(Date.now() / 1000)
const OTHER = 'c'.repeat(64)
const MUTED = 'd'.repeat(64)
let seq = 0
const message = (pubkey: string, text: string, over = {}) => ({
  id: 'm' + ++seq,
  stationUuid: UUID,
  pubkey,
  label: 'GlitchRonin',
  text,
  at: nowS(),
  pow: 18,
  mine: false,
  ...over,
})

const got: RoomArrival[] = []
const texts = () => got.map((a) => a.message.text)

beforeAll(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  localStorage.setItem(CONSENT_KEY, JSON.stringify({ v: 1, at: 1 }))
  settings.value = { ...DEFAULT_SETTINGS, socialEnabled: true }
  initAccount()
  initSocial()
  onRoomArrival((a) => got.push(a))
  await vi.advanceTimersByTimeAsync(10)
  nowPlaying.value = { station, state: 'playing', access: 'cors', recording: false }
  await vi.advanceTimersByTimeAsync(1500)
})
afterAll(() => {
  vi.useRealTimers()
})

describe('onRoomArrival', () => {
  it('delivers a new message from someone else, with the Station', async () => {
    h.fake.roomCb!(message(OTHER, 'hello'))
    expect(texts()).toEqual(['hello'])
    expect(got[0]!.station).toEqual({ uuid: UUID, name: 'Jazz FM' })
  })
  it('skips your own messages', async () => {
    const me = account.value!.pubkey
    h.fake.roomCb!(message(me, 'mine', { mine: true, pow: 16 }))
    h.fake.roomCb!(message(me, 'mine too', { pow: 16 }))
    expect(texts()).toEqual(['hello'])
  })
  it('skips muted people, and people the flood rule muted', async () => {
    mutePubkey(MUTED)
    h.fake.roomCb!(message(MUTED, 'muted'))
    const spammer = 'e'.repeat(64)
    for (let i = 0; i < 12; i++) h.fake.roomCb!(message(spammer, `spam ${i}`))
    expect(texts().filter((t) => t === 'muted')).toEqual([])
    // the first few pass before the trip; none after it
    const before = texts().length
    h.fake.roomCb!(message(spammer, 'spam later'))
    expect(texts()).toHaveLength(before)
  })
  it('skips backlog older than the moment the Room was opened', async () => {
    const n = texts().length
    h.fake.roomCb!(message(OTHER, 'old news', { at: nowS() - 600 }))
    expect(texts()).toHaveLength(n)
  })
  it('skips duplicates and messages the receive filter drops', async () => {
    const n = texts().length
    const m = message(OTHER, 'once')
    h.fake.roomCb!(m)
    h.fake.roomCb!(m)
    h.fake.roomCb!(message(OTHER, 'no work', { pow: 3 }))
    expect(texts()).toHaveLength(n + 1)
  })
  it('delivers nothing once Social mode is off', async () => {
    const n = texts().length
    await setSocialEnabled(false)
    await vi.advanceTimersByTimeAsync(50)
    h.fake.roomCb!(message(OTHER, 'after off'))
    expect(texts()).toHaveLength(n)
  })
})
