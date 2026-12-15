// iPhone and iPad: play on the plain <audio> element only, with no Web Audio. Safari gives Web Audio silence for many live
// streams (WebKit 180696) and silences it when the phone locks, and iOS ignores a page's volume (the hardware buttons rule).
// So there the app is a clean player: no Visualizer, EQ, Recording or volume slider, and the lock screen keeps working.
// Android and desktop are not touched. A signal, so tests can turn it on.
import { signal } from '@preact/signals'
import { isIOS } from '../ui/install'

function detect(): boolean {
  return typeof navigator !== 'undefined' && isIOS({ ua: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints })
}

/** iPhone or iPad: plain audio only. */
export const plainAudio = signal<boolean>(detect())
