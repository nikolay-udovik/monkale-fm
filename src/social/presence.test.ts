import { describe, expect, it } from 'vitest'
import type { PresenceEvent } from './transport'
import { applyPresence, groupByStation, isLive, livePresence, pruneExpired } from './presence'

const NOW = 1_800_000_000
const pk = (c: string) => c.repeat(64)

function ev(over: Partial<PresenceEvent> = {}): PresenceEvent {
  return {
    id: 'id1',
    pubkey: pk('a'),
    label: 'NeonOtter',
    stationUuid: 'st-1',
    stationName: 'Jazz FM',
    stationUrl: 'https://www.radio-browser.info/history/st-1',
    at: NOW,
    expiresAt: NOW + 900,
    left: false,
    ...over,
  }
}

describe('presence aggregation', () => {
  it('keeps one entry per pubkey, newest wins', () => {
    const m = new Map<string, PresenceEvent>()
    expect(applyPresence(m, ev({ id: 'x', at: NOW }))).toBe(true)
    expect(applyPresence(m, ev({ id: 'y', at: NOW - 10, stationUuid: 'old' }))).toBe(false)
    expect(applyPresence(m, ev({ id: 'z', at: NOW + 5, stationUuid: 'new' }))).toBe(true)
    expect(m.size).toBe(1)
    expect(m.get(pk('a'))?.stationUuid).toBe('new')
  })

  it('breaks ties with the lowest id', () => {
    const m = new Map<string, PresenceEvent>()
    applyPresence(m, ev({ id: 'b', stationUuid: 'one' }))
    expect(applyPresence(m, ev({ id: 'c', stationUuid: 'two' }))).toBe(false)
    expect(applyPresence(m, ev({ id: 'a', stationUuid: 'three' }))).toBe(true)
    expect(m.get(pk('a'))?.stationUuid).toBe('three')
  })

  it('treats expired, stale, future and left entries as not live', () => {
    expect(isLive(ev(), NOW + 10)).toBe(true)
    expect(isLive(ev(), NOW + 900)).toBe(false)
    expect(isLive(ev({ expiresAt: NOW + 5 }), NOW + 5)).toBe(false)
    expect(isLive(ev({ at: NOW + 120 }), NOW)).toBe(false)
    expect(isLive(ev({ left: true, expiresAt: NOW + 60 }), NOW + 1)).toBe(false)
  })

  it('a newer "left" replaces an older live entry and is not revived by an older copy', () => {
    const m = new Map<string, PresenceEvent>()
    applyPresence(m, ev({ id: 'a1', at: NOW }))
    applyPresence(m, ev({ id: 'a2', at: NOW + 30, left: true, stationUuid: '', expiresAt: NOW + 90 }))
    expect(livePresence(m, NOW + 40)).toHaveLength(0)
    expect(applyPresence(m, ev({ id: 'a1', at: NOW }))).toBe(false)
  })

  it('prunes expired entries, keeping fresh "left" tombstones', () => {
    const m = new Map<string, PresenceEvent>()
    applyPresence(m, ev({ pubkey: pk('a'), expiresAt: NOW + 100 }))
    applyPresence(m, ev({ pubkey: pk('b'), at: NOW + 500, expiresAt: NOW + 1400 }))
    applyPresence(m, ev({ pubkey: pk('c'), at: NOW + 500, left: true, expiresAt: NOW + 560 }))
    expect(pruneExpired(m, NOW + 600)).toBe(1)
    expect([...m.keys()].sort()).toEqual([pk('b'), pk('c')])
  })

  it('groups by Station ranked by Listener count', () => {
    const l = (p: string, st: string, name: string, at: number) => ev({ pubkey: pk(p), stationUuid: st, stationName: name, at, label: `L${p}` })
    const groups = groupByStation([l('a', 's1', 'One', NOW), l('b', 's2', 'Two', NOW + 5), l('c', 's2', 'Two', NOW + 9), l('d', 's3', 'Three', NOW + 20)])
    expect(groups.map((g) => [g.stationUuid, g.listeners.length])).toEqual([
      ['s2', 2],
      ['s3', 1],
      ['s1', 1],
    ])
    expect(groups[0].listeners.map((x) => x.label)).toEqual(['Lc', 'Lb'])
  })
})
