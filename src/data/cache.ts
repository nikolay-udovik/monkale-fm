// Settings → Data → [ clear cache ]: forget what the app keeps only to be faster, after a confirmation, then reload so
// nothing in memory writes it back. Cover art found for songs, the search words, which Radio Browser server answered,
// the Stations that failed to play, the country looked up from the IP, and the offline copy of the app. Favorites,
// settings, Recent, the Song log, the EQ profiles and the Persona stay.
import { kv } from '../core/storage'
import { log } from '../core/log'
import { askConfirm } from '../social/modals'

/** The localStorage keys that are only a cache (each module's own constant: data/cache.test.ts checks they match). */
export const CACHE_KEYS = ['mr:v1:covers', 'mr:v1:vocab', 'mr:v1:api-server', 'mr:v1:play-failures', 'mr:v1:ipcc'] as const

/** Remove the cached keys and every Cache Storage cache (the service worker's offline copy). Never throws. */
export async function clearCaches(): Promise<void> {
  for (const k of CACHE_KEYS) {
    try {
      kv.removeItem(k)
    } catch (e) {
      log('data', `cache: remove ${k} failed: ${String(e)}`, 'warn')
    }
  }
  try {
    if (typeof caches !== 'undefined') for (const k of await caches.keys()) await caches.delete(k)
  } catch (e) {
    log('data', `cache: Cache Storage failed: ${String(e)}`, 'warn')
  }
}

/** Ask, then clear and reload. False when cancelled. */
export async function confirmClearCache(reload: () => void = () => location.reload()): Promise<boolean> {
  const ok = await askConfirm({
    title: 'Clear the cache?',
    body: [
      'This removes the cover art found for songs, the search words, the chosen Radio Browser server and the offline copy of the app. They come back as you use it.',
      'Favorites, settings, Recent, the Song log and the EQ profiles stay. The app reloads.',
    ],
    yes: 'Clear cache',
  })
  if (!ok) return false
  await clearCaches()
  reload()
  return true
}
