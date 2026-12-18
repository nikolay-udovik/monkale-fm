import { describe, expect, it } from 'vitest'
import { normalizeStation, normalizeStations } from './normalize'

const RAW = [
  {
    stationuuid: 'u1',
    name: '  Radio Paradise  ',
    url: 'http://old.example/stream',
    url_resolved: 'https://stream.example/rp.aac',
    homepage: 'https://radioparadise.com',
    favicon: '',
    tags: 'Rock, eclectic,ROCK,,  ',
    country: 'The United States Of America',
    countrycode: 'us',
    state: 'CA',
    language: 'English,German',
    codec: 'AAC+',
    bitrate: 128,
    hls: 0,
    votes: 5000,
    clickcount: 321,
    clicktrend: 321,
    geo_lat: 34.1,
    geo_long: -118.2,
    lastcheckok: 1,
  },
  {
    stationuuid: 'u2',
    name: 'Fallback URL FM',
    url: 'http://plain.example/live',
    url_resolved: '',
    tags: '',
    countrycode: 'DE',
    language: '',
    codec: 'MP3',
    bitrate: 0,
    hls: 1,
    votes: 0,
    geo_lat: 52.5,
    geo_long: null,
    lastcheckok: 0,
  },
  { stationuuid: 'u3', name: 'Bits per second', url_resolved: 'https://x.example/a', bitrate: 128000, tags: 'jazz' },
  { stationuuid: 'u1', name: 'Duplicate of u1', url_resolved: 'https://dup.example/a' },
  { name: 'No uuid', url: 'http://x' },
  { stationuuid: 'u5', name: 'No url' },
  null,
  'junk',
]

describe('normalizeStation', () => {
  it('maps and cleans every field', () => {
    const s = normalizeStation(RAW[0])!
    expect(s).toEqual({
      uuid: 'u1',
      name: 'Radio Paradise',
      url: 'https://stream.example/rp.aac',
      homepage: 'https://radioparadise.com',
      country: 'The United States Of America',
      countrycode: 'US',
      state: 'CA',
      language: 'english',
      languages: ['english', 'german'],
      tags: ['rock', 'eclectic'],
      codec: 'AAC+',
      bitrate: 128,
      hls: false,
      votes: 5000,
      clickcount: 321,
      clicktrend: 321,
      geo: { lat: 34.1, lon: -118.2 },
      https: true,
      lastcheckok: true,
    })
    expect('favicon' in s).toBe(false)
  })

  it('falls back to url, drops half-known geo, flags hls and http', () => {
    const s = normalizeStation(RAW[1])!
    expect(s.url).toBe('http://plain.example/live')
    expect(s.https).toBe(false)
    expect(s.hls).toBe(true)
    expect(s.geo).toBeUndefined()
    expect(s.tags).toEqual([])
    expect(s.language).toBeUndefined()
    expect(s.bitrate).toBeUndefined()
    expect(s.lastcheckok).toBe(false)
  })

  it('repairs bitrates stored in bits per second', () => {
    expect(normalizeStation(RAW[2])!.bitrate).toBe(128)
  })

  it('rejects records without uuid or url', () => {
    expect(normalizeStation(RAW[4])).toBeNull()
    expect(normalizeStation(RAW[5])).toBeNull()
    expect(normalizeStation(null)).toBeNull()
    expect(normalizeStation('junk')).toBeNull()
  })
})

describe('normalizeStations', () => {
  it('skips invalid records and dedupes by uuid, keeping the first', () => {
    const out = normalizeStations(RAW)
    expect(out.map((s) => s.uuid)).toEqual(['u1', 'u2', 'u3'])
    expect(out[0]!.name).toBe('Radio Paradise')
  })
  it('returns [] for non-arrays', () => {
    expect(normalizeStations({ error: 'x' })).toEqual([])
  })
})

describe('L11: directory text is cleaned', () => {
  it('strips bidi and control characters from names and tags, and keeps only http(s) URLs', () => {
    const s = normalizeStation({
      stationuuid: 'u9',
      name: 'Evil\u202E\u200BRadio\u0000',
      url_resolved: 'javascript:alert(1)',
      url: 'https://ok.example/s',
      homepage: 'javascript:alert(2)',
      favicon: 'data:image/png;base64,AA',
      tags: 'jazz\u202E, a\u200Bb',
    })!
    expect(s.name).toBe('EvilRadio')
    expect(s.url).toBe('https://ok.example/s')
    expect(s.homepage).toBeUndefined()
    expect(s.favicon).toBeUndefined()
    expect(s.tags).toEqual(['jazz', 'ab'])
    expect(normalizeStation({ stationuuid: 'u', url: 'ftp://x/y' })).toBeNull()
  })
})
