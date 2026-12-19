// Library state: which filter is on, and the Station list each filter gives. Library is for saved and history only
// (spec §20); what other Listeners play lives in Discover's Live view. Songs is the Song log (songlog.ts): it lists songs,
// not Stations, and shows only while the log is on.
import { computed, effect, signal } from '@preact/signals'
import { favorites, history, settings } from '../core/store'
import type { FavoriteEntry, HistoryEntry, Station } from '../core/types'
import { songLog, songLine, type SongEntry } from './songlog'

export type LibraryFilter = 'favorites' | 'recent' | 'tracks'

export const LIBRARY_FILTERS: readonly { id: LibraryFilter; glyph: string; label: string }[] = [
  { id: 'favorites', glyph: '★', label: 'Favorites' },
  { id: 'recent', glyph: '⟲', label: 'Recent' },
  { id: 'tracks', glyph: '♪', label: 'Songs' },
]

/** The filters shown now: Recent only while Recent Stations is on, Songs only while the Song log is on. */
export function libraryFilters(trackLog = settings.value.trackLog, recentOn = settings.value.recentOn): typeof LIBRARY_FILTERS {
  return LIBRARY_FILTERS.filter((f) => (f.id !== 'tracks' || trackLog) && (f.id !== 'recent' || recentOn))
}

/** Next or previous filter among those shown, wrapping. */
export function stepFilter(cur: LibraryFilter, dir: 1 | -1, trackLog = settings.peek().trackLog, recentOn = settings.peek().recentOn): LibraryFilter {
  const list = libraryFilters(trackLog, recentOn)
  const i = Math.max(0, list.findIndex((f) => f.id === cur))
  return list[(i + dir + list.length) % list.length]!.id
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

/** A filter whose switch is off (Songs: the Song log; Recent: Recent Stations). */
function filterOff(f: LibraryFilter, s: { trackLog: boolean; recentOn: boolean }): boolean {
  return (f === 'tracks' && !s.trackLog) || (f === 'recent' && !s.recentOn)
}

/** The filter in effect: a tab that is switched off falls back to Favorites. */
export const shownFilter = computed<LibraryFilter>(() => (filterOff(libraryFilter.value, settings.value) ? 'favorites' : libraryFilter.value))

/** Turning the Song log (or Recent Stations) off while its tab is open goes back to Favorites. */
export function watchSongsTab(): () => void {
  return effect(() => {
    if (filterOff(libraryFilter.peek(), settings.value)) libraryFilter.value = 'favorites'
  })
}

/** The Stations a filter lists. Songs lists songs, not Stations: none. */
export function filterStations(filter: LibraryFilter, favs: readonly FavoriteEntry[], hist: readonly HistoryEntry[]): Station[] {
  return filter === 'favorites' ? favs.map((f) => f.station) : filter === 'recent' ? hist.map((h) => h.station) : []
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
export const libraryAll = computed<Station[]>(() => filterStations(shownFilter.value, favorites.value, history.value))

/** The songs whose line or Station contain every word of `q`, case and accents aside, in their order. Pure. */
export function matchSongs(list: readonly SongEntry[], q: string): SongEntry[] {
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const words = fold(q).split(/\s+/).filter(Boolean)
  if (words.length === 0) return list.slice()
  return list.filter((e) => {
    const hay = fold(`${songLine(e)} ${e.title} ${e.station}`)
    return words.every((w) => hay.includes(w))
  })
}

/** The Songs tab shows (and exports) only the liked songs. */
export const likedOnly = signal(false)

/** The Song log, only the liked songs when `likedOnly`, narrowed by the typed text, newest first. The Songs tab's cursor walks this list. */
export const librarySongs = computed<SongEntry[]>(() => matchSongs(likedOnly.value ? songLog.value.filter((e) => e.liked) : songLog.value, libraryQuery.value))

/** The Stations of the current filter, narrowed by the typed text, in row order. The shell's cursor keys walk this list. */
export const libraryList = computed<Station[]>(() => matchStations(libraryAll.value, libraryQuery.value))
