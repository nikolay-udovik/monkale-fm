// Library → Recent: the Stations played, newest first (the audio engine adds them). Settings → Data → Recent Stations: on
// by default, each kept 30 days after it last played (or 7, 90, forever). Off: nothing is remembered, the list is
// emptied at once and the Recent tab hides (user, 2026-12-19).
import { effect } from '@preact/signals'
import { askConfirm } from '../social/modals'
import { history, settings } from '../core/store'
import type { HistoryEntry, Settings } from '../core/types'

const DAY_MS = 86_400_000

/** The entries played within the last `days` days (0 keeps all). The same array when nothing goes. Pure. */
export function pruneRecent(list: readonly HistoryEntry[], days: Settings['recentDays'], now: number): readonly HistoryEntry[] {
  if (days <= 0) return list
  const from = now - days * DAY_MS
  const kept = list.filter((h) => h.playedAt >= from)
  return kept.length === list.length ? list : kept
}

/** Settings → Data → `[ clear Recent ]`: ask in a dialog, then empty the list. True when cleared. */
export async function confirmClearRecent(): Promise<boolean> {
  const n = history.peek().length
  if (n === 0) return false
  const ok = await askConfirm({
    title: 'Clear Recent?',
    body: [`This forgets the ${n === 1 ? 'Station' : `${n} Stations`} you played, on this device. Favorites stay.`],
    yes: 'Clear',
  })
  if (ok) history.value = []
  return ok
}

/** Keep Recent to its setting: emptied while off, pruned to the keep time on boot, on each play and when the time changes. */
export function initRecent(now: () => number = Date.now): () => void {
  return effect(() => {
    const { recentOn, recentDays } = settings.value
    const list = history.value
    if (!recentOn) {
      if (list.length) history.value = []
      return
    }
    const kept = pruneRecent(list, recentDays, now())
    if (kept !== list) history.value = kept.slice()
  })
}
