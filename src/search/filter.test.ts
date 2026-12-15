import { describe, expect, it } from 'vitest'
import type { Station } from '../core/types'
import { parseQuery } from './query'
import { filterAndSort } from './filter'

const mk = (o: Partial<Station> & { uuid: string }): Station => ({ name: o.uuid, url: `https://x/${o.uuid}`, tags: [], ...o })

const S: Station[] = [
  mk({ uuid: 'a', name: 'Jazz FM', tags: ['jazz', 'lounge'], countrycode: 'GB', country: 'United Kingdom', language: 'english', codec: 'MP3', bitrate: 128, votes: 500, clickcount: 50, https: true, hls: false, geo: { lat: 1, lon: 2 } }),
  mk({ uuid: 'b', name: 'Radio Swiss Jazz', tags: ['jazz'], countrycode: 'CH', country: 'Switzerland', language: 'german', codec: 'AAC', bitrate: 96, votes: 900, clickcount: 10, https: true, hls: true }),
  mk({ uuid: 'c', name: 'Berlin Lounge', tags: ['lounge', 'chill'], countrycode: 'DE', country: 'Germany', language: 'german', codec: 'AAC+', bitrate: 320, votes: 100, clickcount: 500, https: false, hls: false, geo: { lat: 52, lon: 13 } }),
  mk({ uuid: 'd', name: 'Unknown Bitrate', tags: ['rock'], countrycode: 'AT', country: 'Austria', language: 'german', codec: 'MP3', votes: 100, clickcount: 5 }),
  mk({ uuid: 'e', name: 'alpha radio', countrycode: 'DE', country: 'Germany', codec: 'OGG', bitrate: 128, votes: 100, clickcount: 5, hls: true }),
]

const ids = (q: string, list = S) => filterAndSort(list, parseQuery(q)).map((s) => s.uuid)

describe('filters', () => {
  it('no tokens: everything, input order kept', () => expect(ids('')).toEqual(['a', 'b', 'c', 'd', 'e']))
  it('name contains, case-insensitive', () => {
    expect(ids('jazz')).toEqual(['a', 'b'])
    expect(ids('JAZZ fm')).toEqual(['a'])
    expect(ids('"swiss jazz"')).toEqual(['b'])
  })
  it('genres (#tags): any of them (OR, like countries), whatever the spelling, never a part of a word', () => {
    expect(ids('#jazz')).toEqual(['a', 'b'])
    expect(ids('#jazz #lounge')).toEqual(['a', 'b', 'c'])
    expect(ids('#jaz')).toEqual([])
    const hh = [mk({ uuid: 'x', tags: ['hiphop'] }), mk({ uuid: 'y', tags: ['Hip-Hop'] }), mk({ uuid: 'z', tags: ['hip hop', 'rnb'] }), mk({ uuid: 'w', tags: ['chiptune'] })]
    expect(ids('#"hip hop"', hh)).toEqual(['x', 'y', 'z'])
    expect(ids('#hiphop', hh)).toEqual(['x', 'y', 'z'])
  })
  it('cc: OR across the list', () => {
    expect(ids('cc:DE')).toEqual(['c', 'e'])
    expect(ids('cc:de,ch')).toEqual(['b', 'c', 'e'])
  })
  it('country: exact name, case-insensitive', () => {
    expect(ids('country:germany')).toEqual(['c', 'e'])
    expect(ids('country:"united kingdom"')).toEqual(['a'])
    expect(ids('country:german')).toEqual([])
  })
  it('lang: OR; Stations without language never match', () => {
    expect(ids('lang:german')).toEqual(['b', 'c', 'd'])
    expect(ids('lang:german,english')).toEqual(['a', 'b', 'c', 'd'])
  })
  it('lang: also matches a comma list on a hand-built Station', () => {
    const multi = [mk({ uuid: 'm', language: 'german,english' })]
    expect(ids('lang:english', multi)).toEqual(['m'])
  })
  it('codec: OR, exact, case-insensitive', () => {
    expect(ids('codec:mp3')).toEqual(['a', 'd'])
    expect(ids('codec:aac,ogg')).toEqual(['b', 'e'])
    expect(ids('codec:aac+')).toEqual(['c'])
  })
  it('bitrate range is inclusive and drops unknown bitrates', () => {
    expect(ids('br>=128')).toEqual(['a', 'c', 'e'])
    expect(ids('br<=128')).toEqual(['a', 'b', 'e'])
    expect(ids('br:128-128')).toEqual(['a', 'e'])
    expect(ids('br:100-200')).toEqual(['a', 'e'])
  })
  it('votes and clicks thresholds', () => {
    expect(ids('votes>=500')).toEqual(['a', 'b'])
    expect(ids('clicks>=50')).toEqual(['a', 'c'])
    expect(ids('votes>=0')).toHaveLength(5)
  })
  it('https, geo', () => {
    expect(ids('https')).toEqual(['a', 'b'])
    expect(ids('geo')).toEqual(['a', 'c'])
  })
  it('hls and -hls', () => {
    expect(ids('hls')).toEqual(['b', 'e'])
    expect(ids('-hls')).toEqual(['a', 'c', 'd'])
  })
  it('filters combine with AND', () => {
    expect(ids('#lounge cc:DE,GB https')).toEqual(['a'])
    expect(ids('german codec:aac br>=100')).toEqual([])
  })
  it('does not mutate the input', () => {
    const copy = S.slice()
    ids('sort:name')
    expect(S).toEqual(copy)
  })
})

describe('sort', () => {
  it('numeric keys default descending', () => {
    expect(ids('sort:votes')).toEqual(['b', 'a', 'c', 'd', 'e'])
    expect(ids('sort:bitrate')).toEqual(['c', 'a', 'e', 'b', 'd'])
    expect(ids('sort:clicks')).toEqual(['c', 'a', 'b', 'd', 'e'])
  })
  it('explicit direction', () => {
    expect(ids('sort:+votes')).toEqual(['c', 'd', 'e', 'a', 'b'])
    expect(ids('sort:-name')).toEqual(['d', 'b', 'a', 'c', 'e'])
  })
  it('text keys default ascending and ignore case', () => {
    expect(ids('sort:name')).toEqual(['e', 'c', 'a', 'b', 'd'])
    expect(ids('sort:country')).toEqual(['d', 'c', 'e', 'b', 'a'])
  })
  it('missing text values sort last in both directions', () => {
    const list = [mk({ uuid: 'x' }), mk({ uuid: 'y', codec: 'AAC' }), mk({ uuid: 'z', codec: 'MP3' })]
    expect(ids('sort:codec', list)).toEqual(['y', 'z', 'x'])
    expect(ids('sort:-codec', list)).toEqual(['z', 'y', 'x'])
  })
  it('is stable: ties keep input order', () => {
    expect(ids('sort:votes')).toEqual(['b', 'a', 'c', 'd', 'e']) // c,d,e tie at 100
    expect(ids('sort:+votes')).toEqual(['c', 'd', 'e', 'a', 'b'])
  })
  it('multi-key: first key decides, later keys break ties', () => {
    expect(ids('sort:votes,+name')).toEqual(['b', 'a', 'e', 'c', 'd'])
    expect(ids('sort:-votes,-name')).toEqual(['b', 'a', 'd', 'c', 'e'])
    expect(ids('sort:country,-votes')).toEqual(['d', 'c', 'e', 'b', 'a'])
    expect(ids('sort:codec,-bitrate')).toEqual(['b', 'c', 'a', 'd', 'e'])
  })
  it('numeric-aware name order', () => {
    const list = [mk({ uuid: '10', name: 'Radio 10' }), mk({ uuid: '2', name: 'Radio 2' })]
    expect(ids('sort:name', list)).toEqual(['2', '10'])
  })
  it('random keeps every Station', () => {
    expect(ids('sort:random').sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
  })
  it('filters then sorts', () => {
    expect(ids('german sort:-name')).toEqual([])
    expect(ids('lang:german sort:-bitrate')).toEqual(['c', 'b', 'd'])
  })
  it('handles 5000 Stations quickly', () => {
    const big = Array.from({ length: 5000 }, (_, i) => mk({ uuid: `s${i}`, name: `N${i % 97}`, votes: i % 31, codec: i % 2 ? 'MP3' : 'AAC', bitrate: 64 + (i % 5) * 64 }))
    const t = performance.now()
    const out = filterAndSort(big, parseQuery('br>=64 sort:-votes,+name,codec'))
    expect(out).toHaveLength(5000)
    expect(performance.now() - t).toBeLessThan(1000)
  })
})
