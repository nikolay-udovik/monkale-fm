// Shared actions: what keys and commands do. No DOM key handling here.
import {
  activeTab,
  favorites,
  getCursor,
  isFavorite,
  nowPlaying,
  setCursor,
  setStatus,
  settings,
} from '../core/store'
import type { Station, TabId } from '../core/types'
import { stripUrlSecrets } from '../core/sanitize'
import { buildCopyText } from '../core/build'
import { TAB_IDS } from '../core/types'
import { playStation, setVolume } from '../audio'
import { discoverList, discoverRegion, leaveSearching, searching, setDiscoverView, setRegion, type Region } from '../discover/map/state'
import { libraryFilter, libraryList } from '../library/state'
import { stepVolumeValue } from '../audio/volume'
import { clampIndex } from './virtual'
import { focusQuery, settingsFocus, settingsSection, viewRows, normalizeSettingsSection, type SettingsSectionId } from './state'

/** Tabs that show a Station list the cursor walks. */
export const LIST_TABS: readonly TabId[] = ['library', 'discover']

export function isListTab(t: TabId): boolean {
  return LIST_TABS.includes(t)
}

export function tabList(tab: TabId): Station[] {
  switch (tab) {
    case 'library':
      return libraryList.value
    case 'discover':
      return discoverList.value
    default:
      return []
  }
}

export function queueSourceFor(tab: TabId): 'favorites' | 'search' | 'history' | 'other' {
  if (tab === 'library') return libraryFilter.peek() === 'recent' ? 'history' : 'favorites'
  return tab === 'discover' ? 'search' : 'other'
}

export function cursorIndex(tab: TabId): number {
  return clampIndex(getCursor(tab), tabList(tab).length)
}

/** The Station under the cursor in the active list tab. */
export function selectedStation(): Station | null {
  const tab = activeTab.value
  if (!isListTab(tab)) return null
  const list = tabList(tab)
  return list[cursorIndex(tab)] ?? null
}

/** Selected Station, else the playing one. */
export function targetStation(): Station | null {
  return selectedStation() ?? nowPlaying.value.station
}

export function moveCursor(delta: number): void {
  const tab = activeTab.value
  const n = tabList(tab).length
  if (n === 0) return
  setCursor(tab, clampIndex(getCursor(tab) + delta, n))
}

export function cursorTo(where: 'top' | 'bottom'): void {
  const tab = activeTab.value
  const n = tabList(tab).length
  if (n === 0) return
  setCursor(tab, where === 'top' ? 0 : n - 1)
}

export function halfPage(dir: 1 | -1, count = 1): void {
  moveCursor(dir * Math.max(1, Math.floor(viewRows.value / 2)) * count)
}

export function gotoTab(tab: TabId): void {
  activeTab.value = tab
}

/** Jump to Discover and ask it to focus its query input (key `/`). */
export function focusDiscoverQuery(): void {
  gotoTab('discover')
  setDiscoverView('search')
  // Set the focus region itself, not only the bump: when the search bar mounts now (from another page or from Live)
  // it reads queryFocus on mount, so one `/` is enough (bug: it took two).
  setRegion('query')
  focusQuery.value++
}

/** Open Settings on one section and enter it (`:log`). */
export function openSettingsSection(id: SettingsSectionId | string): void {
  settingsSection.value = normalizeSettingsSection(id)
  settingsFocus.value = 'section'
  gotoTab('settings')
}

/** Where `m` came from, so pressing it again goes back there. */
let mapReturn: { page: TabId; region: Region } | null = null

/**
 * `m`: from any page, go to Discover and give the map the keys (Search or Live view alike). With the map already
 * focused it goes back: to the pane it came from, or to the page it came from.
 */
export function toggleMapFocus(): void {
  if (activeTab.peek() === 'discover' && discoverRegion.peek() === 'map') {
    const back = mapReturn
    mapReturn = null
    if (back && back.page !== 'discover') gotoTab(back.page)
    setRegion(back && back.page === 'discover' ? back.region : 'list')
    return
  }
  const from = activeTab.peek()
  const region = discoverRegion.peek()
  mapReturn = { page: from, region: from === 'discover' && region !== 'query' ? region : 'list' }
  gotoTab('discover')
  setRegion('map')
}

/**
 * `s`: focus the STATIONS list. On Library that is the page's own list; on Discover it is the list pane (Search or Live), from
 * the map, the chat or the filter column; from any other page it jumps to Discover's list, like `m` jumps to the map.
 */
export function focusStationList(): void {
  if (activeTab.peek() === 'library') return
  gotoTab('discover')
  setRegion('list')
}

/** Open, close (or flip) the Discover filter column (`:facets`). Opening gives it the keys; closing brings the map back. */
export function setFacets(open?: boolean): void {
  const next = open ?? !searching.peek()
  gotoTab('discover')
  setDiscoverView('search')
  if (next) setRegion('filters')
  else leaveSearching()
  setStatus(`Filters ${next ? 'shown' : 'hidden'}`)
}

export function gotoTabIndex(n: number): void {
  const t = TAB_IDS[n - 1]
  if (t) gotoTab(t)
}

export function stepTab(dir: 1 | -1): void {
  const i = TAB_IDS.indexOf(activeTab.value)
  gotoTab(TAB_IDS[(i + dir + TAB_IDS.length) % TAB_IDS.length])
}

/** Play the selected Station with the active list as the queue. */
export function playSelected(): void {
  const tab = activeTab.value
  const list = tabList(tab)
  if (list.length === 0) return
  playIndex(tab, cursorIndex(tab))
}

export function playIndex(tab: TabId, index: number): void {
  const list = tabList(tab)
  const st = list[index]
  if (!st) return
  void playStation(st, { source: queueSourceFor(tab), list, index })
}

export function addFavorite(st: Station): boolean {
  if (isFavorite(st.uuid)) return false
  favorites.value = [{ station: st, addedAt: Date.now() }, ...favorites.value]
  return true
}

export function removeFavorite(uuid: string): boolean {
  if (!isFavorite(uuid)) return false
  favorites.value = favorites.value.filter((f) => f.station.uuid !== uuid)
  const n = favorites.value.length
  if (libraryFilter.peek() === 'favorites' && getCursor('library') >= n) setCursor('library', Math.max(0, n - 1))
  return true
}

export function toggleFavorite(st: Station | null): void {
  if (!st) return setStatus('No Station selected', 'warn')
  if (addFavorite(st)) setStatus(`★ added ${st.name}`, 'ok')
  else {
    removeFavorite(st.uuid)
    setStatus(`removed ${st.name} from Favorites`, 'info')
  }
}

export function addPlaying(): void {
  const st = nowPlaying.value.station
  if (!st) return setStatus('Nothing playing', 'warn')
  if (addFavorite(st)) setStatus(`★ added ${st.name}`, 'ok')
  else setStatus('Already in Favorites', 'info')
}

export function removeSelected(): void {
  const st = targetStation()
  if (!st) return setStatus('No Station selected', 'warn')
  if (removeFavorite(st.uuid)) setStatus(`removed ${st.name} from Favorites`, 'info')
  else setStatus('Not in Favorites', 'warn')
}

/** Move the volume by `delta` (0..1). Also unmutes, and says `vol 60%` in the status line. */
export function stepVolume(delta: number): void {
  setVolume(stepVolumeValue(settings.peek().volume, delta))
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      return ok
    } catch {
      return false
    }
  }
}

/** Copy `monkale-fm build <commit> (<date>)` (for a bug report) and say so in the status line. */
export async function copyBuild(): Promise<void> {
  const text = buildCopyText()
  const ok = await copyText(text)
  setStatus(ok ? `copied: ${text}` : 'could not copy the build', ok ? 'ok' : 'warn')
}

/** Copy the stream URL of the selected (or playing) Station. */
export async function copyStationUrl(): Promise<void> {
  const st = targetStation()
  if (!st) return setStatus('No Station selected', 'warn')
  // A stream URL can carry a login or token (`?token=...`, `user:pass@`): those are never copied.
  const url = stripUrlSecrets(st.url)
  const ok = await copyText(url)
  setStatus(ok ? `copied ${url}${url !== st.url ? ' (query string and login removed)' : ''}` : 'copy failed', ok ? 'ok' : 'error')
}

/** The Station's homepage when it is an http(s) URL, else null. */
export function homepageUrl(st: Pick<Station, 'homepage'>): string | null {
  const url = st.homepage?.trim()
  return url && /^https?:\/\//i.test(url) ? url : null
}

export function openHomepageOf(st: Station): void {
  const url = homepageUrl(st)
  if (!url) return setStatus(`${st.name.trim()} has no homepage`, 'warn')
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function openHomepage(): void {
  const st = targetStation()
  if (!st) return setStatus('No Station selected', 'warn')
  openHomepageOf(st)
}
