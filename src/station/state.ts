// Station page state: the EQ drawer or expanded EQ (remembered), the preview Station from a deep link, small pure helpers.
import { signal, type Signal } from '@preact/signals'
import * as share from '../share'
import type { Station } from '../core/types'
import { kv } from '../core/storage'

export const EQ_DRAWER_KEY = 'mr:v1:eq-drawer'

function loadDrawer(): boolean {
  try {
    return kv.getItem(EQ_DRAWER_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * The EQ is collapsed to its drawer line by default. Open, it fills the Visualizer area (spec §30) and its keys
 * (h/l, j/k, 0, P, s, r, d, x) apply. The choice is remembered in localStorage.
 */
export const eqDrawerOpen = signal<boolean>(loadDrawer())

export function setEqDrawer(open: boolean): void {
  eqDrawerOpen.value = open
  try {
    kv.setItem(EQ_DRAWER_KEY, open ? '1' : '0')
  } catch {
    /* private mode */
  }
}

export function toggleEqDrawer(): boolean {
  setEqDrawer(!eqDrawerOpen.peek())
  return eqDrawerOpen.peek()
}

const localPreview = signal<Station | null>(null)

/**
 * The Station a deep link (`#station=<uuid>`) asked for, shown with a big play button while nothing plays.
 * It is the shell's `previewStation` signal (src/share) when that exists, else a local one with the same shape.
 */
export function previewSignal(): Signal<Station | null> {
  const s = (share as unknown as { previewStation?: Signal<Station | null> }).previewStation
  return s && typeof s === 'object' && 'value' in s ? s : localPreview
}

/** One line of facts: codec · bitrate · country · language (tags are shown apart). Pure. */
export function stationFacts(st: Pick<Station, 'codec' | 'bitrate' | 'country' | 'countrycode' | 'language'>): string[] {
  const out: string[] = []
  if (st.codec) out.push(st.codec.toUpperCase())
  if (st.bitrate && st.bitrate > 0) out.push(`${st.bitrate} kbps`)
  const place = st.country || st.countrycode
  if (place) out.push(place)
  if (st.language) out.push(st.language)
  return out
}

/** "Artist – Track" when both are known, else the raw title, else ''. Pure. */
export function trackLine(np: { artist?: string; track?: string; title?: string }): string {
  if (np.artist && np.track) return `${np.artist} – ${np.track}`
  return np.title?.trim() || ''
}
