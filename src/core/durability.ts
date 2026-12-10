// Keeping the Listener's data: persistent storage (ticket 24) and the backup reminder. Nothing here throws.
import { signal } from '@preact/signals'
import {
  backupSnoozedUntil,
  favorites,
  lastBackupAt,
  settings,
} from './store'

// ---------- persistent storage ----------

/** `true` permanent, `false` the browser may clear it, `null` not known (yet, or no Storage API). */
export const storagePersisted = signal<boolean | null>(null)
/** Bytes used and the quota, from `navigator.storage.estimate()`; null when unknown. */
export const storageUsage = signal<{ usage: number; quota: number } | null>(null)

// Once granted, persist() is never called again.
let granted = false

type StorageApi = {
  persist?: () => Promise<boolean>
  persisted?: () => Promise<boolean>
  estimate?: () => Promise<{ usage?: number; quota?: number }>
}

function api(): StorageApi | null {
  try {
    return typeof navigator !== 'undefined' && navigator.storage ? (navigator.storage as StorageApi) : null
  } catch {
    return null
  }
}

/**
 * Ask the browser to keep this origin's storage. Call it straight from a click (Firefox shows a prompt and needs the
 * gesture) or on install. Returns whether storage is permanent now. Never throws; a no-op once it was granted.
 */
export async function requestPersistence(): Promise<boolean> {
  if (granted) return true
  const s = api()
  if (!s || typeof s.persist !== 'function') return false
  try {
    // persist() is called before any await so the click's user activation is still alive
    const ok = (await s.persist()) === true
    if (ok) {
      granted = true
      storagePersisted.value = true
    } else if (storagePersisted.value == null) storagePersisted.value = false
    return ok
  } catch {
    return false
  }
}

/** Read whether storage is permanent and how much is used. Never throws. */
export async function refreshStorage(): Promise<void> {
  const s = api()
  if (!s) return
  try {
    if (typeof s.persisted === 'function') {
      const p = (await s.persisted()) === true
      if (p) granted = true
      storagePersisted.value = p
    }
  } catch {
    /* keep what we know */
  }
  try {
    if (typeof s.estimate === 'function') {
      const e = await s.estimate()
      storageUsage.value = typeof e?.usage === 'number' ? { usage: e.usage, quota: typeof e.quota === 'number' ? e.quota : 0 } : null
    }
  } catch {
    /* keep what we know */
  }
}

/** Test hook: forget what was learned. */
export function resetDurability(): void {
  granted = false
  storagePersisted.value = null
  storageUsage.value = null
}

/** `412 KB`, `3.2 MB`: bytes as a short size. */
export function formatBytes(n: number): string {
  if (n < 1000) return `${Math.round(n)} B`
  if (n < 1e6) return `${Math.round(n / 1e3)} KB`
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`
  return `${(n / 1e9).toFixed(1)} GB`
}

// ---------- backup reminder ----------

export const BACKUP_MIN_FAVORITES = 10
export const BACKUP_INTERVAL_MS = 30 * 24 * 3600 * 1000

/** The reminder shows with 10 or more Favorites, no export in the last 30 days (or ever), and not snoozed. */
export function backupReminderDue(x: {
  enabled: boolean
  favorites: number
  lastBackupAt: number
  snoozedUntil: number
  now: number
}): boolean {
  if (!x.enabled || x.favorites < BACKUP_MIN_FAVORITES) return false
  if (x.lastBackupAt > 0 && x.now - x.lastBackupAt < BACKUP_INTERVAL_MS) return false
  return x.now >= x.snoozedUntil
}

/** `backupReminderDue` for the current store. */
export function backupDueNow(now = Date.now()): boolean {
  return backupReminderDue({
    enabled: settings.value.backupReminder,
    favorites: favorites.value.length,
    lastBackupAt: lastBackupAt.value,
    snoozedUntil: backupSnoozedUntil.value,
    now,
  })
}

/** An export of the Favorites just happened. */
export function markBackedUp(now = Date.now()): void {
  lastBackupAt.value = now
}

/** "later": quiet for 30 days. */
export function snoozeBackupReminder(now = Date.now()): void {
  backupSnoozedUntil.value = now + BACKUP_INTERVAL_MS
}
