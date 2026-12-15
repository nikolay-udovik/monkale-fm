// localStorage persistence for the parts of the store that survive reloads.
// Keys: mr:v1:state (PersistedState), plus module-owned keys via readJSON/writeJSON
// (mr:v1:guest is the Account key, mr:v1:covers, mr:v1:clicks, mr:v1:disclaimer).

import { effect } from '@preact/signals'
import type { PersistedState } from './types'
import {
  DEFAULT_EQ,
  DEFAULT_SETTINGS,
  backupSnoozedUntil,
  eq,
  eqProfiles,
  favorites,
  history,
  lastBackupAt,
  lastQuery,
  mutes,
  savedSearches,
  setStatus,
  settings,
} from './store'
import { debounce } from './util'
import { log } from './log'
import { kv } from './storage'
import { BUILD_COMMIT } from './build'
import {
  hasForbiddenKeys,
  sanitizeEq,
  sanitizeEqProfiles,
  sanitizeFavorites,
  sanitizeHistory,
  sanitizeMutes,
  sanitizeSavedSearches,
  sanitizeSettings,
  textField,
} from './sanitize'

export const STATE_KEY = 'mr:v1:state'
/** The data schema this version reads and writes. */
export const SCHEMA = 1
/** Shown once, when the stored data was written by a newer version. */
export const NEWER_DATA_TEXT = 'data from a newer version · kept as is'
export const HISTORY_LIMIT = 200

export function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = kv.getItem(key)
    return raw == null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writeJSON(key: string, value: unknown): void {
  try {
    kv.setItem(key, JSON.stringify(value))
  } catch (e) {
    log('data', `storage write failed for ${key}: ${String(e)}`, 'error')
  }
}

export function emptyState(): PersistedState {
  return {
    schema: 1,
    favorites: [],
    history: [],
    settings: { ...DEFAULT_SETTINGS },
    eq: { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] },
    eqProfiles: [],
    lastQuery: '',
    savedSearches: [],
    mutes: [],
    lastBackupAt: 0,
    backupSnoozedUntil: 0,
  }
}

/** Top-level fields this version knows. Anything else in stored data is kept as is (see `PersistedState.kept`). */
const KNOWN_TOP = new Set([
  'schema',
  'app',
  'favorites',
  'history',
  'settings',
  'eq',
  'eqProfiles',
  'lastQuery',
  'savedSearches',
  'mutes',
  'lastBackupAt',
  'backupSnoozedUntil',
])
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype'])
const stamp = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(8.64e15, Math.max(0, v)) : 0)

/**
 * Bring any stored or imported shape up to the current schema. Unknown or invalid input yields an empty state.
 * Every field goes through the shared sanitizer (core/sanitize.ts). With `imported`, `socialEnabled` and `relays` are
 * never read: an import cannot turn Social mode on or point it at other relays, and unknown fields are dropped.
 * Stored data (not `imported`) keeps its unknown top-level fields in `kept` and its unknown settings in `settings`, so a
 * save writes them back unchanged (downgrade guard); `kept.schema` is the stored schema when it is newer than ours.
 */
export function migrate(raw: unknown, opts: { imported?: boolean } = {}): PersistedState {
  const base = emptyState()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const r = raw as Record<string, unknown>
  // schema 1 is the first; future versions add steps here.
  const profiles = sanitizeEqProfiles(r.eqProfiles)
  const eqState = sanitizeEq(r.eq, base.eq)
  // the remembered profile must still exist (case-insensitive match; take the stored spelling)
  const known = eqState.profile ? profiles.find((p) => p.name.toLowerCase() === eqState.profile!.toLowerCase()) : undefined
  if (known) eqState.profile = known.name
  else delete eqState.profile
  const out: PersistedState = {
    schema: SCHEMA,
    favorites: sanitizeFavorites(r.favorites),
    history: sanitizeHistory(r.history, HISTORY_LIMIT),
    settings: sanitizeSettings(r.settings, { ...opts, keepUnknown: !opts.imported }),
    eq: eqState,
    eqProfiles: profiles,
    lastQuery: textField(r.lastQuery, 500) ?? '',
    savedSearches: sanitizeSavedSearches(r.savedSearches),
    mutes: sanitizeMutes(r.mutes),
    // a backup never says when this Listener last backed up, or snoozed the reminder
    lastBackupAt: opts.imported ? 0 : stamp(r.lastBackupAt),
    backupSnoozedUntil: opts.imported ? 0 : stamp(r.backupSnoozedUntil),
  }
  if (!opts.imported) {
    const fields: Record<string, unknown> = {}
    for (const k of Object.keys(r)) {
      if (KNOWN_TOP.has(k) || FORBIDDEN.has(k) || hasForbiddenKeys(r[k])) continue
      fields[k] = r[k]
    }
    const stored = typeof r.schema === 'number' && Number.isFinite(r.schema) ? r.schema : SCHEMA
    out.kept = { schema: Math.max(SCHEMA, stored), fields }
  }
  return out
}

/** The stored schema when it is newer than this version's, else 0. */
export function newerSchemaOf(raw: unknown): number {
  const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>).schema : undefined
  return typeof v === 'number' && Number.isFinite(v) && v > SCHEMA ? v : 0
}

// What the last load found beyond what this version knows; written back by every save.
let kept: NonNullable<PersistedState['kept']> = { schema: SCHEMA, fields: {} }

/** What is saved and exported. `settings.vizMode` is the session's Visualizer, so the saved copy carries the default in its place (an older Release reads that as its choice). */
export function snapshot(): PersistedState {
  return {
    schema: SCHEMA,
    favorites: favorites.value,
    history: history.value,
    settings: { ...settings.value, vizMode: settings.value.vizDefault },
    eq: eq.value,
    eqProfiles: eqProfiles.value,
    lastQuery: lastQuery.value,
    savedSearches: savedSearches.value,
    mutes: mutes.value,
    lastBackupAt: lastBackupAt.value,
    backupSnoozedUntil: backupSnoozedUntil.value,
  }
}

/**
 * The JSON object to store: the known fields plus everything unknown that the load kept (known fields win), the stored
 * schema when it is newer than ours, and the build that wrote it. Pass a `migrate()` result to keep its own `kept`.
 */
export function serializeState(s: PersistedState = snapshot()): Record<string, unknown> {
  const k = s.kept ?? kept
  const known: Partial<PersistedState> = { ...s }
  delete known.kept
  return { ...k.fields, ...known, schema: Math.max(SCHEMA, k.schema), app: BUILD_COMMIT }
}

/** Replace the store's persisted parts with `s` (used by load and by import 'replace'). */
export function applyState(s: PersistedState): void {
  favorites.value = s.favorites
  history.value = s.history
  settings.value = s.settings
  eq.value = s.eq
  eqProfiles.value = s.eqProfiles
  lastQuery.value = s.lastQuery
  savedSearches.value = s.savedSearches
  mutes.value = s.mutes
  lastBackupAt.value = s.lastBackupAt
  backupSnoozedUntil.value = s.backupSnoozedUntil
  if (s.kept) kept = s.kept
}

let applyingRemote = false

/** Load state, then keep saving (debounced) and syncing across tabs. Call once at boot. */
export function initPersistence(): void {
  const stored = readJSON<unknown>(STATE_KEY, null)
  applyState(migrate(stored))
  if (newerSchemaOf(stored)) {
    setStatus(NEWER_DATA_TEXT, 'warn')
    log('data', `${NEWER_DATA_TEXT} (schema ${newerSchemaOf(stored)}, this version reads ${SCHEMA})`, 'warn')
  }
  // v1.3: pixel-art covers became the default ('dither' is gone); move every earlier install once.
  if (!readJSON('mr:v1:mig:cover-pixel', false)) {
    settings.value = { ...settings.value, coverStyle: 'pixel' }
    writeJSON('mr:v1:mig:cover-pixel', true)
  }
  // Saved 500 ms after the last change; a change still waiting is written at once when the page is hidden or closed
  // (a Theme picked with `t` just before closing the window or shutting down was lost otherwise).
  let pending = false
  const write = () => {
    pending = false
    writeJSON(STATE_KEY, serializeState())
  }
  const save = debounce(() => {
    if (pending) write()
  }, 500)
  const flush = () => {
    if (pending) write()
  }
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
  let first = true
  effect(() => {
    snapshot() // subscribe to every persisted signal
    if (first) {
      first = false
      return
    }
    if (!applyingRemote) {
      pending = true
      save()
    }
  })
  window.addEventListener('storage', (e) => {
    if (e.key !== STATE_KEY || e.newValue == null) return
    applyingRemote = true
    try {
      const session = settings.peek().vizMode // another tab's save must not reset the Visualizer on screen here
      applyState(migrate(JSON.parse(e.newValue)))
      settings.value = { ...settings.peek(), vizMode: session }
    } catch {
      /* ignore malformed */
    } finally {
      applyingRemote = false
    }
  })
}
