import { describe, expect, it } from 'vitest'
import type { Facets } from '../core/types'
import { GENRE_LIST } from '../search/genreList'
import { recount, DIRECTORY_COUNTRIES, FILTER_SECTIONS, MORE_HEAD, MORE_KINDS, TAGS_MORE, TAGS_SHOWN, allTags, applyFilterRow, isMoreHead, isSectionHead, isTagsMore, moreFilters, visibleRows, activeSort, applySort, filterRowsOf, flattenFacets } from './facetItems'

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
    expect(rows.filter((r) => r.kind === 'tags').length).toBe(GENRE_LIST.length) // our list, whole: the column scrolls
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
  it('TAGS is our own list in its order, with the directory counts, the picked ones on top; no places, no "music"', () => {
    const tags = [
      { value: 'usa', label: 'usa', count: 4939 },
      { value: 'music', label: 'music', count: 3996 },
      { value: 'jazz', label: 'jazz', count: 1173 },
      { value: 'Hip-Hop', label: 'Hip-Hop', count: 300 },
      { value: 'chiptune', label: 'chiptune', count: 3 },
    ]
    const rows = filterRowsOf(f, [], [], tags, ['chiptune']).filter((r) => r.kind === 'tags')
    expect(rows[0]).toEqual({ kind: 'tags', value: 'chiptune', label: 'chiptune', count: 3 })
    expect(rows.slice(1).map((r) => r.value)).toEqual([...GENRE_LIST])
    expect(rows.find((r) => r.value === 'jazz')!.count).toBe(1173)
    expect(rows.find((r) => r.value === 'hip hop')!.count).toBe(300) // its spellings are one genre
    expect(rows.some((r) => r.value === 'usa' || r.value === 'music')).toBe(false)
    expect(filterRowsOf(f).filter((r) => r.kind === 'tags').map((r) => r.value)).toEqual([...GENRE_LIST]) // before the directory loads too
  })
  it('sections run Sort by, Country, Tags, Codec, Language, Bitrate', () => {
    expect(FILTER_SECTIONS.map((s) => s.title)).toEqual(['SORT BY', 'COUNTRY', 'TAGS', 'CODEC', 'LANGUAGE', 'BITRATE'])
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

describe('MORE: codec, language and bitrate behind one row', () => {
  it('closed: one MORE row stands for the three (j/k reach it); open: their sections follow it', () => {
    const rows = filterRowsOf(f)
    const closed = visibleRows(rows, new Set(), false)
    expect(closed.filter(isMoreHead)).toHaveLength(1)
    expect(closed.some((r) => MORE_KINDS.has(r.kind) && !isMoreHead(r))).toBe(false)
    const open = visibleRows(rows, new Set(), true)
    const i = open.findIndex(isMoreHead)
    expect(open.slice(i + 1).map((r) => r.kind)).toEqual(['codecs', 'bitrates']) // their headers (no languages in f)
  })

  it('Enter (or a click) on it opens and closes it', () => {
    moreFilters.value = false
    applyFilterRow({ kind: 'codecs', value: MORE_HEAD, label: 'MORE' })
    expect(moreFilters.value).toBe(true)
    applyFilterRow({ kind: 'codecs', value: MORE_HEAD, label: 'MORE' })
    expect(moreFilters.value).toBe(false)
  })
})

describe('recount: the counts say what is on screen', () => {
  const rows = [
    { kind: 'sort' as const, value: 'votes', label: 'votes' },
    { kind: 'countries' as const, value: 'CY', label: 'Cyprus', count: 900 },
    { kind: 'countries' as const, value: 'DE', label: 'Germany', count: 5000 },
    { kind: 'tags' as const, value: 'hip hop', label: 'hip hop', count: 5754 },
    { kind: 'bitrates' as const, value: '128-191', label: '128–191', count: 249 },
  ]
  const cyprus = { countries: [{ value: 'CY', label: 'Cyprus', count: 80 }], tags: [{ value: 'Hip-Hop', label: 'Hip-Hop', count: 3 }], codecs: [], languages: [], bitrates: [{ value: '128-191', label: '128–191', count: 40 }] }
  it('no search and no zoom: no counts at all (the 500 loaded Stations are not the directory)', () => {
    expect(recount(rows, null).every((r) => r.count === undefined)).toBe(true)
  })
  it('zoomed in on Cyprus: Cyprus counts, what is not there is left out, unless it is picked', () => {
    const out = recount(rows, cyprus, (r) => r.value === 'DE', true)
    expect(out.map((r) => [r.value, r.count])).toEqual([['votes', undefined], ['CY', 80], ['DE', 0], ['hip hop', 3], ['128-191', 40]])
    expect(recount(rows, cyprus, () => false, true).some((r) => r.value === 'DE')).toBe(false)
  })
  it('with a search: what is not among the results stays, with no count, so it can still be added', () => {
    const out = recount(rows, cyprus, () => false, false)
    expect(out.find((r) => r.value === 'DE')).toEqual({ kind: 'countries', value: 'DE', label: 'Germany' })
  })
})

describe('TAGS: the first genres, then "+ N more"', () => {
  const tagRows = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: 'tags' as const, value: `g${i}`, label: `g${i}` }))
  it('open, it lists TAGS_SHOWN genres and a row with how many more; with allTags, all of them and "fewer"', () => {
    const rows = tagRows(13)
    const few = visibleRows(rows, new Set(['tags']))
    expect(few.filter((r) => r.kind === 'tags' && !isSectionHead(r) && !isTagsMore(r))).toHaveLength(TAGS_SHOWN)
    expect(few.at(-1)).toMatchObject({ value: TAGS_MORE, label: '+ 3 more' })
    const all = visibleRows(rows, new Set(['tags']), false, true)
    expect(all.filter((r) => r.kind === 'tags' && !isSectionHead(r) && !isTagsMore(r))).toHaveLength(13)
    expect(all.at(-1)).toMatchObject({ value: TAGS_MORE, label: 'fewer' })
  })
  it('no "more" row when they all fit, nor while TAGS is closed; picked genres raise the limit', () => {
    expect(visibleRows(tagRows(TAGS_SHOWN), new Set(['tags'])).some(isTagsMore)).toBe(false)
    expect(visibleRows(tagRows(13), new Set()).some(isTagsMore)).toBe(false)
    expect(visibleRows(tagRows(13), new Set(['tags']), false, false, 12).at(-1)).toMatchObject({ label: '+ 1 more' })
  })
  it('a click on the row shows every genre, again goes back', () => {
    allTags.value = false
    applyFilterRow({ kind: 'tags', value: TAGS_MORE, label: '+ 3 more' })
    expect(allTags.value).toBe(true)
    applyFilterRow({ kind: 'tags', value: TAGS_MORE, label: 'fewer' })
    expect(allTags.value).toBe(false)
  })
})
