// Sub-tabs of a page (Discover: Search | Live, Library: Favorites | Recent, Station: Panel | Show). `[` and `]` step through
// the active page's sub-tabs. Pages register themselves here, so the keymap needs no page imports. Spec §27.
import type { TabId } from '../core/types'

export interface SubTabsHandle {
  /** The sub-tab ids in order; empty while the page has none to show. */
  ids: () => readonly string[]
  active: () => string
  set: (id: string) => void
}

const registry = new Map<TabId, SubTabsHandle>()

export function registerSubTabs(page: TabId, h: SubTabsHandle): void {
  registry.set(page, h)
}

/** The id `dir` steps away from `cur`, wrapping. Pure. */
export function stepSubTab(ids: readonly string[], cur: string, dir: 1 | -1): string | null {
  if (ids.length === 0) return null
  const i = ids.indexOf(cur)
  return ids[(i < 0 ? 0 : i + dir + ids.length) % ids.length] ?? null
}

/** `[` / `]`: previous or next sub-tab on `page`. Returns false when the page has fewer than two. */
export function stepPageSubTab(page: TabId, dir: 1 | -1): boolean {
  const h = registry.get(page)
  if (!h) return false
  const ids = h.ids()
  if (ids.length < 2) return false
  const next = stepSubTab(ids, h.active(), dir)
  if (next == null) return false
  h.set(next)
  return true
}
