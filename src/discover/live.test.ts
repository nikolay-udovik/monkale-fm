import { beforeEach, describe, expect, it } from 'vitest'
import { account, favorites, history, listeners, mutes, nowPlaying, IDLE_NOW_PLAYING, results, settings } from '../core/store'
import type { ListenerPresence, Station } from '../core/types'
import { ALONE_NOTE, type LiveSelf, liveBadge, liveGroups as buildGroups, liveSelfNote, liveStation, knownStations, missingUuids, updatedText } from './live'
import { discoverList, discoverView, liveGroups, liveNowList, liveNowOn, nearStations, setDiscoverView, toggleDiscoverView } from './map/state'

const st = (uuid: string, extra: Partial<Station> = {}): Station => ({ uuid, name: `Station ${uuid}`, url: `https://${uuid}.example/s`, tags: [], ...extra })
const pres = (pubkey: string, stationUuid: string, at = 1, extra: Partial<ListenerPresence> = {}): ListenerPresence => ({
  pubkey,
  label: pubkey,
  stationUuid,
  stationName: `Live ${stationUuid}`,
  stationUrl: `https://${stationUuid}.example/s`,
  at,
  expiresAt: 9e9,
  ...extra,
})

describe('liveGroups (pure)', () => {
  it('sorts by listener count, then recency, then name', () => {
    const g = buildGroups(
      [pres('a', 'jazz', 10), pres('b', 'rock', 5), pres('c', 'rock', 6), pres('d', 'ambient', 50), pres('e', 'blues', 50)],
      new Set(),
    )
    expect(g.map((x) => [x.stationUuid, x.listeners.length])).toEqual([
      ['rock', 2],
      ['ambient', 1],
      ['blues', 1],
      ['jazz', 1],
    ])
  })
  it('applies mutes: a muted Listener does not count, and a Station left with nobody is gone', () => {
    const list = [pres('a', 'jazz'), pres('b', 'jazz'), pres('m', 'rock')]
    const g = buildGroups(list, new Set(['m', 'b']))
    expect(g.map((x) => [x.stationUuid, x.listeners.map((l) => l.pubkey)])).toEqual([['jazz', ['a']]])
  })
  it('leaves our own Presence out (Live is about other Listeners)', () => {
    const g = buildGroups([pres('me', 'jazz'), pres('a', 'rock')], new Set(), 'me')
    expect(g.map((x) => x.stationUuid)).toEqual(['rock'])
  })
  it('one entry per Listener per Station', () => {
    const g = buildGroups([pres('a', 'jazz', 1), pres('a', 'jazz', 2)], new Set())
    expect(g[0]!.listeners.length).toBe(1)
  })
  it('keeps each Listener country for the flag', () => {
    const g = buildGroups([pres('a', 'jazz', 1, { cc: 'DE' })], new Set())
    expect(g[0]!.listeners[0]!.cc).toBe('DE')
  })
  it('uses the full Station where known, else a playable stub', () => {
    const g = buildGroups([pres('a', 'jazz'), pres('b', 'rock')], new Set())
    const known = knownStations([{ station: st('jazz', { name: 'Jazz FM' }), addedAt: 1 }], [], [], null)
    expect(liveStation(g.find((x) => x.stationUuid === 'jazz')!, known).name).toBe('Jazz FM')
    expect(liveStation(g.find((x) => x.stationUuid === 'rock')!, known)).toMatchObject({ uuid: 'rock', name: 'Live rock', url: 'https://rock.example/s', tags: [] })
  })
  it('the badge counts Stations, or says off', () => {
    expect(liveBadge(true, 3)).toBe('◉ Live 3')
    expect(liveBadge(false, 3)).toBe('◉ Live · off')
  })
  it('lists the Stations with no details, once each, capped', () => {
    const g = buildGroups([pres('a', 'x'), pres('b', 'y'), pres('c', 'z')], new Set())
    const known = new Map([['x', st('x')]])
    expect(missingUuids(g, known, new Set(['y']))).toEqual(['z'])
    expect(missingUuids(g, known, new Set(), 1)).toEqual(['y'])
  })
})

describe('Discover Live state', () => {
  beforeEach(() => {
    results.value = [st('a'), st('b', { geo: { lat: 1, lon: 2 } }), st('c')]
    nearStations.value = []
    favorites.value = []
    history.value = []
    mutes.value = []
    account.value = null
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    discoverView.value = 'search'
    settings.value = { ...settings.value, socialEnabled: true }
    listeners.value = [pres('p1', 'b'), pres('p2', 'b'), pres('p3', 'zzz')]
  })

  it('Search: the list is the results', () => {
    expect(liveNowOn.value).toBe(false)
    expect(discoverList.value.map((s) => s.uuid)).toEqual(['a', 'b', 'c'])
  })

  it('Live: the list is only the Stations other Listeners play, most Listeners first', () => {
    setDiscoverView('live')
    expect(liveNowOn.value).toBe(true)
    expect(discoverList.value.map((s) => s.uuid)).toEqual(['b', 'zzz'])
  })

  it('L toggles and the view is remembered', () => {
    toggleDiscoverView()
    expect(discoverView.value).toBe('live')
    toggleDiscoverView()
    expect(discoverView.value).toBe('search')
  })

  it('a known Station keeps its coordinates, an unknown one is a list-only stub', () => {
    const l = liveNowList.value
    expect(l.find((s) => s.uuid === 'b')?.geo).toEqual({ lat: 1, lon: 2 })
    const stub = l.find((s) => s.uuid === 'zzz')!
    expect(stub.geo).toBeUndefined()
    expect(stub.url).toBe('https://zzz.example/s')
  })

  it('mutes apply at once, before the engine rebuilds `listeners`', () => {
    mutes.value = ['p1', 'p2']
    expect(liveGroups.value.map((g) => g.stationUuid)).toEqual(['zzz'])
  })

  it('with Social mode off there is nothing live', () => {
    setDiscoverView('live')
    settings.value = { ...settings.value, socialEnabled: false }
    expect(liveGroups.value).toEqual([])
    expect(liveNowList.value).toEqual([])
  })

  it('with Social mode off, setDiscoverView(live) stays on Search; toggling does too', () => {
    settings.value = { ...settings.value, socialEnabled: false }
    setDiscoverView('live')
    expect(discoverView.value).toBe('search')
    toggleDiscoverView()
    expect(discoverView.value).toBe('search')
  })

  it('turning Social mode off while Live is showing switches back to Search', () => {
    setDiscoverView('live')
    expect(discoverView.value).toBe('live')
    settings.value = { ...settings.value, socialEnabled: false }
    expect(discoverView.value).toBe('search')
  })
})

describe('liveGroups with ourselves (pure)', () => {
  const NOW = 1_000_000
  const me = (uuid: string | null, extra: Partial<LiveSelf> = {}): LiveSelf => ({
    pubkey: 'me',
    label: 'GlitchRonin',
    cc: 'DE',
    station: uuid ? { uuid, name: `Mine ${uuid}`, url: `https://${uuid}.example/s` } : null,
    ...extra,
  })

  it('pins our Station first, merges us with the others on it, and marks the group `mine`', () => {
    const list = [pres('a', 'rock', 5), pres('b', 'rock', 6), pres('c', 'rock', 7), pres('d', 'jazz', 5)]
    const g = buildGroups(list, new Set(), 'me', me('jazz'), NOW)
    expect(g.map((x) => x.stationUuid)).toEqual(['jazz', 'rock']) // rock has more Listeners, jazz is ours and pinned
    expect(g[0]!.mine).toBe(true)
    expect(g[1]!.mine).toBeUndefined()
    expect(g[0]!.listeners.map((l) => l.pubkey)).toEqual(['me', 'd']) // we come first in our own group
    expect(g[0]!.listeners[0]).toMatchObject({ label: 'GlitchRonin', cc: 'DE', at: NOW })
  })

  it('builds our entry from local state: it shows before any relay echoes it', () => {
    const g = buildGroups([], new Set(), 'me', me('jazz'), NOW)
    expect(g).toHaveLength(1)
    expect(g[0]).toMatchObject({ stationUuid: 'jazz', stationName: 'Mine jazz', mine: true })
    expect(g[0]!.listeners.map((l) => l.pubkey)).toEqual(['me'])
  })

  it('alone: the group holds only us', () => {
    const g = buildGroups([pres('me', 'jazz', 3)], new Set(), 'me', me('jazz'), NOW)
    expect(g[0]!.listeners).toHaveLength(1) // the relay copy of our Presence is replaced by the local entry, not doubled
    expect(g[0]!.listeners[0]!.at).toBe(NOW)
    expect(ALONE_NOTE).toBe('only you here right now · share this Station')
  })

  it('a stale relay copy on another Station does not put us in a second group', () => {
    const g = buildGroups([pres('me', 'old', 3), pres('a', 'rock')], new Set(), 'me', me('jazz'), NOW)
    expect(g.map((x) => x.stationUuid)).toEqual(['jazz', 'rock'])
  })

  it('not playing: no group of ours, our relay copies are left out', () => {
    const g = buildGroups([pres('me', 'jazz'), pres('a', 'rock')], new Set(), 'me', me(null), NOW)
    expect(g.map((x) => x.stationUuid)).toEqual(['rock'])
    expect(g.some((x) => x.mine)).toBe(false)
  })

  it('mutes still apply to the others, never to us', () => {
    const g = buildGroups([pres('a', 'jazz'), pres('b', 'jazz'), pres('m', 'rock')], new Set(['a', 'm', 'me']), 'me', me('jazz'), NOW)
    expect(g.map((x) => [x.stationUuid, x.listeners.map((l) => l.pubkey)])).toEqual([['jazz', ['me', 'b']]])
  })

  it('the note for a Listener with no group of theirs', () => {
    expect(liveSelfNote(me(null), false)).toBeNull() // not playing: no line
    expect(liveSelfNote(me(null), true)).toContain('private Station')
    expect(liveSelfNote(me('jazz'), false)).toBeNull()
    expect(liveSelfNote(null, false)).toBeNull()
  })
})

describe('updatedText', () => {
  it('reads `updated 12 s ago · relays 4/6`', () => {
    expect(updatedText(1000, 13_000, 4, 6)).toBe('updated 12 s ago · relays 4/6')
    expect(updatedText(1000, 1000, 0, 2)).toBe('updated 0 s ago · relays 0/2')
    expect(updatedText(0, 5000, 4, 6)).toBe('updated not yet · relays 4/6')
  })
  it('switches to minutes and hours', () => {
    expect(updatedText(0 + 1, 1 + 125_000, 1, 1)).toBe('updated 2 min ago · relays 1/1')
    expect(updatedText(1, 1 + 7_300_000, 1, 1)).toBe('updated 2 h ago · relays 1/1')
  })
})

describe('byActivity', () => {
  const p = (pubkey: string, at: number) => ({ pubkey, label: pubkey, stationUuid: 's', stationName: 'S', stationUrl: '', at, expiresAt: at + 900 })
  it('you first, then who wrote most in the Room, then the most recently announced', async () => {
    const { byActivity } = await import('./live')
    const list = [p('quiet-old', 1), p('talker', 2), p('me', 3), p('quiet-new', 9), p('chatty', 4)]
    const msgs = [{ pubkey: 'chatty' }, { pubkey: 'chatty' }, { pubkey: 'talker' }, { pubkey: 'quiet-old', system: 'join' }]
    expect(byActivity(list, msgs, 'me').map((l) => l.pubkey)).toEqual(['me', 'chatty', 'talker', 'quiet-new', 'quiet-old'])
  })
})
