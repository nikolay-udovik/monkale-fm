// The phone's back button (Android's back key or gesture, a touch browser's back): it steps back inside the app instead of
// leaving it. Back closes the topmost open thing (a sheet, a modal, a pane, a filter: see backSteps.ts), else returns to the
// page before; on the first page it asks for a second back within EXIT_MS before it lets the app close.
//
// How: one guard entry sits on top of the page's own history entry. Back pops the guard (`popstate`); the app takes the step
// and puts the guard back. On the first page with nothing open the guard stays off for EXIT_MS, so a second back in that
// time closes the app; after it the guard is back.
// Desktop keeps the browser's own back (Esc takes these steps there).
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

function pushGuard(): void {
  history.pushState({ [GUARD_KEY]: 1 }, '', location.href)
}

function onPopState(e: PopStateEvent): void {
  if (exitTimer) return // the guard is off: this back is leaving the app
  if (location.hash) return // a #link opened (a fragment navigation also fires popstate): not a back
  // Back from a later entry (a #link's) onto a guard: take the step, the guard is already there.
  if ((e.state as Record<string, unknown> | null)?.[GUARD_KEY]) {
    stepBack()
    return
  }
  if (stepBack()) {
    pushGuard()
    return
  }
  // First page, nothing open: no guard for EXIT_MS, so the next back closes the app; then the guard is back.
  setStatus('press back again to close the app', 'info')
  exitTimer = setTimeout(() => {
    exitTimer = undefined
    pushGuard()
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
  pushGuard()
}

/** For tests: forget everything and stop listening. */
export function resetBackNavForTest(): void {
  stopPages?.()
  stopPages = null
  window.removeEventListener('popstate', onPopState)
  steps.length = 0
  pages.length = 0
  clearTimeout(exitTimer)
  exitTimer = undefined
  started = false
}
