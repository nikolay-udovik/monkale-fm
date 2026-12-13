// Full-screen layout state: whether the side column (now playing, Station Room, Level meter) is shown. `panel` is an ordinary
// Visualizer mode (first in the registry and the default), so there is no panel/show split any more. Spec §29.
import { signal } from '@preact/signals'
import { kv } from '../core/storage'

/** Full screen: is the side column (now playing, Station Room, Level meter) shown? Remembered across reloads; shown by default. */
export const FS_SIDE_KEY = 'mr:v1:fs-side'

function loadSide(): boolean {
  try {
    return kv.getItem(FS_SIDE_KEY) !== '0'
  } catch {
    return true
  }
}

export const fsSide = signal<boolean>(loadSide())

export function setFsSide(on: boolean): void {
  fsSide.value = on
  try {
    kv.setItem(FS_SIDE_KEY, on ? '1' : '0')
  } catch {
    /* private mode: it stays for this session */
  }
}

/** `h` in full screen: hide the side column to keep only the Visualizer, or bring it back. */
export function toggleFsSide(): boolean {
  setFsSide(!fsSide.peek())
  return fsSide.peek()
}
