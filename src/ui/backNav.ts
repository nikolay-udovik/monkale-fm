// The phone's back button (Android's back key or gesture, a touch browser's back): it steps back inside the app instead of
// leaving it. Back closes the topmost open thing (a sheet, a modal, a pane, a filter: see backSteps.ts), else returns to the
// page before; on the first page it asks for a second back within EXIT_MS before it lets the app close.
//
// How: guard entries sit on top of the page's own history entry; each back pops one (`popstate`) and the app takes a step.
// Chrome skips, on back, a page that added history entries without a user activation (its "history manipulation
// intervention"): a guard pushed at boot, or from inside a back, made the next back leave the app. So guards are added only
// right after a tap or a key (an activation), topped up to GUARDS, so several backs in a row work without a tap between.
// On the first page with nothing open the guards left are dropped (`history.go`, which the intervention does not touch):
// the next back closes the app. Desktop keeps the browser's own back (Esc takes these steps there).
import { effect } from '@preact/signals'
import { activeTab, setStatus } from '../core/store'
import type { TabId } from '../core/types'
import { touch } from './mobile'

/** Milliseconds within which a second back on the first page lets the app close. */
export const EXIT_MS = 2000
/** Most pages remembered for back. */
const MAX_PAGES = 20

/** One thing back can close: `open` says whether it is open now, `close` closes it. */
export interface BackStep {
  open: () => boolean
  close: () => void
}

const steps: BackStep[] = []
const pages: TabId[] = []
let stepping = false
let exitTimer: ReturnType<typeof setTimeout> | undefined
let started = false
let stopPages: (() => void) | null = null

/** Add something back closes. Steps are tried in the order added: add the topmost first. */
export function onBack(step: BackStep): void {
  steps.push(step)
}

/** One step back. True when the app took it; false on the first page with nothing open. */
export function stepBack(): boolean {
  for (const s of steps) {
    if (s.open()) {
      s.close()
      return true
    }
  }
  const prev = pages.pop()
  if (!prev) return false
  stepping = true
  activeTab.value = prev
  stepping = false
  return true
}

const GUARD_KEY = 'mrBack'
/** Guard entries kept above the page's own, topped up on each tap or key: that many backs in a row stay in the app. */
export const GUARDS = 3

/** The events that carry a user activation. */
const ACTIVATING = ['pointerup', 'touchend', 'click', 'mousedown', 'keydown'] as const

/** Guard entries above the page's own entry now. */
let depth = 0
/** popstate events of our own `history.go` (dropping the guards), not backs. */
let dropping = 0

/** After a tap or a key (a user activation): put the guards back up to GUARDS. Never while the app is about to close. */
function topUp(): void {
  if (exitTimer || dropping) return
  // Only with a live activation, so no entry is ever marked skippable (browsers without the API: the event itself is one).
  const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation
  if (ua && !ua.isActive) return
  while (depth < GUARDS) {
    history.pushState({ [GUARD_KEY]: 1 }, '', location.href)
    depth++
  }
}

function onPopState(): void {
  if (dropping > 0) {
    dropping--
    return
  }
  if (location.hash) return // a #link opened (a fragment navigation also fires popstate): not a back
  if (exitTimer) return // the guards are gone: this back is leaving the app
  depth = Math.max(0, depth - 1)
  if (stepBack()) return // the next tap or key tops the guards up again
  // First page, nothing open: drop the guards left, so the next back closes the app; a tap after EXIT_MS puts them back.
  setStatus('press back again to close the app', 'info')
  if (depth > 0) {
    dropping++
    history.go(-depth)
    depth = 0
  }
  exitTimer = setTimeout(() => {
    exitTimer = undefined
  }, EXIT_MS)
}

/** Boot hook, after the first page is set. Touch layouts only. */
export function initBackNav(): void {
  if (started || !touch.peek()) return
  started = true
  // Remember the pages visited, so back returns to the one before.
  let last = activeTab.peek()
  stopPages = effect(() => {
    const t = activeTab.value
    if (t === last) return
    if (!stepping) {
      pages.push(last)
      if (pages.length > MAX_PAGES) pages.shift()
    }
    last = t
  })
  window.addEventListener('popstate', onPopState)
  // Guards go up on a tap or a key, never on their own (see the top of the file). A touch activates on its end (pointerup,
  // touchend, click), a mouse on mousedown, a key on keydown.
  for (const ev of ACTIVATING) window.addEventListener(ev, topUp, true)
}

/** For tests: forget everything and stop listening. */
export function resetBackNavForTest(): void {
  stopPages?.()
  stopPages = null
  window.removeEventListener('popstate', onPopState)
  for (const ev of ACTIVATING) window.removeEventListener(ev, topUp, true)
  depth = 0
  dropping = 0
  steps.length = 0
  pages.length = 0
  clearTimeout(exitTimer)
  exitTimer = undefined
  started = false
}
