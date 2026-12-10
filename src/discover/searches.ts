// Searches the Listener runs: query history (last 30, in localStorage) and saved searches (in core state). Spec §26.
import { signal } from '@preact/signals'
import { lastQuery, savedSearches, setStatus } from '../core/store'
import { readJSON, writeJSON } from '../core/persist'
import { runSearch } from '../search'
import { cleanHistory, findSaved, pushHistory, saveSearch, savedName, unsaveSearch } from '../search/suggest'
import { onUserSearch } from './map/state'

export const HISTORY_KEY = 'mr:v1:qhist'

/** The last 30 queries, oldest first. */
export const queryHistory = signal<string[]>(cleanHistory(readJSON<unknown>(HISTORY_KEY, [])))

export function rememberQuery(query: string): void {
  const next = pushHistory(queryHistory.peek(), query)
  queryHistory.value = next
  writeJSON(HISTORY_KEY, next)
}

/** Run a search the Listener asked for: remember it, collapse the map (desktop), search. */
export function runUserSearch(query: string): Promise<void> {
  rememberQuery(query)
  onUserSearch(query)
  return runSearch(query)
}

/**
 * Leave the search entirely: the query empties and the default list (top voted) comes back. The second Esc on Discover
 * and the `[ × ]` button in the query bar (user, 2026-12-10: "could not close the search and go back"). False when
 * there was no search to clear.
 */
export function clearSearch(): boolean {
  if (!lastQuery.peek().trim()) return false
  void runSearch('').then(() => setStatus('search cleared · top voted', 'info'))
  return true
}

/** `:save <name>`: save the query that is showing under that name. Returns the status text. */
export function saveCurrentSearch(name: string): string {
  const n = savedName(name)
  if (!n) throw new Error('usage: :save <name>')
  const q = lastQuery.peek().trim()
  if (!q) throw new Error('nothing to save: run a search first')
  const next = saveSearch(savedSearches.peek(), n, q)
  if (!next) throw new Error('too many saved searches: :unsave one first')
  savedSearches.value = next
  return `saved "${n}": ${q}`
}

/** `:unsave <name>`. Returns the status text. */
export function unsaveNamedSearch(name: string): string {
  const next = unsaveSearch(savedSearches.peek(), name)
  if (!next) throw new Error(`no saved search '${savedName(name)}'`)
  savedSearches.value = next
  return `removed saved search "${savedName(name)}"`
}

/** Run a saved search by name (a unique start of the name works too). */
export function runSavedSearch(name: string): Promise<void> {
  const s = findSaved(savedSearches.peek(), name)
  if (!s) {
    setStatus(`No saved search '${savedName(name)}': :saved lists them`, 'warn')
    return Promise.resolve()
  }
  return runUserSearch(s.query)
}
