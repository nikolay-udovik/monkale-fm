import { describe, expect, it } from 'vitest'
import { generateSecretKey, finalizeEvent, getPublicKey, type Event } from 'nostr-tools/pure'
import { getPow, minePow } from 'nostr-tools/nip13'
import {
  APP_TAG,
  KIND_PRESENCE,
  KIND_ROOM,
  committedTarget,
  effectivePow,
  parsePresence,
  parseRoom,
  presenceTemplate,
  roomTemplate,
  roomUrl,
  uuidFromRoomUrl,
} from './nostr-events'
import { ISO_COUNTRIES } from './country'

// minePow stamps created_at with the real clock, so use it.
const NOW = Math.floor(Date.now() / 1000)
const UUID = '96062a7b-0601-11e8-ae97-52543be04c81'
const sk = generateSecretKey()
const pubkey = getPublicKey(sk)

function build(tpl: ReturnType<typeof presenceTemplate>, bits: number): Event {
  const m = bits ? minePow({ ...tpl, pubkey, tags: [...tpl.tags] }, bits) : { ...tpl, tags: tpl.tags }
  return finalizeEvent({ kind: tpl.kind, content: tpl.content, tags: m.tags, created_at: m.created_at }, sk)
}

describe('Room URL', () => {
  it('maps uuid to the Radio Browser URL and back', () => {
    expect(roomUrl(UUID)).toBe(`https://www.radio-browser.info/history/${UUID}`)
    expect(uuidFromRoomUrl(roomUrl(UUID))).toBe(UUID)
    expect(uuidFromRoomUrl('https://evil.example/history/' + UUID)).toBeNull()
    expect(uuidFromRoomUrl('https://www.radio-browser.info/history/../x')).toBeNull()
  })
})

describe('Presence event', () => {
  it('builds kind 30315 with d=music, tags and a 15 minute expiry', () => {
    const t = presenceTemplate({ stationUuid: UUID, stationName: 'Jazz FM' }, 'bob', NOW)
    expect(t.kind).toBe(KIND_PRESENCE)
    expect(t.content).toBe('Jazz FM')
    expect(t.tags).toContainEqual(['d', 'music'])
    expect(t.tags).toContainEqual(['r', roomUrl(UUID)])
    expect(t.tags).toContainEqual(['t', APP_TAG])
    expect(t.tags).toContainEqual(['nick', 'bob'])
    expect(t.tags).toContainEqual(['expiration', String(NOW + 900)])
  })

  it('builds the left status: empty content, no r tag, 60 s expiry', () => {
    const t = presenceTemplate(null, undefined, NOW)
    expect(t.content).toBe('')
    expect(t.tags.find((x) => x[0] === 'r')).toBeUndefined()
    expect(t.tags).toContainEqual(['expiration', String(NOW + 60)])
  })

  it('round-trips through parsePresence', () => {
    const p = parsePresence(build(presenceTemplate({ stationUuid: UUID, stationName: 'Jazz FM' }, 'bob', NOW), 8), NOW)!
    expect(p).toMatchObject({ pubkey, stationUuid: UUID, stationName: 'Jazz FM', label: 'bob', left: false, expiresAt: NOW + 900 })
    expect(Math.abs(p.at - NOW)).toBeLessThanOrEqual(2) // minePow re-stamps created_at
  })

  it('parses a left status', () => {
    const p = parsePresence(build(presenceTemplate(null, undefined, NOW), 8), NOW)!
    expect(p.left).toBe(true)
    expect(p.stationUuid).toBe('')
  })

  it('rejects low PoW, other apps, far expiry and the far future', () => {
    const tpl = presenceTemplate({ stationUuid: UUID, stationName: 'x' }, undefined, NOW)
    expect(parsePresence(build(tpl, 0), NOW)).toBeNull()
    const other = { ...tpl, tags: tpl.tags.filter((t) => t[0] !== 't') }
    expect(parsePresence(build(other, 8), NOW)).toBeNull()
    const far = { ...tpl, tags: tpl.tags.map((t) => (t[0] === 'expiration' ? ['expiration', String(NOW + 7200)] : t)) }
    expect(parsePresence(build(far, 8), NOW)).toBeNull()
    // Seen from a clock 500 s behind the sender: the event is from the future.
    expect(parsePresence(build(tpl, 8), NOW - 500)).toBeNull()
  })
})

describe('Room message event', () => {
  it('builds kind 1111 with NIP-73 scope tags and a 30 day expiry', () => {
    const t = roomTemplate(UUID, 'hello', undefined, NOW)
    expect(t.kind).toBe(KIND_ROOM)
    expect(t.content).toBe('hello')
    expect(t.tags).toContainEqual(['I', roomUrl(UUID)])
    expect(t.tags).toContainEqual(['K', 'web'])
    expect(t.tags).toContainEqual(['i', roomUrl(UUID)])
    expect(t.tags).toContainEqual(['k', 'web'])
    expect(t.tags).toContainEqual(['expiration', String(NOW + 30 * 86400)])
  })

  it('round-trips and reports effective PoW', () => {
    const ev = build(roomTemplate(UUID, 'hello', 'bob', NOW), 12)
    const m = parseRoom(ev, UUID, NOW)!
    expect(m).toMatchObject({ pubkey, text: 'hello', nick: 'bob' })
    expect(Math.abs(m.at - NOW)).toBeLessThanOrEqual(2)
    expect(m.pow).toBeGreaterThanOrEqual(12)
  })

  it('rejects other Stations, replies and expired messages', () => {
    const ev = build(roomTemplate(UUID, 'hello', undefined, NOW), 0)
    expect(parseRoom(ev, 'other-uuid-1234', NOW)).toBeNull()
    expect(parseRoom(ev, UUID, NOW + 31 * 86400)).toBeNull()
    const reply = build({ ...roomTemplate(UUID, 'r', undefined, NOW), tags: [...roomTemplate(UUID, 'r', undefined, NOW).tags, ['e', 'f'.repeat(64)]] }, 0)
    expect(parseRoom(reply, UUID, NOW)).toBeNull()
  })
})

describe('proof of work', () => {
  it('commits to a target and proves at least that many bits', () => {
    const ev = build(roomTemplate(UUID, 'work', undefined, NOW), 14)
    expect(committedTarget(ev)).toBe(14)
    expect(getPow(ev.id)).toBeGreaterThanOrEqual(14)
    expect(effectivePow(ev)).toBe(Math.min(getPow(ev.id), 14))
  })

  it('counts no PoW without a committed target, and caps at the commitment', () => {
    const ev = build(roomTemplate(UUID, 'none', undefined, NOW), 0)
    expect(effectivePow(ev)).toBe(0)
    const fake = { id: '0000ffff' + 'f'.repeat(56), tags: [['nonce', '1', '8']] }
    expect(effectivePow(fake)).toBe(8)
    expect(getPow(fake.id)).toBe(16)
  })

  it('getPow counts leading zero bits', () => {
    expect(getPow('00'.padEnd(64, 'f'))).toBe(8)
    expect(getPow('1'.padEnd(64, 'f'))).toBe(3)
  })
})

describe('country tag (cc)', () => {
  const P = { stationUuid: UUID, stationName: 'Jazz FM' }
  it('Presence carries ["cc","DE"] only when a valid code is set', () => {
    expect(presenceTemplate(P, undefined, NOW, 'DE').tags).toContainEqual(['cc', 'DE'])
    for (const bad of [null, undefined, '', 'de', 'DEU', 'D', 'D1', ' DE']) {
      expect(presenceTemplate(P, undefined, NOW, bad).tags.some((t) => t[0] === 'cc')).toBe(false)
    }
  })
  it('the cc tag is never the pirate flag, "off" or a non-ISO code: it is a real ISO alpha-2 code or absent', () => {
    const cc = (tpl: { tags: string[][] }) => tpl.tags.filter((t) => t[0] === 'cc')
    for (const bad of ['🏴‍☠️', 'off', 'auto', 'XX', 'ZZ', 'de', 'DEU']) {
      expect(cc(presenceTemplate(P, undefined, NOW, bad)), bad).toEqual([])
      expect(cc(roomTemplate(UUID, 'hi', undefined, NOW, bad)), bad).toEqual([])
    }
    for (const tpl of [presenceTemplate(P, undefined, NOW, 'DE'), roomTemplate(UUID, 'hi', undefined, NOW, 'FR')]) {
      for (const t of cc(tpl)) expect(ISO_COUNTRIES).toContain(t[1])
    }
  })
  it('the left status never carries a cc tag', () => {
    expect(presenceTemplate(null, undefined, NOW, 'DE').tags.some((t) => t[0] === 'cc')).toBe(false)
  })
  it('Room messages carry the cc tag too', () => {
    expect(roomTemplate(UUID, 'hi', undefined, NOW, 'FR').tags).toContainEqual(['cc', 'FR'])
    expect(roomTemplate(UUID, 'hi', undefined, NOW).tags.some((t) => t[0] === 'cc')).toBe(false)
    expect(roomTemplate(UUID, 'hi', undefined, NOW, 'xx').tags.some((t) => t[0] === 'cc')).toBe(false)
  })
  it('round-trips through parsePresence and parseRoom', () => {
    const p = parsePresence(build(presenceTemplate(P, 'bob', NOW, 'DE'), 8), NOW)!
    expect(p.cc).toBe('DE')
    const m = parseRoom(build(roomTemplate(UUID, 'hello', 'bob', NOW, 'JP'), 12), UUID, NOW)!
    expect(m.cc).toBe('JP')
  })
  it('no tag means no cc', () => {
    expect(parsePresence(build(presenceTemplate(P, undefined, NOW), 8), NOW)!.cc).toBeUndefined()
    expect(parseRoom(build(roomTemplate(UUID, 'hello', undefined, NOW), 0), UUID, NOW)!.cc).toBeUndefined()
  })
  it('a received cc that is not two uppercase letters is ignored (the event still parses)', () => {
    for (const bad of ['de', 'DEU', 'D', '', '12', 'DÉ', 'DE ', '<b>']) {
      const pt = presenceTemplate(P, undefined, NOW)
      const p = parsePresence(build({ ...pt, tags: [...pt.tags, ['cc', bad]] }, 8), NOW)!
      expect(p).toBeTruthy()
      expect(p.cc).toBeUndefined()
      const rt = roomTemplate(UUID, 'x', undefined, NOW)
      const m = parseRoom(build({ ...rt, tags: [...rt.tags, ['cc', bad]] }, 0), UUID, NOW)!
      expect(m.cc).toBeUndefined()
    }
  })
})
