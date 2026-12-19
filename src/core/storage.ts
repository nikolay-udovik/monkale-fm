// The one door to localStorage. On a shared gateway path (see origin.ts) the origin belongs to every site on that
// gateway, so nothing is written there: the same API works on an in-memory map that dies with the tab.
import { onSharedGateway } from './origin'

const mem = new Map<string, string>()
let forced: boolean | null = null

/** True when nothing is persisted: a shared gateway path, or forced (tests). */
export function memoryOnly(): boolean {
  return forced ?? onSharedGateway()
}

/** Test hook: `true`/`false` force the mode, `null` goes back to detecting it. */
export function setMemoryOnly(v: boolean | null): void {
  forced = v
  if (v !== false) mem.clear()
}

export const kv = {
  getItem(key: string): string | null {
    if (memoryOnly()) return mem.get(key) ?? null
    return localStorage.getItem(key)
  },
  setItem(key: string, value: string): void {
    if (memoryOnly()) mem.set(key, value)
    else localStorage.setItem(key, value)
  },
  removeItem(key: string): void {
    if (memoryOnly()) mem.delete(key)
    else localStorage.removeItem(key)
  },
  /** Remove every key this app keeps (they all start with `mr:`); other sites' keys on a shared origin stay. */
  clearApp(): void {
    if (memoryOnly()) {
      for (const k of [...mem.keys()]) if (k.startsWith('mr:')) mem.delete(k)
      return
    }
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k?.startsWith('mr:')) localStorage.removeItem(k)
    }
  },
}
