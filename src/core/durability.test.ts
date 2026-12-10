import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BACKUP_INTERVAL_MS,
  backupDueNow,
  backupReminderDue,
  formatBytes,
  markBackedUp,
  refreshStorage,
  requestPersistence,
  resetDurability,
  snoozeBackupReminder,
  storagePersisted,
  storageUsage,
} from './durability'
import { backupSnoozedUntil, disclaimerOpen, favorites, lastBackupAt, settings } from './store'
import { acceptDisclaimer, DISCLAIMER_KEY } from '../ui/disclaimer'
import { TIP_KEYS_KEY } from '../ui/tip'

const real = Object.getOwnPropertyDescriptor(navigator, 'storage')
function mockStorage(s: Record<string, unknown> | undefined) {
  Object.defineProperty(navigator, 'storage', { value: s, configurable: true })
}
afterEach(() => {
  if (real) Object.defineProperty(navigator, 'storage', real)
  else delete (navigator as unknown as { storage?: unknown }).storage
  resetDurability()
})

describe('persistent storage', () => {
  it('"I agree" asks the browser to keep the storage, from inside the click', () => {
    const persist = vi.fn(() => Promise.resolve(true))
    mockStorage({ persist })
    disclaimerOpen.value = true
    acceptDisclaimer()
    expect(persist).toHaveBeenCalledTimes(1) // synchronously: the user gesture is still alive
    localStorage.removeItem(DISCLAIMER_KEY)
    localStorage.removeItem(TIP_KEYS_KEY)
  })

  it('does not ask again once it was granted', async () => {
    const persist = vi.fn(() => Promise.resolve(true))
    mockStorage({ persist })
    expect(await requestPersistence()).toBe(true)
    expect(await requestPersistence()).toBe(true)
    expect(persist).toHaveBeenCalledTimes(1)
    expect(storagePersisted.value).toBe(true)
  })

  it('asks again after a refusal, and notes that it may be cleared', async () => {
    const persist = vi.fn(() => Promise.resolve(false))
    mockStorage({ persist })
    expect(await requestPersistence()).toBe(false)
    expect(storagePersisted.value).toBe(false)
    expect(await requestPersistence()).toBe(false)
    expect(persist).toHaveBeenCalledTimes(2)
  })

  it('never throws: no Storage API, no persist, or a persist that rejects or throws', async () => {
    mockStorage(undefined)
    expect(await requestPersistence()).toBe(false)
    await expect(refreshStorage()).resolves.toBeUndefined()
    mockStorage({})
    expect(await requestPersistence()).toBe(false)
    mockStorage({ persist: () => Promise.reject(new Error('no')) })
    expect(await requestPersistence()).toBe(false)
    mockStorage({
      persist: () => {
        throw new Error('sync')
      },
      persisted: () => {
        throw new Error('sync')
      },
      estimate: () => Promise.reject(new Error('no')),
    })
    expect(await requestPersistence()).toBe(false)
    await expect(refreshStorage()).resolves.toBeUndefined()
  })

  it('refresh reads persisted() and the used space; a persisted origin is not asked again', async () => {
    const persist = vi.fn(() => Promise.resolve(true))
    mockStorage({ persisted: () => Promise.resolve(true), estimate: () => Promise.resolve({ usage: 2_500_000, quota: 1e9 }), persist })
    await refreshStorage()
    expect(storagePersisted.value).toBe(true)
    expect(storageUsage.value).toEqual({ usage: 2_500_000, quota: 1e9 })
    await requestPersistence()
    expect(persist).not.toHaveBeenCalled()
  })

  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(48_200)).toBe('48 KB')
    expect(formatBytes(2_500_000)).toBe('2.5 MB')
    expect(formatBytes(25_000_000)).toBe('25 MB')
  })
})

describe('backup reminder conditions', () => {
  const now = 1_800_000_000_000
  const base = { enabled: true, favorites: 10, lastBackupAt: 0, snoozedUntil: 0, now }
  it('shows with 10 Favorites and no backup ever', () => {
    expect(backupReminderDue(base)).toBe(true)
  })
  it('needs 10 or more Favorites', () => {
    expect(backupReminderDue({ ...base, favorites: 9 })).toBe(false)
    expect(backupReminderDue({ ...base, favorites: 11 })).toBe(true)
  })
  it('stays quiet for 30 days after an export, then returns', () => {
    expect(backupReminderDue({ ...base, lastBackupAt: now - BACKUP_INTERVAL_MS + 1000 })).toBe(false)
    expect(backupReminderDue({ ...base, lastBackupAt: now - BACKUP_INTERVAL_MS })).toBe(true)
  })
  it('stays quiet while snoozed and when switched off', () => {
    expect(backupReminderDue({ ...base, snoozedUntil: now + 1 })).toBe(false)
    expect(backupReminderDue({ ...base, snoozedUntil: now })).toBe(true)
    expect(backupReminderDue({ ...base, enabled: false })).toBe(false)
  })

  describe('with the store', () => {
    const fav = (i: number) => ({ station: { uuid: `u${i}`, name: `S${i}`, url: `https://s${i}.example/`, tags: [] }, addedAt: i })
    beforeEach(() => {
      favorites.value = Array.from({ length: 12 }, (_, i) => fav(i))
      lastBackupAt.value = 0
      backupSnoozedUntil.value = 0
      settings.value = { ...settings.value, backupReminder: true }
    })
    afterEach(() => {
      favorites.value = []
      lastBackupAt.value = 0
      backupSnoozedUntil.value = 0
    })
    it('"later" snoozes for 30 days; an export clears it for 30 days', () => {
      expect(backupDueNow(now)).toBe(true)
      snoozeBackupReminder(now)
      expect(backupSnoozedUntil.value).toBe(now + BACKUP_INTERVAL_MS)
      expect(backupDueNow(now + 1000)).toBe(false)
      expect(backupDueNow(now + BACKUP_INTERVAL_MS)).toBe(true)
      backupSnoozedUntil.value = 0
      markBackedUp(now)
      expect(lastBackupAt.value).toBe(now)
      expect(backupDueNow(now + 1000)).toBe(false)
    })
    it('the Settings switch turns it off', () => {
      settings.value = { ...settings.value, backupReminder: false }
      expect(backupDueNow(now)).toBe(false)
    })
  })
})
