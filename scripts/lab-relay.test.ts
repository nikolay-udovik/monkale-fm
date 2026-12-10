import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, type Event } from 'nostr-tools/pure'
import { EventStore, expiresAt, isEphemeral, isExpired, matchFilter, matchFilters, query, replaceKey, supersedes } from './lab-relay'

const sk = generateSecretKey()
const mk = (kind: number, tags: string[][] = [], created_at = 1000, content = ''): Event => finalizeEvent({ kind, tags, content, created_at }, sk)

describe('matchFilter', () => {
  const ev = mk(30315, [['t', 'monkale-radio'], ['d', 'x']], 1000)
  it('matches an empty filter', () => expect(matchFilter({}, ev)).toBe(true))
  it('ids exact and prefix', () => {
    expect(matchFilter({ ids: [ev.id] }, ev)).toBe(true)
    expect(matchFilter({ ids: [ev.id.slice(0, 6)] }, ev)).toBe(true)
    expect(matchFilter({ ids: ['ffffffff'] }, ev)).toBe(false)
  })
  it('authors', () => {
    expect(matchFilter({ authors: [ev.pubkey] }, ev)).toBe(true)
    expect(matchFilter({ authors: ['00'.repeat(32)] }, ev)).toBe(false)
  })
  it('kinds', () => {
    expect(matchFilter({ kinds: [1, 30315] }, ev)).toBe(true)
    expect(matchFilter({ kinds: [1] }, ev)).toBe(false)
  })
  it('since and until are inclusive', () => {
    expect(matchFilter({ since: 1000, until: 1000 }, ev)).toBe(true)
    expect(matchFilter({ since: 1001 }, ev)).toBe(false)
    expect(matchFilter({ until: 999 }, ev)).toBe(false)
  })
  it('tag filters need one matching value per tag name', () => {
    expect(matchFilter({ '#t': ['monkale-radio'] }, ev)).toBe(true)
    expect(matchFilter({ '#t': ['other', 'monkale-radio'] }, ev)).toBe(true)
    expect(matchFilter({ '#t': ['other'] }, ev)).toBe(false)
    expect(matchFilter({ '#t': ['monkale-radio'], '#d': ['y'] }, ev)).toBe(false)
    expect(matchFilter({ '#e': ['monkale-radio'] }, ev)).toBe(false)
  })
  it('matchFilters is an OR', () => {
    expect(matchFilters([{ kinds: [1] }, { kinds: [30315] }], ev)).toBe(true)
    expect(matchFilters([], ev)).toBe(false)
  })
})

describe('kinds and expiry', () => {
  it('replaceKey', () => {
    expect(replaceKey(mk(1))).toBeNull()
    expect(replaceKey(mk(10002))).toMatch(/^10002:/)
    expect(replaceKey(mk(30315, [['d', 'a']]))).toMatch(/:a$/)
    expect(replaceKey(mk(30315))).toMatch(/:$/)
  })
  it('ephemeral range', () => {
    expect(isEphemeral(20000)).toBe(true)
    expect(isEphemeral(29999)).toBe(true)
    expect(isEphemeral(30000)).toBe(false)
  })
  it('NIP-40 expiry', () => {
    const e = mk(1, [['expiration', '2000']])
    expect(expiresAt(e)).toBe(2000)
    expect(isExpired(e, 1999)).toBe(false)
    expect(isExpired(e, 2000)).toBe(true)
    expect(expiresAt(mk(1, [['expiration', 'x']]))).toBeNull()
  })
  it('supersedes: newer wins, tie lowest id', () => {
    const a = mk(10002, [], 1000, 'a')
    const b = mk(10002, [], 1001, 'b')
    expect(supersedes(b, a)).toBe(true)
    expect(supersedes(a, b)).toBe(false)
    const c = mk(10002, [], 1000, 'c')
    expect(supersedes(a, c)).toBe(a.id < c.id)
  })
})

describe('query', () => {
  const evs = [mk(1, [], 10, 'a'), mk(1, [], 30, 'b'), mk(1, [], 20, 'c'), mk(2, [], 40, 'd')]
  it('newest first with limit', () => {
    expect(query(evs, [{ kinds: [1], limit: 2 }], 0).map((e) => e.content)).toEqual(['b', 'c'])
  })
  it('merges filters without duplicates', () => {
    expect(query(evs, [{ kinds: [1] }, { kinds: [1, 2] }], 0)).toHaveLength(4)
  })
  it('hides expired events', () => {
    const x = mk(1, [['expiration', '50']], 10)
    expect(query([x], [{}], 49)).toHaveLength(1)
    expect(query([x], [{}], 50)).toHaveLength(0)
  })
})

describe('EventStore', () => {
  it('stores regular events once', () => {
    const s = new EventStore()
    const e = mk(1)
    expect(s.add(e, 0)).toMatchObject({ ok: true, store: true })
    expect(s.add(e, 0)).toMatchObject({ ok: true, store: false })
    expect(s.size).toBe(1)
  })
  it('replaces replaceable events, keeps the newest', () => {
    const s = new EventStore()
    const old = mk(10002, [], 1000, 'old')
    const nw = mk(10002, [], 2000, 'new')
    s.add(old, 0)
    s.add(nw, 0)
    expect(s.all().map((e) => e.content)).toEqual(['new'])
    expect(s.add(old, 0)).toMatchObject({ ok: true, store: false })
    expect(s.all().map((e) => e.content)).toEqual(['new'])
  })
  it('parameterised slots are per d tag', () => {
    const s = new EventStore()
    s.add(mk(30315, [['d', 'a']], 1000, '1'), 0)
    s.add(mk(30315, [['d', 'b']], 1000, '2'), 0)
    s.add(mk(30315, [['d', 'a']], 1001, '3'), 0)
    expect(s.all().map((e) => e.content).sort()).toEqual(['2', '3'])
  })
  it('does not store ephemeral events', () => {
    const s = new EventStore()
    expect(s.add(mk(20001), 0)).toMatchObject({ ok: true, store: false })
    expect(s.size).toBe(0)
  })
  it('rejects expired events and sweeps them later', () => {
    const s = new EventStore()
    expect(s.add(mk(1, [['expiration', '100']]), 100)).toMatchObject({ ok: false })
    s.add(mk(1, [['expiration', '100']]), 50)
    expect(s.size).toBe(1)
    expect(s.sweep(100)).toBe(1)
    expect(s.size).toBe(0)
  })
})
