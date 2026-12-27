// Keyboard model: one window keydown handler with modes. Digits 1-4 switch pages at once (no vim counts). Spec §8, §17.
// The pure parts (digitTab, resolveGlobal, editPrompt) are tested; initKeymap wires them to the DOM.
import {
  activeTab,
  disclaimerOpen,
  helpOpen,
  mode,
  setStatus,
  vizFullscreen, nowPlaying } from '../core/store'
import type { InputMode, KeyInput } from '../core/types'
import { TAB_IDS } from '../core/types'
import { next, prev, stop, toggleMute, togglePause, toggleRecording } from '../audio'
import { VOLUME_STEP } from '../audio/volume'
import { refreshSearch } from '../search'
import { likePlaying } from '../library/songlog'
import { cycleViz, fsOnKey, setVizDefault, setVizFullscreen, toggleAutoCycle, toggleVizFullscreen } from '../viz'
import { dataModal } from '../data'
import { copyStationLink } from '../share'
import { cycleTheme } from './themes'
import { TABS_BY_ID } from './tabs'
import { stepPageSubTab } from './subtabs'
import { COMMAND_WORDS, completeLine, executeCommand, type CommandDef } from './commands'
import { needsArgument, paletteItems } from './palette'
import { acceptDisclaimer } from './disclaimer'
import { discoverView, filtersOpen, leaveSearching, searching } from '../discover/map/state'
import { clearSearch } from '../discover/searches'
import { eqDrawerOpen, setEqDrawer, stationMapOpen } from '../station/state'
import { touch } from './mobile'
import { keysShown, paletteSel, promptHint, promptText, searchFocus, splashOpen } from './state'
import { openNowPlaying, closeNowPlaying, toggleNowPlaying,
  copyStationUrl,
  cursorTo,
  focusDiscoverQuery,
  gotoTab,
  gotoTabIndex,
  halfPage,
  moveCursor,
  openHomepage,
  playSelected,
  removeSelected,
  addPlaying,
  stepTab,
  stepVolume,
  toggleFavorite,
  focusMap,
  focusStationList,
  targetStation,
} from './actions'

// ---------- pure: page digits ----------

export type KeyEv = Omit<KeyInput, 'count'>

/** A plain digit 1..N is a page key (N = number of pages). Returns the 1-based page number, or null. */
export function digitTab(ev: KeyEv): number | null {
  if (ev.ctrl || ev.alt || ev.meta) return null
  if (!/^[1-9]$/.test(ev.key)) return null
  const n = Number(ev.key)
  return n <= TAB_IDS.length ? n : null
}

// ---------- pure: global map ----------

export type GlobalAction =
  | 'cursor.down'
  | 'cursor.up'
  | 'cursor.top'
  | 'cursor.bottom'
  | 'page.down'
  | 'page.up'
  | 'tab.next'
  | 'tab.prev'
  | 'subtab.next'
  | 'subtab.prev'
  | 'query.focus'
  | 'prompt.command'
  | 'keys.toggle'
  | 'play.selected'
  | 'pause.toggle'
  | 'stop'
  | 'next'
  | 'prev'
  | 'vol.up'
  | 'vol.down'
  | 'mute'
  | 'refresh'
  | 'rec.toggle'
  | 'fav.toggle'
  | 'fav.addPlaying'
  | 'fav.remove'
  | 'viz.next'
  | 'viz.prev'
  | 'viz.auto'
  | 'viz.default'
  | 'theme.next'
  | 'theme.prev'
  | 'url.copy'
  | 'link.copy'
  | 'homepage.open'
  | 'map.focus'
  | 'nowplaying.toggle'
  | 'list.focus'
  | 'viz.fullscreen'
  | 'song.like'

const PLAIN: Readonly<Record<string, GlobalAction>> = {
  j: 'cursor.down',
  ArrowDown: 'cursor.down',
  k: 'cursor.up',
  ArrowUp: 'cursor.up',
  g: 'cursor.top',
  Home: 'cursor.top',
  G: 'cursor.bottom',
  End: 'cursor.bottom',
  PageDown: 'page.down',
  PageUp: 'page.up',
  '/': 'query.focus',
  ':': 'prompt.command',
  '?': 'keys.toggle',
  Enter: 'play.selected',
  ' ': 'pause.toggle',
  s: 'list.focus',
  S: 'stop',
  n: 'next',
  p: 'prev',
  '+': 'vol.up',
  '=': 'vol.up',
  '-': 'vol.down',
  M: 'mute',
  r: 'refresh',
  R: 'rec.toggle',
  a: 'fav.toggle',
  A: 'fav.addPlaying',
  l: 'song.like',
  d: 'fav.remove',
  v: 'viz.next',
  V: 'viz.prev',
  c: 'viz.auto',
  D: 'viz.default',
  t: 'theme.next',
  T: 'theme.prev',
  y: 'link.copy',
  Y: 'url.copy',
  o: 'homepage.open',
  f: 'viz.fullscreen',
  F: 'viz.fullscreen', // alias
  m: 'map.focus',
  N: 'nowplaying.toggle',
  ']': 'subtab.next',
  '[': 'subtab.prev',
}

/** Map a key to a global NORMAL-mode action, or null. */
export function resolveGlobal(k: Pick<KeyInput, 'key' | 'ctrl' | 'shift' | 'alt' | 'meta'>): GlobalAction | null {
  if (k.alt || k.meta) return null
  if (k.ctrl) return k.key === 'd' ? 'page.down' : k.key === 'u' ? 'page.up' : null
  if (k.key === 'Tab') return k.shift ? 'tab.prev' : 'tab.next'
  return PLAIN[k.key] ?? null
}

/** Alt-Up / Alt-Down: volume that also works while typing in an input or the prompt. 0 for any other key. */
export function altVolumeDelta(k: Pick<KeyInput, 'key' | 'ctrl' | 'alt' | 'meta'>): number {
  if (!k.alt || k.ctrl || k.meta) return 0
  return k.key === 'ArrowUp' ? VOLUME_STEP : k.key === 'ArrowDown' ? -VOLUME_STEP : 0
}

export function runAction(a: GlobalAction, k: KeyInput): void {
  const n = k.count
  switch (a) {
    case 'cursor.down':
      return moveCursor(n)
    case 'cursor.up':
      return moveCursor(-n)
    case 'cursor.top':
      return cursorTo('top')
    case 'cursor.bottom':
      return cursorTo('bottom')
    case 'page.down':
      return halfPage(1, n)
    case 'page.up':
      return halfPage(-1, n)
    case 'tab.next':
      return stepTab(1)
    case 'tab.prev':
      return stepTab(-1)
    case 'subtab.next':
      return void stepPageSubTab(activeTab.peek(), 1)
    case 'subtab.prev':
      return void stepPageSubTab(activeTab.peek(), -1)
    case 'query.focus':
      return focusDiscoverQuery()
    case 'prompt.command':
      return openPrompt()
    case 'keys.toggle':
      return toggleKeys()
    case 'play.selected':
      return playSelected()
    case 'pause.toggle':
      return togglePause()
    case 'stop':
      return stop()
    case 'next':
      for (let i = 0; i < Math.min(n, 20); i++) next()
      return
    case 'prev':
      for (let i = 0; i < Math.min(n, 20); i++) prev()
      return
    case 'vol.up':
      return stepVolume(0.05 * n)
    case 'vol.down':
      return stepVolume(-0.05 * n)
    case 'mute':
      return toggleMute()
    case 'refresh':
      gotoTab('discover')
      return void refreshSearch()
    case 'rec.toggle':
      return toggleRecording()
    case 'fav.toggle':
      return toggleFavorite(targetStation())
    case 'fav.addPlaying':
      return addPlaying()
    case 'fav.remove':
      return removeSelected()
    case 'song.like':
      return likePlaying()
    case 'viz.next':
      return cycleViz(1)
    case 'viz.prev':
      return cycleViz(-1)
    case 'viz.default':
      return setVizDefault()
    case 'viz.auto':
      return toggleAutoCycle()
    case 'theme.next':
      return cycleTheme(1)
    case 'theme.prev':
      return cycleTheme(-1)
    case 'url.copy':
      return void copyStationUrl()
    case 'link.copy': {
      const st = targetStation()
      if (!st) return setStatus('No Station selected', 'warn')
      return void copyStationLink(st)
    }
    case 'homepage.open':
      return openHomepage()
    case 'viz.fullscreen':
      return toggleVizFullscreen()
    case 'nowplaying.toggle':
      return toggleNowPlaying()
    case 'map.focus':
      return focusMap()
    case 'list.focus':
      return focusStationList()
  }
}

/** The full-screen Visualizer's own keys (`h`, the Room, `a`/`y`) first, then the active tab, then the global map. */
export function dispatchKey(k: KeyInput): boolean {
  const page = digitTab(k)
  if (page != null) {
    gotoTabIndex(page)
    return true
  }
  if (fsOnKey(k)) return true
  const tab = TABS_BY_ID[activeTab.value]
  if (tab?.onKey?.(k)) return true
  const a = resolveGlobal(k)
  if (!a) return false
  runAction(a, k)
  return true
}

/** `?`: show or hide the key labels (spec §28). Touch screens have no keys, so no labels. */
/** Keys that only modify another (Shift for `?` among them): pressing one keeps the key labels on. */
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock'])

export function toggleKeys(): void {
  keysShown.value = touch.value ? false : !keysShown.value
}

// ---------- pure: prompt editing ----------

/** Edit the prompt text for a printable or editing key. Returns null when the key is not an edit. */
export function editPrompt(text: string, ev: KeyEv): string | null {
  if (ev.alt || ev.meta) return null
  if (ev.ctrl) {
    if (ev.key === 'u') return ''
    if (ev.key === 'w') return text.replace(/\S*\s*$/, '')
    return null
  }
  if (ev.key === 'Backspace') return text.slice(0, -1)
  if (ev.key.length === 1) return text + ev.key
  return null
}

// ---------- prompt (COMMAND) ----------

const history: string[] = []
let histIdx = 0
let draft = ''
let comp: { head: string; cands: string[]; i: number } | null = null

export function openPrompt(): void {
  helpOpen.value = false
  promptText.value = ''
  promptHint.value = ''
  histIdx = history.length
  draft = ''
  comp = null
  paletteSel.value = 0
  mode.value = 'command'
}

export function closePrompt(): void {
  promptText.value = ''
  promptHint.value = ''
  comp = null
  paletteSel.value = 0
  mode.value = 'normal'
}

/** The palette row Enter or Tab would take: the highlighted one among the commands the typed word selects, or null. */
function paletteChoice(): CommandDef | null {
  if (mode.value !== 'command') return null
  const t = promptText.value.trim()
  if (/\s/.test(t)) return null // arguments follow: the line is the command
  const items = paletteItems(t)
  return items[Math.min(paletteSel.peek(), items.length - 1)] ?? null
}

/** Accept a palette row: a command that needs a value fills the prompt (`vol `) and waits; any other runs. */
export function runPaletteItem(c: CommandDef): void {
  if (needsArgument(c)) {
    openPrompt()
    promptText.value = `${c.name} `
    return
  }
  closePrompt()
  void executeCommand(c.name)
}

function submitPrompt(): void {
  const typed = promptText.value.trim()
  const pick = paletteChoice()
  if (pick) {
    const w = typed.toLowerCase()
    // The word is a whole command name and the highlight is still on the first row: run what was typed, not a neighbour.
    const exact = paletteSel.peek() === 0 && paletteItems(typed).some((c) => c.name === w || c.aliases.includes(w))
    if (!exact) return runPaletteItem(pick)
  }
  const text = typed
  if (text && history[history.length - 1] !== text) history.push(text)
  if (history.length > 100) history.shift()
  closePrompt()
  void executeCommand(text)
}

function walkHistory(dir: 1 | -1): void {
  const h = history
  if (h.length === 0) return
  if (histIdx === h.length) draft = promptText.value
  histIdx = Math.max(0, Math.min(h.length, histIdx + dir))
  promptText.value = histIdx === h.length ? draft : h[histIdx]
  promptHint.value = ''
  comp = null
}

/** ↑/↓ in the palette: move the highlight (wraps). With one row or none, walk the command history instead. */
function paletteMove(dir: 1 | -1): void {
  const n = mode.value === 'command' ? paletteItems(promptText.value).length : 0
  if (n < 2) return walkHistory(dir)
  paletteSel.value = (paletteSel.peek() + dir + n) % n
}

function completeStep(back: boolean): void {
  if (mode.value !== 'command') return
  const pick = paletteChoice()
  if (pick) {
    // The palette is showing: Tab takes the highlighted command into the prompt (Shift-Tab moves the highlight up).
    if (back) return paletteMove(-1)
    promptText.value = `${pick.name} `
    promptHint.value = ''
    comp = null
    paletteSel.value = 0
    return
  }
  if (comp && comp.cands.length > 1) {
    comp.i = (comp.i + (back ? -1 : 1) + comp.cands.length) % comp.cands.length
    const c = comp.cands[comp.i]
    promptText.value = comp.head + c + (comp.head === '' ? ' ' : '')
    return
  }
  const text = promptText.value
  const c = completeLine(text)
  if (c.candidates.length === 0) {
    promptHint.value = text ? 'no completions' : COMMAND_WORDS.slice(0, 14).join('  ') + '  …'
    return
  }
  promptText.value = c.line
  if (c.candidates.length > 1) {
    const head = text.slice(0, text.search(/\S*$/))
    comp = { head, cands: c.candidates, i: -1 }
    promptHint.value = c.candidates.join('  ')
  } else {
    comp = null
    promptHint.value = ''
  }
}

function onPromptKey(e: KeyboardEvent): void {
  // The prompt takes typed text as typed (any layout); only the named keys and Ctrl-v matter here.
  const ev: KeyEv = { key: e.key, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey }
  if ((ev.ctrl || ev.meta) && ev.key === 'v') return // let the paste event fire
  e.preventDefault()
  switch (ev.key) {
    case 'Enter':
      return submitPrompt()
    case 'Tab':
      return completeStep(ev.shift)
    case 'ArrowUp':
      return paletteMove(-1)
    case 'ArrowDown':
      return paletteMove(1)
    case 'Backspace':
      if (promptText.value === '') return closePrompt()
      break
    case 'c':
      if (ev.ctrl) return closePrompt()
      break
    case 'p':
    case 'n':
      if (ev.ctrl) return walkHistory(ev.key === 'p' ? -1 : 1) // the history, when ↑/↓ move the palette
      break
  }
  const t = editPrompt(promptText.value, ev)
  if (t != null) {
    promptText.value = t
    promptHint.value = ''
    comp = null
    paletteSel.value = 0
  }
}

// ---------- DOM wiring ----------

/** US-layout characters of the punctuation keys, unshifted and shifted, by physical key (`KeyboardEvent.code`). */
const CODE_CHARS: Readonly<Record<string, readonly [string, string]>> = {
  Slash: ['/', '?'],
  Semicolon: [';', ':'],
  BracketLeft: ['[', '{'],
  BracketRight: [']', '}'],
  Comma: [',', '<'],
  Period: ['.', '>'],
  Quote: ["'", '"'],
  Backquote: ['`', '~'],
  Minus: ['-', '_'],
  Equal: ['=', '+'],
  Backslash: ['\\', '|'],
}
const SHIFTED_DIGITS = ')!@#$%^&*('

/**
 * The key a shortcut means. Usually `key`, the character typed; but a non-Latin layout (Russian, Hebrew) types "о" or "ח" on
 * the J key, which no shortcut knows (user, 2026-12-27). Then the physical key is read as on a US layout: J is `j` (Shift: `J`),
 * the `/` key is `/` (Shift: `?`). Latin characters and named keys (Enter, Escape, arrows) are left as they are. Pure.
 */
export function shortcutKey(key: string, code: string, shift: boolean): string {
  if (key.length !== 1 || key.charCodeAt(0) < 128) return key
  if (/^Key[A-Z]$/.test(code)) return shift ? code[3]! : code[3]!.toLowerCase()
  if (/^Digit[0-9]$/.test(code)) return shift ? SHIFTED_DIGITS[Number(code[5])]! : code[5]!
  const pair = CODE_CHARS[code]
  return pair ? pair[shift ? 1 : 0] : key
}

function evOf(e: KeyboardEvent): KeyEv {
  return { key: shortcutKey(e.key, e.code ?? '', e.shiftKey), ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey }
}

const NON_TEXT_INPUT = new Set(['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'image', 'color'])

/** Elements that take typed text (or arrow keys) themselves. */
export function isTextTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || !el.tagName) return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true
  if (el.tagName === 'INPUT') return !NON_TEXT_INPUT.has((el as HTMLInputElement).type)
  return false
}

function isActivatable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.tagName === 'BUTTON' || el.tagName === 'A' || el.tagName === 'SUMMARY' || (el.tagName === 'INPUT' && NON_TEXT_INPUT.has((el as HTMLInputElement).type))
}

export function modalOpen(): boolean {
  return helpOpen.value || disclaimerOpen.value || dataModal.value !== null || !!document.querySelector('.mr-modal')
}

function closeTopModal(): boolean {
  if (helpOpen.value) return (helpOpen.value = false), true
  if (disclaimerOpen.value) return true // the welcome page closes only through "I agree": Esc is swallowed
  if (dataModal.value !== null) return (dataModal.value = null), true
  const all = document.querySelectorAll<HTMLElement>('.mr-modal')
  const top = all[all.length - 1]
  if (top) {
    top.click() // the Modal backdrop click calls its onClose
    return true
  }
  return false
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.isComposing || e.defaultPrevented) return
  if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta' || e.key === 'CapsLock') return

  if (splashOpen.value) {
    splashOpen.value = false
    e.preventDefault()
    return
  }

  const m: InputMode = mode.value

  if (e.key === 'Escape') {
    if (m === 'command' || m === 'search') closePrompt()
    else if (isTextTarget(e.target) || m === 'insert') {
      ;(document.activeElement as HTMLElement | null)?.blur?.()
      mode.value = 'normal'
    } else if (keysShown.value) {
      keysShown.value = false // Esc hides the key labels first
    } else if (!closeTopModal()) {
      if (vizFullscreen.value) setVizFullscreen(false)
      else if (activeTab.value === 'station' && eqDrawerOpen.value) setEqDrawer(false) // Esc folds the expanded EQ back to its line
      else if (activeTab.value === 'station' && stationMapOpen.value) stationMapOpen.value = false // then the map gives the cover back
      else if (activeTab.value === 'station') closeNowPlaying() // then closes the Now playing sheet: back to the page under it
      else if (activeTab.value === 'settings') {
        // Esc leaves Settings: to what plays (Now playing, over Discover), else Discover (user, 2026-12-10)
        gotoTab('discover')
        if (nowPlaying.peek().station) openNowPlaying()
      }
      else {
        searchFocus.value = 'list'
        mode.value = 'normal'
        // Esc on Discover: first the filter column closes and the map returns; the next Esc clears the search.
        if (activeTab.value === 'discover' && discoverView.peek() === 'search' && !searching.value && !filtersOpen.value) clearSearch()
        else leaveSearching()
      }
    }
    e.preventDefault()
    return
  }

  // Any other key turns the key labels off and still does its job, so the status line and its messages come back at once.
  if (keysShown.value && e.key !== '?' && !MODIFIER_KEYS.has(e.key)) keysShown.value = false

  const vd = altVolumeDelta({ key: e.key, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey })
  if (vd) {
    e.preventDefault()
    stepVolume(vd)
    return
  }

  if (m === 'command' || m === 'search') return onPromptKey(e)
  if (m === 'insert' || isTextTarget(e.target)) return

  if (disclaimerOpen.value) {
    if (e.key === 'Enter') {
      e.preventDefault()
      acceptDisclaimer()
    }
    return
  }

  if (isActivatable(e.target) && (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab')) return

  if (modalOpen()) {
    if (e.key === '?' && helpOpen.value) {
      helpOpen.value = false
      e.preventDefault()
    }
    return
  }

  if (e.ctrlKey || e.metaKey || e.altKey) {
    // keep browser shortcuts; take only Ctrl-d / Ctrl-u
    if (!(e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'd' || e.key === 'u'))) return
  }

  if (dispatchKey({ ...evOf(e), count: 1 })) e.preventDefault()
}

function onPaste(e: ClipboardEvent): void {
  const m = mode.value
  if (m !== 'command' && m !== 'search') return
  const t = e.clipboardData?.getData('text')?.split(/\r?\n/)[0]
  if (!t) return
  e.preventDefault()
  promptText.value += t
}

function onFocusIn(e: FocusEvent): void {
  if (isTextTarget(e.target) && mode.value === 'normal') mode.value = 'insert'
}

function onFocusOut(e: FocusEvent): void {
  if (isTextTarget(e.target) && mode.value === 'insert') mode.value = 'normal'
}

/**
 * A button clicked with the mouse gives its focus back. Kept, it took the next Enter: the keymap leaves Enter on a focused
 * button to the button, so Enter in Settings clicked the Discover tab clicked a while before and jumped there (user,
 * 2026-12-22, seen on Macs), and it kept a focus highlight after the pointer left. Keyboard activation (detail 0) and text
 * fields keep their focus.
 */
function onClick(e: MouseEvent): void {
  if (e.detail === 0) return
  const el = (e.target as Element | null)?.closest?.('button, a, summary')
  if (el && el === document.activeElement && !isTextTarget(el)) (el as HTMLElement).blur()
}

let installed = false

/** Install the single global key handler. Returns a disposer. */
export function initKeymap(): () => void {
  if (installed) return () => {}
  installed = true
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('paste', onPaste)
  window.addEventListener('focusin', onFocusIn)
  window.addEventListener('focusout', onFocusOut)
  window.addEventListener('click', onClick)
  return () => {
    installed = false
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('paste', onPaste)
    window.removeEventListener('focusin', onFocusIn)
    window.removeEventListener('focusout', onFocusOut)
    window.removeEventListener('click', onClick)
  }
}
