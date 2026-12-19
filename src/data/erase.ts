// Settings → Data → [ erase everything ]: a fresh start, as on the first visit (user, 2026-12-19: "forget everything, a new
// identity"). Favorites, Recent, the Song log, settings, EQ profiles, saved searches, the wallpaper, the Social Persona and
// its keys, every cache and the offline copy. Asks once, then reloads: the app starts over and makes a new Persona.
import { kv } from '../core/storage'
import { log } from '../core/log'
import { askConfirm } from '../social/modals'
import { WALLPAPER_DB } from '../ui/wallpaper/store'
import { STATE_KEY } from '../core/persist'

/** Delete it all from this device. Never throws: what fails to go is logged. */
export async function eraseEverything(): Promise<void> {
  // The Android app mirrors Favorites and Recent for the car on every save of this key: an empty save empties that copy too.
  try {
    kv.setItem(STATE_KEY, JSON.stringify({ favorites: [], history: [] }))
  } catch {
    /* nothing to mirror */
  }
  kv.clearApp()
  try {
    sessionStorage.clear()
  } catch {
    /* no session storage */
  }
  try {
    if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase(WALLPAPER_DB)
  } catch (e) {
    log('data', `erase: wallpaper database: ${String(e)}`, 'warn')
  }
  try {
    if (typeof caches !== 'undefined') for (const k of await caches.keys()) await caches.delete(k)
  } catch (e) {
    log('data', `erase: Cache Storage: ${String(e)}`, 'warn')
  }
  try {
    for (const r of (await navigator.serviceWorker?.getRegistrations?.()) ?? []) await r.unregister()
  } catch (e) {
    log('data', `erase: service worker: ${String(e)}`, 'warn')
  }
}

/** Ask once, in plain words, then erase and reload. False when cancelled. */
export async function confirmEraseEverything(reload: () => void = () => location.reload()): Promise<boolean> {
  const ok = await askConfirm({
    title: 'Erase everything?',
    body: [
      'Favorites, Recent, the Song log, settings, EQ profiles, saved searches and the wallpaper are deleted from this device.',
      'Your Social Persona goes too: its name and keys. You start over as someone new.',
      'This cannot be undone. Export a backup first if you may want any of it back.',
    ],
    yes: 'Erase everything',
  })
  if (!ok) return false
  await eraseEverything()
  reload()
  return true
}
