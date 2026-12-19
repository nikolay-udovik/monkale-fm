// Station page state: the EQ drawer or expanded EQ (remembered), the preview Station from a deep link, small pure helpers.
import { signal, type Signal } from '@preact/signals'
import * as share from '../share'
import type { Station } from '../core/types'
import { kv } from '../core/storage'
import { stationsByUuid } from '../api'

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

/** Now playing shows the Station's map in place of its cover and details (Map button, `m`; `[ × close ]`, Esc or `m` again). */
export const stationMapOpen = signal(false)

export const STAGE_KEY = 'mr:v1:station-stage'

/**
 * The pages of the phone's Station player, swiped left and right: the cover, the Visualizer, the Station Room's chat (only while
 * Social mode shows chat panels), the Station's details.
 */
export const ALL_STAGES = ['cover', 'viz', 'chat', 'info'] as const
export type StageView = (typeof ALL_STAGES)[number]

/** The pages shown: the chat page only with chat panels on; no Visualizer page without audio data (`noViz`: iPhone's plain audio, or an audio-only stream). */
export function stagesFor(chat: boolean, noViz = false): readonly StageView[] {
  return ALL_STAGES.filter((s) => (s !== 'chat' || chat) && (s !== 'viz' || !noViz))
}

function loadStage(): StageView {
  try {
    const v = kv.getItem(STAGE_KEY)
    return (ALL_STAGES as readonly string[]).includes(v ?? '') ? (v as StageView) : 'cover'
  } catch {
    return 'cover'
  }
}

export const stageView = signal<StageView>(loadStage())

export function setStageView(v: StageView): void {
  stageView.value = v
  try {
    kv.setItem(STAGE_KEY, v)
  } catch {
    /* private mode */
  }
}

export const PHONE_VIZ_KEY = 'mr:v1:phone-viz-chosen'

/** The Listener saved a default Visualizer on the phone's player: then the phone no longer opens on spectrum by itself. */
export function phoneVizChosen(): boolean {
  try {
    return kv.getItem(PHONE_VIZ_KEY) === '1'
  } catch {
    return false
  }
}

export function markPhoneVizChosen(): void {
  try {
    kv.setItem(PHONE_VIZ_KEY, '1')
  } catch {
    /* private mode */
  }
}

export const SWIPE_HINT_KEY = 'mr:v1:swipe-hint'

function loadHint(): boolean {
  try {
    return kv.getItem(SWIPE_HINT_KEY) !== '1'
  } catch {
    return true
  }
}

/** "swipe" shows under the player's page dots until the Listener has swiped once. */
export const swipeHint = signal<boolean>(loadHint())

export function swipeHintDone(): void {
  if (!swipeHint.peek()) return
  swipeHint.value = false
  try {
    kv.setItem(SWIPE_HINT_KEY, '1')
  } catch {
    /* private mode */
  }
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

// ---------- the Station as Radio Browser has it now ----------

const fresh = signal<ReadonlyMap<string, Station>>(new Map())
const asked = new Set<string>()

/** Ask Radio Browser once per Station per session for its current record (a Favorite keeps the copy it was saved with). */
export function requestFresh(st: Pick<Station, 'uuid'>): void {
  const uuid = st.uuid
  if (!uuid || uuid.startsWith('url:') || asked.has(uuid)) return
  asked.add(uuid)
  stationsByUuid([uuid]).then(
    ([s]) => {
      if (s && s.uuid === uuid) fresh.value = new Map(fresh.peek()).set(uuid, s)
    },
    () => asked.delete(uuid),
  )
}

/** The newer record when one came back, else the Station as given. Its stream URL stays the given one. */
export function freshStation(st: Station): Station {
  const f = fresh.value.get(st.uuid)
  return f ? { ...f, url: st.url } : st
}
