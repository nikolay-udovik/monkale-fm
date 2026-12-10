// Library page: Favorites and Recent (spec §17, §20). Its sub-tabs switch with `[` and `]` (spec §27).
import type { TabModule } from '../core/types'
import { registerSubTabs } from '../ui/subtabs'
import { LibraryView, setFilter } from './LibraryView'
import { LIBRARY_FILTERS, libraryFilter, type LibraryFilter } from './state'

export { libraryFilter, libraryList, defaultFilter, defaultPage, stepFilter, LIBRARY_FILTERS } from './state'
export type { LibraryFilter } from './state'
export { setFilter }

registerSubTabs('library', {
  ids: () => LIBRARY_FILTERS.map((f) => f.id),
  active: () => libraryFilter.peek(),
  set: (id) => setFilter(id as LibraryFilter),
})

export const libraryTab: TabModule = { id: 'library', label: 'LIBRARY', View: LibraryView }
