// Facet rows for the current results (pure helpers). Discover renders them in the filter column while searching (spec §27).
import { genreKey, genresOf } from '../search/genres'
import { GENRE_LIST } from '../search/genreList'
import { signal } from '@preact/signals'
import { results, search } from '../core/store'
import { inViewList, listIsInView, searchActive } from '../discover/map/state'
import { activeFacet } from '../discover/logic'
import type { FacetKind, Facets } from '../core/types'
import { applyFacet, canLoadMore, computeFacets, parseQuery, runSearch, tokenize, vocab, type VocabEntry } from '../search'

export interface FacetItem {
  kind: FacetKind
  value: string
  label: string
  count: number
}

export const FACET_SECTIONS: { kind: FacetKind; title: string; limit: number }[] = [
  { kind: 'countries', title: 'COUNTRY', limit: 12 },
  { kind: 'tags', title: 'TAGS', limit: 16 },
  { kind: 'codecs', title: 'CODEC', limit: 6 },
  { kind: 'languages', title: 'LANGUAGE', limit: 8 },
  { kind: 'bitrates', title: 'BITRATE', limit: 6 },
]

/** Flatten Facets into the rows a panel shows, in order. Pure. */
export function flattenFacets(f: Facets): FacetItem[] {
  const out: FacetItem[] = []
  for (const s of FACET_SECTIONS) {
    for (const b of (f[s.kind] ?? []).slice(0, s.limit)) out.push({ kind: s.kind, value: b.value, label: b.label, count: b.count })
  }
  return out
}

let cacheSrc: unknown
let cacheItems: FacetItem[] = []

/** Facet rows for the current results, memoised on the results array. */
export function facetItems(): FacetItem[] {
  const r = results.value
  if (r !== cacheSrc) {
    cacheSrc = r
    cacheItems = flattenFacets(computeFacets(r))
  }
  return cacheItems
}

export function applyFacetItem(it: FacetItem): void {
  void runSearch(applyFacet(search.value.query, it.kind, it.value))
}

// ---------- the filter column (Discover, searching) ----------

/** One row of the filter column: a sort key, or a Facet value with its count. */
export interface FilterRow {
  kind: FacetKind | 'sort'
  value: string
  label: string
  /** Absent for sort keys. */
  count?: number
}

/**
 * The orders the filter column offers, with plain names. Exactly one is on (votes when the query names none). `sort:country`,
 * `sort:codec` and directions still work when typed; the column leaves them out because next to the COUNTRY filter a "country"
 * sort read like a country picker.
 */
export const PANEL_SORTS: readonly { key: string; label: string }[] = [
  { key: 'votes', label: 'votes' },
  { key: 'clicks', label: 'plays' },
  { key: 'trend', label: 'trending' },
  { key: 'bitrate', label: 'bitrate' },
  { key: 'name', label: 'A–Z' },
  { key: 'random', label: 'shuffle' },
]

/** Countries the COUNTRY section lists when it has the whole directory's list: the biggest ones. */
export const DIRECTORY_COUNTRIES = 40

/** The column's sections, in order: Sort first, then the Facets. */
export const FILTER_SECTIONS: { kind: FilterRow['kind']; title: string }[] = [
  { kind: 'sort', title: 'SORT BY' },
  { kind: 'countries', title: 'COUNTRY' },
  { kind: 'tags', title: 'TAGS' },
  { kind: 'codecs', title: 'CODEC' },
  { kind: 'languages', title: 'LANGUAGE' },
  { kind: 'bitrates', title: 'BITRATE' },
]

/** Tags the column lists from the whole directory (its most used, biggest first). */

/**
 * Every row of the column in display order: the sort options, then each Facet's values. With `directory` (the whole directory's
 * country list) the COUNTRY section lists countries from it, biggest first, with directory counts, and the `selected` codes on
 * top: so a picked country never hides the others. Without it, the countries in the results. TAGS is our own list
 * (search/genreList.ts) in its order, with the directory's counts from `tagDirectory`, the picked ones (`selectedTags`) on
 * top: not the directory's most used tags, which are mostly places. Pure.
 */
export function filterRowsOf(
  f: Facets,
  directory: readonly VocabEntry[] = [],
  selected: readonly string[] = [],
  tagDirectory: readonly VocabEntry[] = [],
  selectedTags: readonly string[] = [],
): FilterRow[] {
  const out: FilterRow[] = PANEL_SORTS.map((s) => ({ kind: 'sort' as const, value: s.key, label: s.label }))
  for (const s of FILTER_SECTIONS) {
    if (s.kind === 'sort') continue
    if (s.kind === 'countries' && directory.length > 0) {
      const sel = new Set(selected.map((c) => c.toUpperCase()))
      const byCode = new Map(directory.map((c) => [c.value.toUpperCase(), c]))
      for (const code of sel) {
        const c = byCode.get(code)
        out.push({ kind: 'countries', value: code, label: c?.label ?? code, count: c?.count })
      }
      const rest = directory.filter((c) => !sel.has(c.value.toUpperCase())).sort((a, b) => b.count - a.count)
      for (const c of rest.slice(0, DIRECTORY_COUNTRIES)) out.push({ kind: 'countries', value: c.value.toUpperCase(), label: c.label, count: c.count })
      continue
    }
    if (s.kind === 'tags') {
      // One row per genre (its spellings merged, the counts summed): "hip hop 771", not three rows of a third each.
      const genres = genresOf(tagDirectory).entries
      const byKey = new Map(genres.map((g) => [genreKey(g.value), g]))
      const sel = new Map<string, string>()
      for (const t of selectedTags) if (!sel.has(genreKey(t))) sel.set(genreKey(t), t)
      for (const [k, t] of sel) {
        const g = byKey.get(k)
        out.push({ kind: 'tags', value: g?.value ?? t, label: g?.label ?? t, count: g?.count })
      }
      // Before the directory has loaded, the count is how many of the loaded results carry the genre.
      const inResults = new Map<string, number>()
      for (const b of f.tags ?? []) inResults.set(genreKey(b.value), (inResults.get(genreKey(b.value)) ?? 0) + b.count)
      for (const t of GENRE_LIST) {
        const k = genreKey(t)
        if (sel.has(k)) continue
        out.push({ kind: 'tags', value: t, label: t, count: byKey.get(k)?.count ?? inResults.get(k) })
      }
      continue
    }
    for (const b of f[s.kind] ?? []) out.push({ kind: s.kind, value: b.value, label: b.label, count: b.count })
  }
  return out
}

/**
 * The filter sections that are open. TAGS starts open; SORT BY, COUNTRY, CODEC, LANGUAGE and BITRATE start collapsed (their
 * headers say what is picked, SORT BY the order in use) and open with a click or tap on the header (user, 2026-12-21). For
 * the session only.
 */
export const DEFAULT_OPEN_SECTIONS: ReadonlySet<FilterRow['kind']> = new Set(['tags'])
export const openFilterSections = signal<ReadonlySet<FilterRow['kind']>>(DEFAULT_OPEN_SECTIONS)

export function toggleFilterSection(kind: FilterRow['kind']): void {
  const next = new Set(openFilterSections.peek())
  if (next.has(kind)) next.delete(kind)
  else next.add(kind)
  openFilterSections.value = next
}

/** The value of a section's header row: j/k reach it like any row, Enter (or a click) opens or closes the section. */
export const SECTION_HEAD = '\u0000head'

export const isSectionHead = (r: FilterRow): boolean => r.value === SECTION_HEAD

/** The value of the "More" row: it shows or hides the sections few people need (codec, language, bitrate). */
export const MORE_HEAD = '\u0000more'
/** The sections under "More". */
export const MORE_KINDS: ReadonlySet<FilterRow['kind']> = new Set(['codecs', 'languages', 'bitrates'])
export const isMoreHead = (r: FilterRow): boolean => r.value === MORE_HEAD

/** "More" is open: codec, language and bitrate show. Closed by default, for the session. */
export const moreFilters = signal(false)

/** How many genres the open TAGS section lists before its "+ N more" row (the picked ones always show). */
export const TAGS_SHOWN = 10
/** The value of TAGS' last row: "+ N more" shows every genre, "fewer" goes back to the first ones. */
export const TAGS_MORE = '\u0000tagsmore'
export const isTagsMore = (r: FilterRow): boolean => r.value === TAGS_MORE
/** Every genre shows in TAGS, not only the first TAGS_SHOWN. Off by default, for the session. */
export const allTags = signal(false)

/**
 * What the column shows, and what j/k and Enter move over: for each section that has rows its header row and, while it is
 * open, its rows. Codec, language and bitrate sit under one "More" row, shown only with `more`. TAGS lists its first
 * `tagLimit` genres and a "+ N more" row, all of them with `allTags` (then a "fewer" row). Pure.
 */
export function visibleRows(rows: readonly FilterRow[], open: ReadonlySet<FilterRow['kind']>, more = false, allTags = false, tagLimit = TAGS_SHOWN): FilterRow[] {
  const out: FilterRow[] = []
  let last: FilterRow['kind'] | null = null
  let moreShown = false
  let tags = 0
  const endTags = () => {
    if (tags > tagLimit) out.push({ kind: 'tags', value: TAGS_MORE, label: allTags ? 'fewer' : `+ ${tags - tagLimit} more` })
    tags = 0
  }
  for (const r of rows) {
    if (MORE_KINDS.has(r.kind)) {
      if (!moreShown) {
        if (last === 'tags') endTags()
        moreShown = true
        out.push({ kind: r.kind, value: MORE_HEAD, label: 'MORE' })
      }
      if (!more) continue
    }
    if (r.kind !== last) {
      if (last === 'tags') endTags()
      last = r.kind
      out.push({ kind: r.kind, value: SECTION_HEAD, label: FILTER_SECTIONS.find((s) => s.kind === r.kind)?.title ?? r.kind })
    }
    if (!open.has(r.kind)) continue
    if (r.kind === 'tags' && ++tags > tagLimit && !allTags) continue
    out.push(r)
  }
  if (last === 'tags') endTags()
  return out
}

/**
 * Each row's count from `f`, the Stations the counts describe, or no count at all when there is nothing to count against
 * (user, 2026-12-19: without a search, "249 at 128–191" counted only the 500 loaded Stations, a lie). Tags match by genre. Pure.
 */
export function recount(rows: readonly FilterRow[], f: Facets | null, picked: (r: FilterRow) => boolean = () => false, hideNone = false): FilterRow[] {
  const out: FilterRow[] = []
  for (const r of rows) {
    if (r.kind === 'sort') {
      out.push(r)
      continue
    }
    if (!f) {
      const { count: _, ...rest } = r
      out.push(rest)
      continue
    }
    const same = r.kind === 'tags' ? (v: string) => genreKey(v) === genreKey(r.value) : (v: string) => v.toLowerCase() === r.value.toLowerCase()
    let n = 0
    for (const b of f[r.kind] ?? []) if (same(b.value)) n += b.count
    if (n > 0 || picked(r)) out.push({ ...r, count: n })
    // None among the Stations counted: zoomed in it is left out (Cyprus lists Cyprus); with a search it stays, with no count,
    // so a second country or genre can still be added.
    else if (!hideNone) {
      const { count: _, ...rest } = r
      out.push(rest)
    }
  }
  return out
}

let rowsSrc: unknown
let rowsCounted: unknown
let rowsDir: unknown
let rowsTags: unknown
let rowsQuery = ''
let rowsPartial = false
let rowsCache: FilterRow[] = []

/**
 * Every row (open sections or not), memoised. What the counts describe: the Stations in the map's view while the list shows
 * them (zoomed in: Cyprus counts Cyprus), else a search's results; with neither, no counts. A search with pages still to load
 * shows no counts: they would count only what loaded (user, 2026-12-22: #rock showed US 63, and picking US found 458).
 */
export function allFilterRows(): FilterRow[] {
  const r = results.value
  const counted = listIsInView.value ? inViewList.value : searchActive.value ? r : null
  const dir = vocab.value.countries
  const tags = vocab.value.tags
  const q = search.value.query
  // Pages left to load, or still loading: the list on screen is the old search's (or only part of this one), so no counts.
  const partial = !listIsInView.value && counted !== null && (canLoadMore.value || search.value.status === 'loading')
  if (r !== rowsSrc || counted !== rowsCounted || dir !== rowsDir || tags !== rowsTags || q !== rowsQuery || partial !== rowsPartial) {
    rowsPartial = partial
    rowsSrc = r
    rowsCounted = counted
    rowsDir = dir
    rowsTags = tags
    rowsQuery = q
    const pq = parseQuery(q)
    const f = computeFacets(counted ?? r)
    rowsCache = recount(filterRowsOf(f, dir, pq.countrycodes, tags, pq.tags), counted && !partial ? f : null, (row) => row.kind !== 'sort' && activeFacet(pq, row.kind, row.value), listIsInView.value)
  }
  return rowsCache
}

/** The rows the column shows (sort plus the open sections). */
export function filterRows(): FilterRow[] {
  const picked = new Set(parseQuery(search.value.query).tags.map(genreKey)).size
  return visibleRows(allFilterRows(), openFilterSections.value, moreFilters.value, allTags.value, Math.max(TAGS_SHOWN, picked))
}

/** The sort a query uses, as the column shows it: its first sort key, or votes (the default) when it names none. Pure. */
export function activeSort(query: string): string {
  return parseQuery(query).sort[0]?.key ?? 'votes'
}

/**
 * The query with `sort:<key>` as its order. Picking the order that is already on changes nothing (an option row, not a toggle),
 * and votes, the default, needs no token. Other tokens keep their order. Pure.
 */
export function applySort(query: string, key: string): string {
  if (activeSort(query) === key && parseQuery(query).sort.length <= 1) return query
  const toks = tokenize(query)
  const isSort = (t: { raw: string; text: string }) => !t.raw.startsWith('"') && /^sort:/i.test(t.text)
  const rest = toks.filter((t) => !isSort(t)).map((t) => t.raw)
  return (key === 'votes' ? rest : [...rest, `sort:${key}`]).join(' ')
}

export function applyFilterRow(row: FilterRow): void {
  if (isMoreHead(row)) return void (moreFilters.value = !moreFilters.peek())
  if (isTagsMore(row)) return void (allTags.value = !allTags.peek())
  if (isSectionHead(row)) return toggleFilterSection(row.kind)
  if (row.kind === 'sort') {
    const q = search.value.query
    const next = applySort(q, row.value)
    if (next !== q) void runSearch(next)
  } else void runSearch(applyFacet(search.value.query, row.kind, row.value))
}
