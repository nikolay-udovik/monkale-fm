import { describe, expect, it } from 'vitest'
import type { Facets } from '../core/types'
import { FILTER_SECTIONS, applySort, filterRowsOf, flattenFacets } from './facetItems'

const f: Facets = {
  countries: [
    { value: 'DE', label: 'Germany', count: 9 },
    { value: 'US', label: 'United States', count: 4 },
  ],
  tags: Array.from({ length: 30 }, (_, i) => ({ value: `t${i}`, label: `t${i}`, count: 30 - i })),
  codecs: [{ value: 'mp3', label: 'MP3', count: 12 }],
  languages: [],
  bitrates: [{ value: '128-191', label: '128–191', count: 7 }],
}

describe('flattenFacets', () => {
  it('lists sections in order and caps long ones', () => {
    const items = flattenFacets(f)
    expect(items.map((i) => i.kind)).toEqual([
      'countries', 'countries',
      ...Array(16).fill('tags'),
      'codecs',
      'bitrates',
    ])
    expect(items[0]).toEqual({ kind: 'countries', value: 'DE', label: 'Germany', count: 9 })
  })
  it('handles empty Facets', () => {
    expect(flattenFacets({ countries: [], tags: [], codecs: [], languages: [], bitrates: [] })).toEqual([])
  })
})

describe('the filter column rows', () => {
  it('Sort keys come first, then each Facet with its counts, uncapped', () => {
    const rows = filterRowsOf(f)
    expect(rows.slice(0, 8).map((r) => `${r.kind}:${r.value}`)).toEqual([
      'sort:votes', 'sort:clicks', 'sort:trend', 'sort:bitrate', 'sort:name', 'sort:country', 'sort:codec', 'sort:random',
    ])
    expect(rows[8]).toEqual({ kind: 'countries', value: 'DE', label: 'Germany', count: 9 })
    expect(rows.filter((r) => r.kind === 'tags').length).toBe(30) // the column scrolls: no 16-chip cap
    expect(rows.at(-1)).toEqual({ kind: 'bitrates', value: '128-191', label: '128–191', count: 7 })
    expect(rows.find((r) => r.kind === 'sort')!.count).toBeUndefined()
  })
  it('sections run Sort, Country, Tags, Codec, Language, Bitrate', () => {
    expect(FILTER_SECTIONS.map((s) => s.title)).toEqual(['SORT', 'COUNTRY', 'TAGS', 'CODEC', 'LANGUAGE', 'BITRATE'])
  })
})

describe('applySort', () => {
  it('sets one sort token, replaces another, and removes the active one', () => {
    expect(applySort('jazz', 'name')).toBe('jazz sort:name')
    expect(applySort('jazz sort:name', 'bitrate')).toBe('jazz sort:bitrate')
    expect(applySort('jazz sort:name', 'name')).toBe('jazz')
    expect(applySort('', 'random')).toBe('sort:random')
    expect(applySort('#rock cc:DE sort:-votes limit:50', 'name')).toBe('#rock cc:DE limit:50 sort:name')
  })
})
