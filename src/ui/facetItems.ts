// Facet rows for the current results (pure helpers). Discover renders them in the filter column while searching (spec §27).
import { results, search } from '../core/store'
import type { FacetKind, Facets } from '../core/types'
import { SORT_KEYS, applyFacet, computeFacets, parseQuery, runSearch, tokenize } from '../search'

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

/** The column's sections, in order: Sort first, then the Facets. */
export const FILTER_SECTIONS: { kind: FilterRow['kind']; title: string }[] = [
  { kind: 'sort', title: 'SORT' },
  { kind: 'countries', title: 'COUNTRY' },
  { kind: 'tags', title: 'TAGS' },
  { kind: 'codecs', title: 'CODEC' },
  { kind: 'languages', title: 'LANGUAGE' },
  { kind: 'bitrates', title: 'BITRATE' },
]

/** Every row of the column in display order: the sort keys, then each Facet's values (no cap beyond the Facet's own). Pure. */
export function filterRowsOf(f: Facets): FilterRow[] {
  const out: FilterRow[] = SORT_KEYS.map((k) => ({ kind: 'sort' as const, value: k, label: k }))
  for (const s of FILTER_SECTIONS) {
    if (s.kind === 'sort') continue
    for (const b of f[s.kind] ?? []) out.push({ kind: s.kind, value: b.value, label: b.label, count: b.count })
  }
  return out
}

let rowsSrc: unknown
let rowsCache: FilterRow[] = []

/** The column's rows for the current results, memoised on the results array. */
export function filterRows(): FilterRow[] {
  const r = results.value
  if (r !== rowsSrc) {
    rowsSrc = r
    rowsCache = filterRowsOf(computeFacets(r))
  }
  return rowsCache
}

/** The query with `sort:<key>` set, or removed when it is already the first sort key. Other tokens keep their order. Pure. */
export function applySort(query: string, key: string): string {
  const toks = tokenize(query)
  const isSort = (t: { raw: string; text: string }) => !t.raw.startsWith('"') && /^sort:/i.test(t.text)
  const on = parseQuery(query).sort[0]?.key === key
  const rest = toks.filter((t) => !isSort(t)).map((t) => t.raw)
  return (on ? rest : [...rest, `sort:${key}`]).join(' ')
}

export function applyFilterRow(row: FilterRow): void {
  if (row.kind === 'sort') void runSearch(applySort(search.value.query, row.value))
  else void runSearch(applyFacet(search.value.query, row.kind, row.value))
}
