// The context keys shown in the status line while the key labels are on (desktop): the keys that work for the current
// page and focused region. `keyGuide` and `fitGuide` are pure; `guideFocus` reads the signals. Spec §28.
import { activeTab, disclaimerOpen, helpOpen, mode, settings, vizFullscreen } from '../core/store'
import type { TabId } from '../core/types'
import { dataModal } from '../data'
import { chatPanelsOn } from '../social/panels'
import { filterColumn, liveChatOn, liveNowOn, discoverRegion, searching } from '../discover/map/state'
import { shareTarget } from '../share'
import { confirmRequest, consentRequest, countryPicker } from '../social/modals'
import { eqDrawerOpen } from '../station/state'
import { shownFilter } from '../library/state'
import { canLike } from '../library/songlog'
import { settingsFocus, settingsSection } from './state'

export type GuideFocus =
  | 'list'
  | 'live'
  | 'map'
  | 'search'
  | 'filters'
  | 'query'
  | 'panel'
  | 'eq'
  | 'chat'
  | 'room'
  | 'nav'
  | 'section'
  | 'log'
  | 'guide'
  | 'edit'
  | 'command'
  | 'help'
  | 'disclaimer'
  | 'modal'
  | 'fullscreen'
  | 'songs'

export interface GuideItem {
  /** One key or a few joined with `/`, e.g. `j/k`. */
  keys: string
  label: string
}

const g = (keys: string, label: string): GuideItem => ({ keys, label })

const GUIDES: Record<string, readonly GuideItem[]> = {
  // Discover
  'discover:list': [g('[ ]', 'tabs'), g('j/k', 'move'), g('Enter', 'play'), g('a', '★'), g('y', 'share'), g('/', 'search'), g('m', 'map'), g('f', 'filters'), g('→', 'filters'), g('L', 'lucky'), g('N', 'now playing')],
  'discover:search': [g('[ ]', 'tabs'), g('j/k', 'move'), g('Enter', 'play'), g('a', '★'), g('Tab', 'filters'), g('Esc', 'map'), g('L', 'lucky')],
  'discover:live': [g('[ ]', 'tabs'), g('j/k', 'move'), g('Enter', 'join'), g('r', 'refresh'), g('i', 'chat'), g('L', 'lucky'), g('y', 'share'), g('m', 'map')],
  'discover:room': [g('j/k', 'message'), g('i', 'write'), g('x', 'mute'), g('Enter', 'join'), g('Tab', 'next')],
  'discover:chat': [g('Enter', 'send'), g('Ctrl-e', 'emoji'), g('Esc', 'leave')],
  'discover:map': [g('←↑↓→', 'pan'), g('+/-', 'zoom'), g('j/k', 'step'), g('Enter', 'play'), g('0', 'reset'), g('P', 'playing'), g('L', 'lucky'), g('s', 'list'), g('f', 'filters')],
  'discover:filters': [g('j/k', 'move'), g('Enter', 'toggle'), g('←', 'list'), g('Tab', 'next'), g('s', 'list'), g('Esc', 'map'), g('f', 'close')],
  'discover:query': [g('Enter', 'search'), g('↑/↓', 'pick a row, Enter takes it'), g('Tab', 'add a filter'), g('Esc', 'map')],
  // Library
  'library:songs': [g('[ ]', 'tabs'), g('j/k', 'move'), g('Enter', 'copy'), g('l', '♥'), g('/', 'filter')],
  'library:list': [g('[ ]', 'tabs'), g('j/k', 'move'), g('Enter', 'play'), g('a/d', '★'), g('y', 'share'), g('/', 'filter'), g('m', 'map'), g('N', 'now playing')],
  // Station
  'station:panel': [g('a', '★'), g('l', '♥'), g('y', 'share'), g('u', 'vote'), g('R', 'record'), g('e', 'EQ'), g('v', 'viz'), g('c', 'auto'), g('D', 'default viz'), g('f', 'full screen'), g('m', 'map')],
  'station:eq': [g('h/l', 'band'), g('j/k', 'gain'), g('0', 'reset'), g('P', 'preset'), g('s', 'save as'), g('r/d', 'rename/delete'), g('x', 'export'), g('Esc', 'close')],
  'station:edit': [g('Enter', 'save'), g('Esc', 'leave')],
  'station:chat': [g('Enter', 'send'), g('Esc', 'leave')],
  // Settings
  'settings:nav': [g('j/k', 'section'), g('Enter', 'open')],
  'settings:section': [g('j/k', 'row'), g('h/l', 'change'), g('Enter', 'toggle'), g('x', 'remove'), g('Esc', 'close')],
  'settings:log': [g('j/k', 'scroll'), g('w', 'follow'), g('y', 'copy'), g('G', 'end'), g('Esc', 'close')],
  'settings:guide': [g('j/k', 'scroll'), g('PgDn/PgUp', 'page'), g('g/G', 'top/end'), g('Esc', 'close')],
  'settings:edit': [g('Enter', 'save'), g('Esc', 'leave')],
  // everywhere
  command: [g('Enter', 'run'), g('Tab', 'complete'), g('↑/↓', 'history'), g('Esc', 'cancel')],
  help: [g('Esc', 'close')],
  disclaimer: [g('Enter', 'accept')],
  modal: [g('Esc', 'close'), g('Tab', 'next'), g('Enter', 'press')],
  fullscreen: [g('v/V', 'mode'), g('c', 'auto'), g('D', 'default viz'), g('h', 'hide side'), g('i', 'chat'), g('a', '★'), g('l', '♥'), g('f', 'exit')],
}

/** The keys for a page and its focused region. An unknown pair falls back to the page's default region, so the result is never empty. */
export function keyGuide(page: TabId, focus: GuideFocus): GuideItem[] {
  const own = GUIDES[`${page}:${focus}`] ?? GUIDES[focus] ?? GUIDES[`${page}:${page === 'settings' ? 'nav' : page === 'station' ? 'panel' : 'list'}`] ?? []
  // The chat key (`i`) is not offered while the chat panels are hidden. Like (`l`): on Songs while the Song log is on,
  // elsewhere only while there is a song playing to like.
  const likes = page === 'library' && focus === 'songs' ? settings.value.trackLog : canLike.value
  const out = own.filter((it) => (chatPanelsOn.value || it.keys !== 'i') && (likes || it.keys !== 'l'))
  // Three columns (Filters | Stations | Map): ← and → switch between the list and the filters.
  if (page === 'discover' && filterColumn.value && focus === 'list') return out.map((it) => (it.keys === '→' ? g('←/→', 'filters') : it))
  if (page === 'discover' && filterColumn.value && focus === 'filters') return out.map((it) => (it.keys === '←' ? g('←/→', 'list') : it))
  return out
}

/** Width in character cells: the key in a bordered cell, a space, the label, and a ` · ` separator between items. */
export function guideCols(items: readonly GuideItem[]): number {
  return items.reduce((n, it, i) => n + it.keys.length + 2 + 1 + it.label.length + (i ? 3 : 0), 0)
}

/** Fit `items` into `cols` cells by dropping items from the end, keeping at least the first `keep`. */
export function fitGuide(items: readonly GuideItem[], cols: number, keep = 1): GuideItem[] {
  if (!(cols > 0)) return [...items]
  const out = [...items]
  while (out.length > keep && guideCols(out) > cols) out.pop()
  return out
}

/** The focused region now, from the page, the signals and the input mode. */
export function guideFocus(): { page: TabId; focus: GuideFocus } {
  const page = activeTab.value
  const m = mode.value
  let focus: GuideFocus
  if (m === 'command' || m === 'search') focus = 'command'
  else if (helpOpen.value) focus = 'help'
  else if (disclaimerOpen.value) focus = 'disclaimer'
  else if (dataModal.value !== null || shareTarget.value || consentRequest.value || confirmRequest.value || countryPicker.value) focus = 'modal'
  else if (vizFullscreen.value) focus = 'fullscreen'
  else if (page === 'discover') {
    const r = discoverRegion.value
    focus = liveChatOn.value && m === 'insert' ? 'chat' : r === 'chat' ? 'room' : r === 'list' && liveNowOn.value ? 'live' : r === 'list' && searching.value ? 'search' : r
  } else if (page === 'station') focus = m === 'insert' ? (eqDrawerOpen.value ? 'edit' : 'chat') : eqDrawerOpen.value ? 'eq' : 'panel'
  else if (page === 'settings') {
    focus = m === 'insert' ? 'edit' : settingsFocus.value === 'nav' ? 'nav' : settingsSection.value === 'log' ? 'log' : settingsSection.value === 'search' ? 'guide' : 'section'
  } else if (page === 'library' && shownFilter.value === 'tracks') focus = 'songs'
  else focus = 'list'
  return { page, focus }
}
