// Library page: Favorites, Recent and Songs (spec §17, §20). Its sub-tabs switch with `[` and `]` (spec §27).
import type { KeyInput, TabModule } from '../core/types'
import { registerSubTabs } from '../ui/subtabs'
import { LibraryView, openLibraryFind, setFilter } from './LibraryView'
import { settings } from '../core/store'
import { libraryFilters, shownFilter, watchSongsTab, type LibraryFilter } from './state'
import { initSongLog } from './songlog'
import { initRecent } from './recent'
import { songsOnKey } from './SongsView'

export { libraryFilter, libraryList, defaultFilter, defaultPage, stepFilter, libraryFilters, LIBRARY_FILTERS } from './state'
export type { LibraryFilter } from './state'
export { setFilter }
export { songLog, songsAt, songText, songLine, clearSongLog, confirmClearSongLog, exportSongs } from './songlog'
export type { SongEntry } from './songlog'

registerSubTabs('library', {
  ids: () => libraryFilters(settings.peek().trackLog, settings.peek().recentOn).map((f) => f.id),
  active: () => shownFilter.peek(),
  set: (id) => setFilter(id as LibraryFilter),
})

/** Boot: the Song log (load, prune, capture), Recent's keep time, and the fall back from a tab that is switched off. */
export function initLibrary(): () => void {
  const a = initSongLog()
  const b = watchSongsTab()
  const c = initRecent()
  return () => {
    a()
    b()
    c()
  }
}

/**
 * `/` in the Library: filter this list, instead of leaving for the search on Discover. Any layout: a key press means a
 * keyboard, and a narrow desktop window has the phone layout (user, 2026-12-21).
 */
function onKey(k: KeyInput): boolean {
  if (k.key === '/' && !k.ctrl && !k.alt && !k.meta) {
    openLibraryFind()
    return true
  }
  // Songs lists songs, not Stations: its own cursor keys, and Enter copies instead of playing.
  if (shownFilter.peek() === 'tracks') return songsOnKey(k)
  return false
}

export const libraryTab: TabModule = { id: 'library', label: 'LIBRARY', View: LibraryView, onKey }
