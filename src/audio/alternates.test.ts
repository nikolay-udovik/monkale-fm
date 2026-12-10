import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Station } from '../core/types'

vi.mock('../api', () => ({ searchStations: () => Promise.resolve([]) }))

import {
  MAX_ALTERNATES,
  alternateFor,
  clearAlternates,
  findAlternates,
  forgetAlternate,
  lookupTerms,
  nameKey,
  pickAlternates,
  rememberAlternate,
  sameStationName,
} from './alternates'

const mk = (over: Partial<Station> & { uuid: string; name: string; url: string }): Station => ({
  tags: [],
  countrycode: 'IL',
  codec: 'AAC+',
  bitrate: 64,
  lastcheckok: true,
  votes: 0,
  clickcount: 0,
  ...over,
})

const ORIG = mk({ uuid: '5357dc24', name: 'ECO99FM', url: 'https://eco-live.mediacast.co.il/99fm_aac' })
const GOOD = mk({ uuid: 'good', name: 'Eco 99fm', url: 'https://eco01.livecdn.biz/ecolive/99fm_aac/icecast.audio?hash=1.m4a', votes: 5 })
const HEB = mk({ uuid: 'heb', name: 'אקו eco 99fm', url: 'http://99.mediacast.co.il/99fm_aac?hash=1' })

describe('name matcher', () => {
  it('the three ECO listings are one Station', () => {
    expect(nameKey('ECO99FM')).toBe('eco99')
    expect(nameKey('Eco 99fm')).toBe('eco99')
    expect(nameKey('אקו eco 99fm')).toBe('eco99')
    expect(sameStationName('ECO99FM', 'Eco 99fm')).toBe(true)
    expect(sameStationName('ECO99FM', 'אקו eco 99fm')).toBe(true)
    expect(sameStationName('Eco 99fm', 'אקו eco 99fm')).toBe(true)
    expect(sameStationName('Radio Eco 99 FM', 'ECO99FM')).toBe(true)
  })
  it('case and diacritics do not matter', () => {
    expect(sameStationName('Rádio Cidade', 'RADIO CIDADE FM')).toBe(true)
  })
  it('unrelated names do not match, nor a name that is only a part of another', () => {
    expect(sameStationName('ECO99FM', 'Kan Bet')).toBe(false)
    expect(sameStationName('ECO99FM', 'Radio 99')).toBe(false)
    expect(sameStationName('ECO99FM', 'Eco Radio')).toBe(false)
    expect(sameStationName('ECO99FM', 'Eco 99fm Tel Aviv Jazz Lounge')).toBe(false)
    expect(sameStationName('אקו', 'קול')).toBe(false) // no Latin words: nothing to compare
    expect(sameStationName('Radio FM', 'FM')).toBe(false)
  })
})

describe('lookupTerms', () => {
  it('uses letter runs, then the whole key', () => {
    expect(lookupTerms('ECO99FM')).toEqual(['eco', 'eco99'])
    expect(lookupTerms('Radio Nova Mix')).toEqual(['nova', 'mix', 'novamix'])
  })
})

describe('pickAlternates', () => {
  const pick = (cands: Station[], tried = [ORIG.url]) => pickAlternates(ORIG, cands, tried)

  it('keeps the https listing that works; the http-only listing goes', () => {
    expect(pick([HEB, GOOD]).map((s) => s.uuid)).toEqual(['good'])
  })
  it('drops the same uuid, the same URL (query ignored), and a failed check', () => {
    expect(pick([ORIG, GOOD])).toEqual([GOOD])
    expect(pick([mk({ uuid: 'same', name: 'Eco 99fm', url: `${ORIG.url}?x=1` })])).toEqual([])
    expect(pick([{ ...GOOD, lastcheckok: false }])).toEqual([])
    expect(pick([GOOD], [GOOD.url.replace('?hash=1.m4a', '')])).toEqual([])
  })
  it('drops another country, an unrelated name, another codec, a far bitrate', () => {
    expect(pick([{ ...GOOD, countrycode: 'US' }])).toEqual([])
    expect(pick([{ ...GOOD, name: 'Kan Bet' }])).toEqual([])
    expect(pick([{ ...GOOD, codec: 'MP3' }])).toEqual([])
    expect(pick([{ ...GOOD, bitrate: 256 }])).toEqual([])
    expect(pick([{ ...GOOD, codec: 'AAC', bitrate: 96 }])).toHaveLength(1) // aac family, within x2
    expect(pick([{ ...GOOD, codec: undefined, bitrate: undefined }])).toHaveLength(1) // unknown: no objection
  })
  it('orders by votes, then clicks, and keeps at most three', () => {
    const c = (id: string, votes: number, clicks: number) => mk({ uuid: id, name: 'Eco 99fm', url: `https://h${id}.example/s`, votes, clickcount: clicks })
    const out = pick([c('a', 1, 9), c('b', 5, 0), c('c', 1, 20), c('d', 0, 99), c('e', 9, 0)])
    expect(out.map((s) => s.uuid)).toEqual(['e', 'b', 'c'])
    expect(out).toHaveLength(MAX_ALTERNATES)
  })
  it('dedupes by uuid', () => {
    expect(pick([GOOD, GOOD])).toHaveLength(1)
  })
})

describe('findAlternates', () => {
  it('asks by country and name terms, and returns the picked listings', async () => {
    const calls: Array<{ name?: string; countrycode?: string }> = []
    const search = async (p: { name?: string; countrycode?: string }) => {
      calls.push(p)
      return [ORIG, GOOD, HEB]
    }
    const out = await findAlternates(ORIG, [ORIG.url], undefined, search)
    expect(out.map((s) => s.uuid)).toEqual(['good'])
    expect(calls.map((c) => c.name)).toEqual(['eco', 'eco99'])
    expect(calls.every((c) => c.countrycode === 'IL')).toBe(true)
  })
  it('a failing request counts as no rows', async () => {
    let n = 0
    const search = async () => {
      if (n++ === 0) throw new Error('down')
      return [GOOD]
    }
    expect((await findAlternates(ORIG, [ORIG.url], undefined, search)).map((s) => s.uuid)).toEqual(['good'])
  })
})

describe('session memory', () => {
  beforeEach(clearAlternates)
  it('remembers, forgets and clears', () => {
    expect(alternateFor('u')).toBeUndefined()
    rememberAlternate('u', GOOD)
    expect(alternateFor('u')).toBe(GOOD)
    forgetAlternate('u')
    expect(alternateFor('u')).toBeUndefined()
    rememberAlternate('u', GOOD)
    clearAlternates()
    expect(alternateFor('u')).toBeUndefined()
  })
})
