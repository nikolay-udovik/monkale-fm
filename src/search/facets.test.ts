import { describe, expect, it } from 'vitest'
import type { Station } from '../core/types'
import { applyFacet, computeFacets } from './facets'

const mk = (o: Partial<Station> & { uuid: string }): Station => ({ name: o.uuid, url: `https://x/${o.uuid}`, tags: [], ...o })

const S: Station[] = [
  mk({ uuid: '1', countrycode: 'DE', country: 'Germany', tags: ['jazz', 'lounge'], codec: 'MP3', language: 'german', bitrate: 128 }),
  mk({ uuid: '2', countrycode: 'DE', country: 'Germany', tags: ['jazz'], codec: 'mp3', language: 'german', bitrate: 192 }),
  mk({ uuid: '3', countrycode: 'AT', country: 'Austria', tags: ['rock'], codec: 'AAC', language: 'german', bitrate: 63 }),
  mk({ uuid: '4', countrycode: 'GB', country: 'United Kingdom', tags: ['jazz'], codec: 'AAC', language: 'english', bitrate: 320 }),
  mk({ uuid: '5', tags: [], bitrate: 0 }),
  mk({ uuid: '6', countrycode: 'AT', tags: ['rock'], codec: 'OGG', bitrate: 64 }),
  mk({ uuid: '7', countrycode: 'FR', country: 'France', bitrate: 256 }),
  mk({ uuid: '8', countrycode: 'FR', country: 'France', bitrate: 127 }),
]

describe('computeFacets', () => {
  const f = computeFacets(S)
  it('countries keyed by code, labelled by name, count desc', () => {
    expect(f.countries.find((c) => c.value === 'DE')).toEqual({ value: 'DE', label: 'Germany', count: 2 })
    expect(f.countries.map((c) => [c.value, c.count])).toEqual([
      ['AT', 2],
      ['FR', 2],
      ['DE', 2],
      ['GB', 1],
    ])
  })
  it('country label falls back to the code', () => {
    expect(f.countries.find((c) => c.value === 'AT')!.label).toBe('Austria')
    const only = computeFacets([mk({ uuid: 'x', countrycode: 'XX' })])
    expect(only.countries).toEqual([{ value: 'XX', label: 'XX', count: 1 }])
  })
  it('tags', () => {
    expect(f.tags).toEqual([
      { value: 'jazz', label: 'jazz', count: 3 },
      { value: 'rock', label: 'rock', count: 2 },
      { value: 'lounge', label: 'lounge', count: 1 },
    ])
  })
  it('codecs merge case, labelled upper-case', () => {
    expect(f.codecs).toEqual([
      { value: 'aac', label: 'AAC', count: 2 },
      { value: 'mp3', label: 'MP3', count: 2 },
      { value: 'ogg', label: 'OGG', count: 1 },
    ])
  })
  it('languages', () => {
    expect(f.languages).toEqual([
      { value: 'german', label: 'german', count: 3 },
      { value: 'english', label: 'english', count: 1 },
    ])
  })
  it('bitrate buckets ignore unknown and put edges in the right bucket', () => {
    const byValue = Object.fromEntries(f.bitrates.map((b) => [b.value, b.count]))
    expect(byValue).toEqual({ '<64': 1, '64-127': 2, '128-191': 1, '192-255': 1, '256+': 2 })
    expect(f.bitrates.find((b) => b.value === '64-127')!.label).toBe('64–127')
  })
  it('sorts by count descending and caps each list at 30', () => {
    const many = Array.from({ length: 100 }, (_, i) => mk({ uuid: `m${i}`, tags: [`t${i}`, 'common'], countrycode: String.fromCharCode(65 + (i % 26)) + String.fromCharCode(65 + Math.floor(i / 26)) }))
    const g = computeFacets(many)
    expect(g.tags).toHaveLength(30)
    expect(g.tags[0]).toEqual({ value: 'common', label: 'common', count: 100 })
    expect(g.countries).toHaveLength(30)
    for (let i = 1; i < g.countries.length; i++) expect(g.countries[i - 1]!.count).toBeGreaterThanOrEqual(g.countries[i]!.count)
  })
  it('empty input', () => {
    expect(computeFacets([])).toEqual({ countries: [], tags: [], codecs: [], languages: [], bitrates: [] })
  })
})

describe('applyFacet', () => {
  it('adds and removes a tag', () => {
    expect(applyFacet('', 'tags', 'jazz')).toBe('#jazz')
    expect(applyFacet('radio', 'tags', 'jazz')).toBe('radio #jazz')
    expect(applyFacet('radio #jazz', 'tags', 'jazz')).toBe('radio')
    expect(applyFacet('#Jazz #lounge', 'tags', 'jazz')).toBe('#lounge')
    expect(applyFacet('', 'tags', 'hip hop')).toBe('#"hip hop"')
    expect(applyFacet('#"hip hop" x', 'tags', 'hip hop')).toBe('x')
  })
  it('countries: add, merge into a list, toggle off', () => {
    expect(applyFacet('jazz', 'countries', 'DE')).toBe('jazz cc:DE')
    expect(applyFacet('jazz cc:DE', 'countries', 'AT')).toBe('jazz cc:DE,AT')
    expect(applyFacet('jazz cc:DE,AT', 'countries', 'de')).toBe('jazz cc:AT')
    expect(applyFacet('jazz cc:DE', 'countries', 'DE')).toBe('jazz')
    expect(applyFacet('CC:de #x', 'countries', 'DE')).toBe('#x')
  })
  it('codecs and languages', () => {
    expect(applyFacet('', 'codecs', 'aac')).toBe('codec:aac')
    expect(applyFacet('codec:aac', 'codecs', 'AAC')).toBe('')
    expect(applyFacet('x', 'languages', 'german')).toBe('x lang:german')
    expect(applyFacet('lang:german', 'languages', 'english')).toBe('lang:german,english')
    expect(applyFacet('language:german', 'languages', 'german')).toBe('')
    expect(applyFacet('', 'languages', 'brazilian portuguese')).toBe('lang:"brazilian portuguese"')
    expect(applyFacet('lang:"brazilian portuguese"', 'languages', 'brazilian portuguese')).toBe('')
  })
  it('bitrate buckets add, replace and toggle', () => {
    expect(applyFacet('jazz', 'bitrates', '128-191')).toBe('jazz br:128-191')
    expect(applyFacet('jazz br:128-191', 'bitrates', '128-191')).toBe('jazz')
    expect(applyFacet('jazz br:128-191', 'bitrates', '192-255')).toBe('jazz br:192-255')
    expect(applyFacet('br>=100 br<=200 x', 'bitrates', '64-127')).toBe('x br:64-127')
    expect(applyFacet('', 'bitrates', '256+')).toBe('br>=256')
    expect(applyFacet('br>=256', 'bitrates', '256+')).toBe('')
    expect(applyFacet('', 'bitrates', '<64')).toBe('br<=63')
    expect(applyFacet('br<=63', 'bitrates', '<64')).toBe('')
    expect(applyFacet('', 'bitrates', '64–127')).toBe('br:64-127')
  })
  it('keeps unrelated and quoted tokens untouched', () => {
    expect(applyFacet('"cc:DE" jazz', 'countries', 'DE')).toBe('"cc:DE" jazz cc:DE')
    expect(applyFacet('sort:-votes limit:50', 'tags', 'rock')).toBe('sort:-votes limit:50 #rock')
  })
  it('ignores empty or invalid values', () => {
    expect(applyFacet('x', 'tags', ' ')).toBe('x')
    expect(applyFacet('x', 'bitrates', 'fast')).toBe('x')
  })
})
