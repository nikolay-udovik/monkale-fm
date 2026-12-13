// Library state: which filter is on, and the Station list each filter gives. Library is for saved and history only
// (spec §20); what other Listeners play lives in Discover's Live view.
import { computed, signal } from '@preact/signals'
import { favorites, history } from '../core/store'
import type { FavoriteEntry, HistoryEntry, Station } from '../core/types'

export type LibraryFilter = 'favorites' | 'recent'

export const LIBRARY_FILTERS: readonly { id: LibraryFilter; glyph: string; label: string }[] = [
  { id: 'favorites', glyph: '♥', label: 'Favorites' },
  { id: 'recent', glyph: '⟲', label: 'Recent' },
]

/** Next or previous filter, wrapping. */
export function stepFilter(cur: LibraryFilter, dir: 1 | -1): LibraryFilter {
  const i = LIBRARY_FILTERS.findIndex((f) => f.id === cur)
  return LIBRARY_FILTERS[(i + dir + LIBRARY_FILTERS.length) % LIBRARY_FILTERS.length]!.id
}

/** The filter the Library opens on: Favorites when there are any, else Recent. */
export function defaultFilter(nFavorites: number, nHistory: number): LibraryFilter {
  return nFavorites > 0 || nHistory === 0 ? 'favorites' : 'recent'
}

/** The page the app opens on: Library when there are Favorites or History, otherwise Discover. */
export function defaultPage(nFavorites: number, nHistory: number): 'library' | 'discover' {
  return nFavorites > 0 || nHistory > 0 ? 'library' : 'discover'
}

export const libraryFilter = signal<LibraryFilter>('favorites')

/** The Stations a filter lists. */
export function filterStations(filter: LibraryFilter, favs: readonly FavoriteEntry[], hist: readonly HistoryEntry[]): Station[] {
  return filter === 'favorites' ? favs.map((f) => f.station) : hist.map((h) => h.station)
}

/** Desktop: the text typed after `/` in the Library. It narrows the list shown; empty shows all. */
export const libraryQuery = signal('')
/** Desktop: the Library's filter box is open (after `/`, or while it holds text). */
export const libraryFindOpen = signal(false)

/**
 * The Stations whose name, tags, country (name or code) or language contain every word of `q`, case and accents aside, in
 * their order. Empty `q`: all of them. Pure.
 */
export function matchStations(list: readonly Station[], q: string): Station[] {
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const words = fold(q).split(/\s+/).filter(Boolean)
  if (words.length === 0) return list.slice()
  return list.filter((st) => {
    const hay = fold([st.name, st.tags.join(' '), st.country ?? '', st.countrycode ?? '', st.language ?? ''].join(' '))
    return words.every((w) => hay.includes(w))
  })
}

/** All the Stations of the current filter, unnarrowed (for the "n of m" count). */
export const libraryAll = computed<Station[]>(() => filterStations(libraryFilter.value, favorites.value, history.value))

/** The Stations of the current filter, narrowed by the typed text, in row order. The shell's cursor keys walk this list. */
export const libraryList = computed<Station[]>(() => matchStations(libraryAll.value, libraryQuery.value))
