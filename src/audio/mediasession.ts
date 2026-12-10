// Media Session: lock-screen / media-key metadata and handlers, driven by nowPlaying and cover.
import { effect } from '@preact/signals'
import { cover, nowPlaying } from '../core/store'
import { next, pause, prev, resume, stop } from './engine'

let started = false

export function initMediaSession(): void {
  if (started || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  started = true
  const ms = navigator.mediaSession
  const handlers: Array<[MediaSessionAction, () => void]> = [
    ['play', resume],
    ['pause', pause],
    ['stop', stop],
    ['nexttrack', next],
    ['previoustrack', prev],
  ]
  for (const [action, fn] of handlers) {
    try {
      ms.setActionHandler(action, fn)
    } catch {
      /* action unsupported */
    }
  }
  effect(() => {
    const np = nowPlaying.value
    const c = cover.value
    if (!np.station || np.state === 'idle') {
      ms.metadata = null
      ms.playbackState = 'none'
      return
    }
    const name = np.station.name
    // The cover first; the Station's favicon, then the app icon, when there is none.
    const art = c?.url ?? np.station.favicon
    ms.metadata = new MediaMetadata({
      title: np.track || name,
      artist: np.artist || name,
      album: 'monkale-fm',
      artwork: art ? [{ src: art, sizes: '512x512' }] : [{ src: new URL('./icons/icon-512.png', document.baseURI).href, sizes: '512x512', type: 'image/png' }],
    })
    ms.playbackState = np.state === 'paused' ? 'paused' : np.state === 'error' ? 'none' : 'playing'
  })
}
