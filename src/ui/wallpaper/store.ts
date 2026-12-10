// Where the user's own background picture lives: IndexedDB `mr-wallpaper`, on this device only. It is never exported and never uploaded.
// The database sits behind a tiny interface so tests can swap in a memory store.
// On a shared gateway path (core/origin.ts) the picture stays in memory: IndexedDB would be shared with other sites.
import { memoryOnly } from '../../core/storage'

export interface WallpaperStore {
  /** The stored picture, or null. */
  get(): Promise<Blob | null>
  put(blob: Blob): Promise<void>
  clear(): Promise<void>
}

export const WALLPAPER_DB = 'mr-wallpaper'
const STORE = 'kv'
const KEY = 'image'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const rq = indexedDB.open(WALLPAPER_DB, 1)
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE)
    rq.onsuccess = () => resolve(rq.result)
    rq.onerror = () => reject(rq.error ?? new Error('IndexedDB is not available'))
  })
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const rq = f(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(rq.result)
      tx.onerror = () => reject(tx.error ?? rq.error)
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    })
  } finally {
    db.close()
  }
}

export function idbWallpaperStore(): WallpaperStore {
  return {
    async get() {
      const v = await run<unknown>('readonly', (s) => s.get(KEY))
      return v instanceof Blob ? v : null
    },
    async put(blob) {
      await run('readwrite', (s) => s.put(blob, KEY))
    },
    async clear() {
      await run('readwrite', (s) => s.delete(KEY))
    },
  }
}

/** A store that keeps the picture in memory: for tests, and the fallback when IndexedDB is missing. */
export function memoryWallpaperStore(): WallpaperStore {
  let blob: Blob | null = null
  return {
    get: () => Promise.resolve(blob),
    put: (b) => ((blob = b), Promise.resolve()),
    clear: () => ((blob = null), Promise.resolve()),
  }
}

let current: WallpaperStore | null = null

/** The store in use: IndexedDB, or memory when the browser has none (private modes, tests) or the origin is shared. */
export function wallpaperStore(): WallpaperStore {
  return (current ??= typeof indexedDB === 'undefined' || memoryOnly() ? memoryWallpaperStore() : idbWallpaperStore())
}

/** Swap the store (tests). */
export function setWallpaperStore(s: WallpaperStore | null): void {
  current = s
}
