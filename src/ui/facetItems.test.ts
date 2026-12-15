import { describe, expect, it } from 'vitest'
import type { Facets } from '../core/types'
import { DIRECTORY_COUNTRIES, DIRECTORY_TAGS, FILTER_SECTIONS, activeSort, applySort, filterRowsOf, flattenFacets } from './facetItems'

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
  it('Sort options come first with plain names, then each Facet with its counts, uncapped', () => {
    const rows = filterRowsOf(f)
    expect(rows.slice(0, 6).map((r) => `${r.value}=${r.label}`)).toEqual(['votes=votes', 'clicks=plays', 'trend=trending', 'bitrate=bitrate', 'name=A–Z', 'random=shuffle'])
    expect(rows.some((r) => r.kind === 'sort' && (r.value === 'country' || r.value === 'codec'))).toBe(false) // not a country picker
    expect(rows[6]).toEqual({ kind: 'countries', value: 'DE', label: 'Germany', count: 9 })
    expect(rows.filter((r) => r.kind === 'tags').length).toBe(30) // the column scrolls: no 16-chip cap
    expect(rows.at(-1)).toEqual({ kind: 'bitrates', value: '128-191', label: '128–191', count: 7 })
    expect(rows.find((r) => r.kind === 'sort')!.count).toBeUndefined()
  })
  it('with the directory list, COUNTRY lists its biggest countries, the picked ones on top, so picking one hides no other', () => {
    const dir = Array.from({ length: 60 }, (_, i) => ({ value: `C${i}`, label: `Country ${i}`, count: 1000 - i }))
    dir.push({ value: 'UA', label: 'Ukraine', count: 5 })
    const rows = filterRowsOf(f, dir, ['UA']).filter((r) => r.kind === 'countries')
    expect(rows[0]).toEqual({ kind: 'countries', value: 'UA', label: 'Ukraine', count: 5 })
    expect(rows[1]!.value).toBe('C0')
    expect(rows).toHaveLength(1 + DIRECTORY_COUNTRIES)
  })
  it('with the directory tags, TAGS lists the most used genres of the whole directory, the picked ones on top', () => {
    const tags = Array.from({ length: 200 }, (_, i) => ({ value: `g${i}`, label: `g${i}`, count: 5000 - i }))
    tags.push({ value: 'chiptune', label: 'chiptune', count: 3 })
    const rows = filterRowsOf(f, [], [], tags, ['chiptune']).filter((r) => r.kind === 'tags')
    expect(rows[0]).toEqual({ kind: 'tags', value: 'chiptune', label: 'chiptune', count: 3 })
    expect(rows[1]).toEqual({ kind: 'tags', value: 'g0', label: 'g0', count: 5000 })
    expect(rows).toHaveLength(1 + DIRECTORY_TAGS)
    expect(rows.some((r) => r.value === 't0')).toBe(false) // not the few tags the loaded results carry
  })
  it('sections run Sort by, Country, Genre (tag), Codec, Language, Bitrate', () => {
    expect(FILTER_SECTIONS.map((s) => s.title)).toEqual(['SORT BY', 'COUNTRY', 'GENRE (TAG)', 'CODEC', 'LANGUAGE', 'BITRATE'])
  })
})

describe('applySort', () => {
  it('sets one order; picking the one that is on changes nothing; votes (the default) needs no token', () => {
    expect(activeSort('jazz')).toBe('votes')
    expect(applySort('jazz', 'name')).toBe('jazz sort:name')
    expect(applySort('jazz sort:name', 'bitrate')).toBe('jazz sort:bitrate')
    expect(applySort('jazz sort:name', 'name')).toBe('jazz sort:name')
    expect(applySort('jazz', 'votes')).toBe('jazz')
    expect(applySort('jazz sort:name', 'votes')).toBe('jazz')
    expect(applySort('', 'random')).toBe('sort:random')
    expect(applySort('#rock cc:DE sort:-votes limit:50', 'name')).toBe('#rock cc:DE limit:50 sort:name')
  })
})
