import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const fake = {
    presenceCb: null as null | ((p: unknown) => void),
    roomCb: null as null | ((m: unknown) => void),
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(),
    publishPresence: vi.fn(async () => {}),
    publishRoom: vi.fn(async () => {}),
    status: () => ({ connected: 4, total: 4 }),
    subscribePresence: vi.fn((cb: (p: unknown) => void) => {
      fake.presenceCb = cb
      return () => {}
    }),
    subscribeRoom: vi.fn((_u: string, _url: string, cb: (m: unknown) => void) => {
      fake.roomCb = cb
      return () => {}
    }),
  }
  return { fake, create: vi.fn(() => fake) }
})

vi.mock('./nostr', () => ({ createNostrTransport: h.create }))
vi.mock('../audio', () => ({ playStation: vi.fn(async () => {}) }))
vi.mock('../api', () => ({ stationsByUuid: vi.fn(async () => []) }))

import { DEFAULT_SETTINGS, account, listeners, mutes, nowPlaying, roomMessages, settings, socialState } from '../core/store'
import type { Station } from '../core/types'
import { logEntries } from '../core/log'
import { initAccount, setNick } from './account'
import { CONSENT_KEY, initSocial, mutePubkey, roomStats, sendRoomMessage, setSocialEnabled } from './engine'
import { consentRequest } from './modals'
import { roomUrl } from './nostr-events'

const UUID = '96062a7b-0601-11e8-ae97-52543be04c81'
const station = { uuid: UUID, name: 'Jazz FM', url: 'https://x/stream', tags: [] } as Station
const nowS = () => Math.floor(Date.now() / 1000)
const OTHER = 'c'.repeat(64)
const OTHER2 = 'd'.repeat(64)

const presence = (pubkey: string, over = {}) => ({
  id: 'p' + pubkey.slice(0, 4),
  pubkey,
  label: 'GlitchRonin',
  stationUuid: UUID,
  stationName: 'Jazz FM',
  stationUrl: roomUrl(UUID),
  at: nowS(),
  expiresAt: nowS() + 900,
  left: false,
  ...over,
})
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

// One fake clock for the whole lifecycle: the session's timers must survive from test to test.
beforeAll(() => {
  vi.useFakeTimers()
})
afterAll(() => {
  vi.useRealTimers()
})

describe('Social mode lifecycle', () => {
  it('costs nothing while off', async () => {
    localStorage.clear()
    settings.value = { ...DEFAULT_SETTINGS }
    initAccount()
    initSocial()
    await vi.advanceTimersByTimeAsync(1000)
    expect(h.create).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    expect(socialState.value.conn).toBe('off')
  })

  it('asks for consent the first time and stays off when declined', async () => {
    const p = setSocialEnabled(true)
    expect(consentRequest.value).not.toBeNull()
    consentRequest.value!.resolve(false)
    await p
    expect(settings.value.socialEnabled).toBe(false)
    expect(localStorage.getItem(CONSENT_KEY)).toBeNull()
    expect(h.create).not.toHaveBeenCalled()
  })

  it('on accept: stores consent, connects', async () => {
    const p = setSocialEnabled(true)
    consentRequest.value!.resolve(true)
    await p
    await vi.advanceTimersByTimeAsync(10)
    expect(settings.value.socialEnabled).toBe(true)
    expect(JSON.parse(localStorage.getItem(CONSENT_KEY)!)).toMatchObject({ v: 1 })
    expect(h.fake.connect).toHaveBeenCalledTimes(1)
    expect(socialState.value.conn).toBe('online')
    expect(vi.getTimerCount()).toBeGreaterThan(0)
  })

  it('announces Presence when a Station plays, then again on the 5 minute heartbeat', async () => {
    nowPlaying.value = { station, state: 'playing', access: 'cors', recording: false }
    await vi.advanceTimersByTimeAsync(1500)
    expect(h.fake.publishPresence).toHaveBeenCalledTimes(1)
    expect(h.fake.publishPresence.mock.calls[0]).toMatchObject([{ stationUuid: UUID, stationName: 'Jazz FM' }, { pubkey: account.value!.pubkey }])
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1500)
    expect(h.fake.publishPresence.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(h.fake.subscribeRoom).toHaveBeenCalledWith(UUID, roomUrl(UUID), expect.any(Function))
  })

  it('someone who starts playing your Station after you came: one "joined" line; already there, again, or you: none', async () => {
    const OTHER3 = '7'.repeat(64)
    const joins = () => roomMessages.value.filter((m) => m.system === 'join').map((m) => m.pubkey)
    const before = joins().length
    h.fake.presenceCb!(presence(OTHER3, { id: 'j1', label: 'NeonFox', at: nowS() + 1 }))
    await vi.advanceTimersByTimeAsync(200)
    expect(joins().filter((k) => k === OTHER3)).toHaveLength(1)
    expect(roomMessages.value.find((m) => m.system === 'join' && m.pubkey === OTHER3)!.label).toBe('NeonFox')
    // Its next heartbeat is not a new join.
    h.fake.presenceCb!(presence(OTHER3, { id: 'j2', label: 'NeonFox', at: nowS() + 2 }))
    // Your own Presence, and an old one from before the Room opened, are not joins either.
    h.fake.presenceCb!(presence(account.value!.pubkey, { id: 'j3', at: nowS() + 3 }))
    h.fake.presenceCb!(presence('9'.repeat(64), { id: 'j4', at: nowS() - 600 }))
    await vi.advanceTimersByTimeAsync(200)
    expect(joins().length).toBe(before + 1)
    // Leave, so the next tests see only their own Listeners.
    for (const [k, id] of [[OTHER3, 'l1'], [account.value!.pubkey, 'l2'], ['9'.repeat(64), 'l3']] as const) h.fake.presenceCb!(presence(k, { id, at: nowS() + 4, left: true }))
    await vi.advanceTimersByTimeAsync(200)
  })

  it('keeps one entry per Listener and drops expired ones', async () => {
    h.fake.presenceCb!(presence(OTHER, { id: 'a', at: nowS() - 10, stationName: 'Old' }))
    h.fake.presenceCb!(presence(OTHER, { id: 'b', at: nowS() }))
    h.fake.presenceCb!(presence(OTHER2, { expiresAt: nowS() + 3, at: nowS() - 5 }))
    await vi.advanceTimersByTimeAsync(200)
    expect(listeners.value.map((l) => l.pubkey).sort()).toEqual([OTHER, OTHER2])
    expect(listeners.value.find((l) => l.pubkey === OTHER)!.stationName).toBe('Jazz FM')
    // OTHER2's entry expired; the periodic tick prunes it.
    await vi.advanceTimersByTimeAsync(16_000)
    expect(listeners.value.map((l) => l.pubkey)).toEqual([OTHER])
  })

  it('shows every Listener in the Room, with no guest or wallet distinction, and keeps own messages', async () => {
    const me = account.value!.pubkey
    h.fake.roomCb!(message(OTHER, 'hello from another Listener'))
    h.fake.roomCb!(message(me, 'my own message', { mine: true, pow: 16 }))
    await vi.advanceTimersByTimeAsync(200)
    const sent = roomMessages.value.filter((m) => !m.system) // the "→ Name joined" lines are ours, not messages
    expect(sent.map((m) => m.text)).toEqual(expect.arrayContaining(['hello from another Listener', 'my own message']))
    expect(sent).toHaveLength(2)
    expect(roomMessages.value.every((m) => !('kind' in m) && !('address' in m))).toBe(true)
    expect(listeners.value.every((l) => !('kind' in l))).toBe(true)
    expect(roomStats.value).toEqual({ muted: 0, dropped: 0 })
  })

  it('drops messages with too little PoW, and duplicates', async () => {
    h.fake.roomCb!(message(OTHER2, 'low work', { pow: 11 }))
    h.fake.roomCb!(message(OTHER2, 'twice'))
    h.fake.roomCb!(message(OTHER2, 'twice'))
    await vi.advanceTimersByTimeAsync(200)
    const texts = roomMessages.value.map((m) => m.text)
    expect(texts).not.toContain('low work')
    expect(texts.filter((t) => t === 'twice')).toHaveLength(1)
    expect(roomStats.value.dropped).toBe(2)
  })

  it('auto-mutes a pubkey that floods', async () => {
    const spammer = 'e'.repeat(64)
    for (let i = 0; i < 9; i++) h.fake.roomCb!(message(spammer, `msg ${i}`))
    await vi.advanceTimersByTimeAsync(200)
    // Retroactive: messages 1-6 are hidden too, and every one of the 9 counts.
    expect(roomMessages.value.filter((m) => m.pubkey === spammer)).toHaveLength(0)
    expect(roomStats.value.muted).toBe(9)
    expect(logEntries.value.some((l) => l.text.includes('for 30 min (flood)') && l.level === 'warn')).toBe(true)
  })

  it('keeps messages that share a second in arrival order', async () => {
    const pk = 'f'.repeat(64)
    const at = nowS()
    const texts = ['one', 'two', 'three', 'four', 'five']
    // Ids deliberately out of order against arrival.
    ;[4, 2, 5, 1, 3].forEach((n, i) => h.fake.roomCb!(message(pk, texts[i], { id: `zz${n}`, at })))
    await vi.advanceTimersByTimeAsync(200)
    expect(roomMessages.value.filter((m) => m.pubkey === pk).map((m) => m.text)).toEqual(texts)
  })

  it('manual mutes hide at once, persist in `mutes`, and unmuting brings messages back', async () => {
    mutePubkey(OTHER2)
    expect(mutes.value).toContain(OTHER2)
    await vi.advanceTimersByTimeAsync(200)
    expect(roomMessages.value.some((m) => m.pubkey === OTHER2)).toBe(false)
    const { unmutePubkey } = await import('./engine')
    unmutePubkey(OTHER2)
    await vi.advanceTimersByTimeAsync(200)
    expect(roomMessages.value.some((m) => m.pubkey === OTHER2)).toBe(true)
  })

  it('publishes the chosen country on Presence and Room messages', async () => {
    settings.value = { ...settings.value, listenerCountry: 'FR' }
    await vi.advanceTimersByTimeAsync(3000)
    const sent = h.fake.publishPresence.mock.calls as unknown as [{ cc?: string | null } | null][]
    expect(sent.some((c) => c[0]?.cc === 'FR')).toBe(true)
    expect(await sendRoomMessage('bonjour')).toBe(true)
    expect(h.fake.publishRoom).toHaveBeenLastCalledWith(UUID, '', 'bonjour', 'FR')
    await vi.advanceTimersByTimeAsync(2100)
    settings.value = { ...settings.value, listenerCountry: 'auto' }
  })

  it('a new name is announced at once, and the session signs with it from then on', async () => {
    h.fake.publishPresence.mockClear()
    setNick('NewName')
    await vi.advanceTimersByTimeAsync(10)
    expect(h.fake.publishPresence).toHaveBeenCalledTimes(1)
    expect(h.fake.publishPresence.mock.calls[0]).toMatchObject([{ stationUuid: UUID }, { pubkey: account.value!.pubkey, nick: 'NewName' }])
    setNick('')
    await vi.advanceTimersByTimeAsync(10)
  })

  it('sends with a 2 s limit and refuses empty or long text', async () => {
    settings.value = { ...settings.value, listenerCountry: 'off' }
    expect(await sendRoomMessage('hello room')).toBe(true)
    expect(h.fake.publishRoom).toHaveBeenCalledWith(UUID, '', 'hello room', null)
    expect(await sendRoomMessage('again too fast')).toBe(false)
    await vi.advanceTimersByTimeAsync(2100)
    expect(await sendRoomMessage('   ')).toBe(false)
    expect(await sendRoomMessage('x'.repeat(281))).toBe(false)
    expect(h.fake.publishRoom).toHaveBeenCalledTimes(1)
  })

  it('leaves and disconnects when turned off, and clears the views', async () => {
    h.fake.publishPresence.mockClear()
    await setSocialEnabled(false)
    await vi.advanceTimersByTimeAsync(50)
    expect(h.fake.publishPresence).toHaveBeenCalledWith(null, expect.objectContaining({ pubkey: account.value!.pubkey }))
    expect(h.fake.disconnect).toHaveBeenCalled()
    expect(listeners.value).toEqual([])
    expect(roomMessages.value).toEqual([])
    expect(socialState.value.conn).toBe('off')
    await vi.advanceTimersByTimeAsync(7000) // lets the status line's own fade timer finish
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not ask for consent again', async () => {
    await setSocialEnabled(true)
    expect(consentRequest.value).toBeNull()
    expect(settings.value.socialEnabled).toBe(true)
    await setSocialEnabled(false)
    await vi.advanceTimersByTimeAsync(50)
  })
})
