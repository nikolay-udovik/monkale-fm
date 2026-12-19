// Discover page: search + zoomable map; the filter column while searching. Spec §16, §27.
import { getCursor, setCursor, settings } from '../core/store'
import type { KeyInput, TabModule } from '../core/types'
import { clamp } from '../core/util'
import { chatPanelsOn, joinStation, roomOnKey } from '../social'
import { clampIndex } from '../ui/virtual'
import { applyFilterRow, filterRows } from '../ui/facetItems'
import { registerSubTabs } from '../ui/subtabs'
import { facetCursor } from '../ui/state'
import { DiscoverView } from './DiscoverView'
import { nextRegion } from './logic'
import { feelLucky } from './lucky'
import {
  discoverRegion,
  liveChatOn,
  liveGroups,
  discoverView,
  type DiscoverViewId,
  liveNowOn,
  showPlayingOnMap,
  filterColumn,
  refreshLive,
  searching,
  selectedLiveGroup,
  panFraction,
  playOnMap,
  resetView,
  setRegion,
  setDiscoverView,
  stepMapSelection,
  showFilters,
  zoomBy,
} from './map/state'

export { gotoPlace, mapOpen, searching, setSearching, leaveSearching, onUserSearch } from './map/state'
export { feelLucky, luckyBusy } from './lucky'
export { runUserSearch, saveCurrentSearch, unsaveNamedSearch, runSavedSearch } from './searches'
export { discoverView, liveNowList, liveGroups, setDiscoverView, toggleDiscoverView, refreshLive } from './map/state'
export { DiscoverView }

/**
 * The focused map. Arrows pan (h and l too), `+`/`-` and the wheel zoom, `j`/`k` step through the Stations in view (the
 * selection shows on the map and in the list), `Enter` plays, `0` resets. This runs before the global bindings, so `+`/`-`
 * are zoom here and volume elsewhere.
 */
function mapKey(k: KeyInput): boolean {
  if (k.ctrl) return false
  const n = Math.max(1, Math.min(4, k.count || 1))
  switch (k.key) {
    case '+':
    case '=':
    case 'z':
      zoomBy(Math.pow(2, n))
      return true
    case '-':
    case 'Z':
      zoomBy(Math.pow(0.5, n))
      return true
    case 'h':
    case 'ArrowLeft':
      panFraction(-0.2 * n, 0)
      return true
    case 'l':
    case 'ArrowRight':
      panFraction(0.2 * n, 0)
      return true
    case 'ArrowUp':
      panFraction(0, -0.2 * n)
      return true
    case 'ArrowDown':
      panFraction(0, 0.2 * n)
      return true
    case 'j':
    case 'k': {
      const dir = k.key === 'j' ? 1 : -1
      if (liveNowOn.peek()) {
        // The Live view's rows are not the Stations in view: j/k walk the Live list.
        const len = liveGroups.peek().length
        if (len) setCursor('discover', clampIndex(getCursor('discover') + dir * n, len))
      } else for (let i = 0; i < n; i++) stepMapSelection(dir)
      return true
    }
    case 'H':
      panFraction(-0.6, 0)
      return true
    case 'K':
      panFraction(0, -0.6)
      return true
    case 'J':
      panFraction(0, 0.6)
      return true
    case '0':
      resetView()
      return true
    case 's':
      setRegion('list') // the Stations in view (the Live list while Live)
      return true
    case 'i':
      return liveNowOn.peek() && liveChatOn.peek() ? chatKey(k) : false
    case 'Enter': {
      const g = liveNowOn.peek() ? selectedLiveGroup.peek() : null
      if (g) void joinStation(g.stationUuid, g.stationName)
      else playOnMap()
      return true
    }
  }
  return false
}

/** The filter column has the keys: `j`/`k` move, Enter or Space toggles the row's token, `g`/`G` jump. */
/** Rows one screen of the filter column holds (PgUp/PgDn, Ctrl-u/Ctrl-d), from its height on screen; 10 when not measurable. */
function filterPage(): number {
  const col = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.dc-fcol') : null
  const row = col?.querySelector<HTMLElement>('.dc-frow')
  if (!col || !row || !row.offsetHeight || !col.clientHeight) return 10
  return Math.max(1, Math.floor(col.clientHeight / row.offsetHeight) - 1)
}

function filterKey(k: KeyInput): boolean {
  const n = filterRows().length
  if (n === 0) return false
  const cur = clamp(facetCursor.value, 0, n - 1)
  // A page of the filter column: the same keys that page the Stations list, here they move the filter cursor.
  const page = k.key === 'PageDown' || (k.ctrl && k.key === 'd') ? 1 : k.key === 'PageUp' || (k.ctrl && k.key === 'u') ? -1 : 0
  if (page) {
    facetCursor.value = clamp(cur + page * filterPage(), 0, n - 1)
    return true
  }
  if (k.ctrl) return false
  const step = Math.max(1, k.count || 1)
  switch (k.key) {
    case 'k':
    case 'ArrowUp':
      facetCursor.value = clamp(cur - step, 0, n - 1)
      return true
    case 'j':
    case 'ArrowDown':
      facetCursor.value = clamp(cur + step, 0, n - 1)
      return true
    case 'g':
    case 'Home':
      facetCursor.value = 0
      return true
    case 'G':
    case 'End':
      facetCursor.value = n - 1
      return true
    case 'Enter':
    case ' ':
      applyFilterRow(filterRows()[cur]!)
      return true
  }
  return false
}

/**
 * List keys. The shell handles j/k, Enter and a for whatever list is showing (the search results, or the Stations in the
 * map rectangle while the map is zoomed in: both are `discoverList`). `0` resets the map, which brings the results back.
 */
function listKey(k: KeyInput): boolean {
  if (k.key === '0' && !k.ctrl) {
    resetView()
    return true
  }
  return false
}

/** Live list: Enter Joins the selected Station. `a`/`d` do nothing (a Favorite needs a Station you have played). */
function liveListKey(k: KeyInput): boolean {
  if (k.ctrl) return false
  const groups = liveGroups.peek()
  switch (k.key) {
    case 'Enter': {
      const g = groups[clampIndex(getCursor('discover'), groups.length)]
      if (g) void joinStation(g.stationUuid, g.stationName)
      return true
    }
    case 'i':
      return liveChatOn.peek() ? chatKey(k) : false // desktop: the chat is always on screen
    case 'a':
    case 'A':
    case 'd':
      return true
  }
  return false
}

/** Chat region (Live view): `j`/`k` pick a message, `G` follows the newest, `i` writes, `x` mutes, Enter Joins the Station. */
function chatKey(k: KeyInput): boolean {
  if (k.ctrl) return false
  const g = selectedLiveGroup.peek()
  if (k.key === 'Enter') {
    if (g) void joinStation(g.stationUuid, g.stationName)
    return true
  }
  if (g && roomOnKey(k, { uuid: g.stationUuid, name: g.stationName })) return true
  return ['j', 'k', 'ArrowDown', 'ArrowUp'].includes(k.key) // an empty chat keeps them: they do not move the Station list
}

function onKey(k: KeyInput): boolean {
  if (k.alt || k.meta) return false
  let region = discoverRegion.value
  // `r` in Live asks the relays for Presence again. Everywhere else it still refreshes the last search (the global key).
  if (k.key === 'r' && !k.ctrl && region !== 'query' && liveNowOn.value) {
    refreshLive()
    return true
  }
  if (region === 'chat' && !chatPanelsOn.peek()) setRegion((region = 'list')) // the chat was hidden while it had the keys
  if (region === 'query') return false // the input handles its own keys
  // `L`: I'm feeling lucky, from any pane (the Live view too: it switches to Search, where the map follows the pick).
  if (k.key === 'L' && !k.ctrl) {
    void feelLucky()
    return true
  }
  // `P`: the Station that plays, on the map (Search view; Live has its own map that follows the selected row).
  if (k.key === 'P' && !k.ctrl && !liveNowOn.value) {
    showPlayingOnMap()
    return true
  }
  if (k.key === 'Tab') {
    setRegion(nextRegion(region, k.shift, liveNowOn.value, searching.value, chatPanelsOn.value, filterColumn.peek()))
    return true
  }
  // → from the Stations list to the filters (they take the map's place if it was showing), ← back to the list. The map keeps the
  // arrows for panning.
  // Three columns (Filters | Stations | Map): ← and → switch between the filters and the list, never to the map, which would
  // take the arrows for panning and leave no way back by arrow (user, 2026-12-19). Tab reaches the map.
  if (!k.ctrl && !liveNowOn.value && filterColumn.peek() && (k.key === 'ArrowLeft' || k.key === 'ArrowRight')) {
    if (region === 'list') return setRegion('filters'), true
    if (region === 'filters') return setRegion('list'), true
  }
  if (!k.ctrl && !liveNowOn.value && region === 'list' && k.key === 'ArrowRight') {
    showFilters()
    return true
  }
  if (!k.ctrl && region === 'filters' && k.key === 'ArrowLeft') {
    setRegion('list')
    return true
  }
  // `f`: the right pane's Filters tab (the map's other tab). Only there, never back: `m` is the map. On Discover it takes the
  // place of full screen.
  if (k.key === 'f' && !k.ctrl && !liveNowOn.value) {
    showFilters()
    return true
  }
  switch (region) {
    case 'map':
      return mapKey(k)
    case 'filters':
      return filterKey(k)
    case 'chat':
      return chatKey(k)
    default:
      return liveNowOn.value ? liveListKey(k) : listKey(k)
  }
}

registerSubTabs('discover', {
  ids: () => (settings.peek().socialEnabled ? ['search', 'live'] : []),
  active: () => discoverView.peek(),
  set: (id) => {
    setDiscoverView(id as DiscoverViewId)
    setRegion('list')
  },
})

export const discoverTab: TabModule = {
  id: 'discover',
  label: 'DISCOVER',
  View: DiscoverView,
  onKey,
}

