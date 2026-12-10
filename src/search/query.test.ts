import { describe, expect, it } from 'vitest'
import { formatQuery, parseQuery } from './query'

const p = parseQuery

describe('parseQuery tokens', () => {
  it('empty input', () => {
    const q = p('   ')
    expect(q.name).toBe('')
    expect(q.limit).toBe(500)
    expect(q.sort).toEqual([])
    expect(q.unknown).toEqual([])
    expect(formatQuery(q)).toBe('')
  })
  it('free words become the name', () => expect(p('jazz fm').name).toBe('jazz fm'))
  it('quotes group words', () => {
    expect(p('"jazz fm" lounge').name).toBe('jazz fm lounge')
    expect(p('"cc:DE"').countrycodes).toEqual([])
    expect(p('"cc:DE"').name).toBe('cc:DE')
  })
  it('#tags are lower-cased, deduped, may be quoted', () => {
    expect(p('#Jazz #lounge #jazz').tags).toEqual(['jazz', 'lounge'])
    expect(p('#"hip hop"').tags).toEqual(['hip hop'])
    expect(p('#').unknown).toEqual(['#'])
  })
  it('cc: upper-cases and accepts lists', () => {
    expect(p('cc:de').countrycodes).toEqual(['DE'])
    expect(p('CC:de,at,CH,de').countrycodes).toEqual(['DE', 'AT', 'CH'])
    expect(p('cc:germany').unknown).toEqual(['cc:germany'])
    expect(p('cc:').unknown).toEqual(['cc:'])
  })
  it('country: exact name', () => {
    expect(p('country:"united kingdom"').country).toBe('united kingdom')
    expect(p('country:Germany').country).toBe('Germany')
  })
  it('lang: and codec: lists lower-case', () => {
    expect(p('lang:German,ENGLISH').languages).toEqual(['german', 'english'])
    expect(p('language:german').languages).toEqual(['german'])
    expect(p('codec:AAC,ogg').codecs).toEqual(['aac', 'ogg'])
    expect(p('lang:"brazilian portuguese"').languages).toEqual(['brazilian portuguese'])
  })
  it('bitrate forms', () => {
    expect(p('br>=128')).toMatchObject({ bitrateMin: 128 })
    expect(p('br<=320')).toMatchObject({ bitrateMax: 320 })
    expect(p('br:128-320')).toMatchObject({ bitrateMin: 128, bitrateMax: 320 })
    expect(p('br:64-')).toMatchObject({ bitrateMin: 64 })
    expect(p('br:-64')).toMatchObject({ bitrateMax: 64 })
    expect(p('br:128')).toMatchObject({ bitrateMin: 128, bitrateMax: 128 })
    expect(p('br>=128 br<=320')).toMatchObject({ bitrateMin: 128, bitrateMax: 320 })
    expect(p('BR>=abc').unknown).toEqual(['BR>=abc'])
    expect(p('br:-').unknown).toEqual(['br:-'])
  })
  it('thresholds', () => {
    expect(p('votes>=100 clicks>=10')).toMatchObject({ votesMin: 100, clicksMin: 10 })
    expect(p('votes<=5').unknown).toEqual(['votes<=5'])
  })
  it('flags', () => {
    expect(p('https geo hls fav')).toMatchObject({ httpsOnly: true, geoOnly: true, hls: true, favOnly: true })
    expect(p('-hls').hls).toBe(false)
    expect(p('HTTPS').httpsOnly).toBe(true)
    expect(p('jazz').hls).toBeUndefined()
  })
  it('sort: defaults numeric keys to descending', () => {
    expect(p('sort:votes').sort).toEqual([{ key: 'votes', dir: 'desc' }])
    expect(p('sort:name').sort).toEqual([{ key: 'name', dir: 'asc' }])
    expect(p('sort:-votes,+name').sort).toEqual([
      { key: 'votes', dir: 'desc' },
      { key: 'name', dir: 'asc' },
    ])
    expect(p('sort:+bitrate,-country').sort).toEqual([
      { key: 'bitrate', dir: 'asc' },
      { key: 'country', dir: 'desc' },
    ])
    expect(p('SORT:Clicks,trend,codec,random').sort.map((s) => s.key)).toEqual(['clicks', 'trend', 'codec', 'random'])
    expect(p('sort:votes,-votes').sort).toHaveLength(1)
  })
  it('sort: unknown key is flagged, valid keys kept', () => {
    const q = p('sort:votes,foo')
    expect(q.sort).toEqual([{ key: 'votes', dir: 'desc' }])
    expect(q.unknown).toEqual(['sort:foo'])
  })
  it('limit: default, custom, clamp, invalid', () => {
    expect(p('').limit).toBe(500)
    expect(p('limit:50').limit).toBe(50)
    expect(p('limit:99999').limit).toBe(5000)
    expect(p('limit:abc').unknown).toEqual(['limit:abc'])
    expect(p('limit:0').unknown).toEqual(['limit:0'])
  })
  it('unknown key:value goes to unknown, not name', () => {
    const q = p('jazz foo:bar year:1999')
    expect(q.name).toBe('jazz')
    expect(q.unknown).toEqual(['foo:bar', 'year:1999'])
  })
  it('plain colons in words are free', () => {
    expect(p('10:30').name).toBe('10:30')
  })
  it('mixed query', () => {
    const q = p('jazz #lounge cc:DE,AT lang:german codec:mp3 br:128-320 votes>=100 https geo -hls sort:-votes,+name limit:200')
    expect(q).toEqual({
      name: 'jazz',
      tags: ['lounge'],
      countrycodes: ['DE', 'AT'],
      languages: ['german'],
      codecs: ['mp3'],
      bitrateMin: 128,
      bitrateMax: 320,
      votesMin: 100,
      httpsOnly: true,
      geoOnly: true,
      hls: false,
      favOnly: false,
      sort: [
        { key: 'votes', dir: 'desc' },
        { key: 'name', dir: 'asc' },
      ],
      limit: 200,
      unknown: [],
    })
  })
})

describe('formatQuery round-trip', () => {
  const inputs = [
    '',
    'jazz fm',
    '"jazz fm" #lounge',
    '#Jazz #"hip hop" cc:de,at',
    'country:"united kingdom" lang:"brazilian portuguese,german" codec:AAC',
    'br>=128',
    'br<=320',
    'br:128-320',
    'br:128',
    'br:-64',
    'votes>=100 clicks>=10',
    'https geo hls fav',
    '-hls',
    'sort:-votes,+name',
    'sort:votes,name,-country,+bitrate',
    'limit:200',
    'limit:500',
    'foo:bar jazz',
    'sort:foo',
    '"cc:DE" "https" "#x" "-hls" "limit:5"',
    'jazz   fm    #a   cc:DE  ',
    'a "b c" d:e #f cc:fr,de lang:x,y codec:p br:1-2 votes>=3 clicks>=4 https geo -hls fav sort:random,-codec limit:7',
  ]
  for (const input of inputs) {
    it(`round-trips ${JSON.stringify(input)}`, () => {
      const q = parseQuery(input)
      const text = formatQuery(q)
      expect(parseQuery(text)).toEqual(q)
      expect(formatQuery(parseQuery(text))).toBe(text)
    })
  }

  it('writes the canonical token order', () => {
    expect(formatQuery(parseQuery('limit:5 https cc:de #Jazz jazz'))).toBe('jazz #jazz cc:DE https limit:5')
  })
  it('omits default sort signs and default limit', () => {
    expect(formatQuery(parseQuery('sort:+votes,-name,bitrate'))).toBe('sort:+votes,-name,bitrate')
    expect(formatQuery(parseQuery('sort:-votes,+name'))).toBe('sort:votes,name')
  })
})
