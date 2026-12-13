// Library page: Favorites and Recent (spec §17, §20). Its sub-tabs switch with `[` and `]` (spec §27).
import type { TabModule } from '../core/types'
import { registerSubTabs } from '../ui/subtabs'
import { LibraryView, openLibraryFind, setFilter } from './LibraryView'
import { touch } from '../ui/mobile'
import { LIBRARY_FILTERS, libraryFilter, type LibraryFilter } from './state'

export { libraryFilter, libraryList, defaultFilter, defaultPage, stepFilter, LIBRARY_FILTERS } from './state'
export type { LibraryFilter } from './state'
export { setFilter }

registerSubTabs('library', {
  ids: () => LIBRARY_FILTERS.map((f) => f.id),
  active: () => libraryFilter.peek(),
  set: (id) => setFilter(id as LibraryFilter),
})

/** `/` in the Library (desktop): filter this list, instead of leaving for the search on Discover. */
function onKey(k: { key: string; ctrl: boolean; alt: boolean; meta: boolean }): boolean {
  if (k.key === '/' && !k.ctrl && !k.alt && !k.meta && !touch.peek()) {
    openLibraryFind()
    return true
  }
  return false
}

export const libraryTab: TabModule = { id: 'library', label: 'LIBRARY', View: LibraryView, onKey }
