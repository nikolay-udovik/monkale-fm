// "Zoom = list": which Stations the map rectangle holds, in what order, and how j/k step through them. Pure. Spec §26.
import type { Station } from '../../core/types'
import { haversineKm } from '../../search/geo'
import { inView, type View } from './proj'

/** Above this zoom the map is "zoomed in" and the list follows it. At or below it (world view) the list shows the search results. */
export const ZOOMED_IN = 1.1
/** The list shows at most this many Stations in view. */
export const IN_VIEW_CAP = 500

export const isZoomedIn = (v: View): boolean => v.zoom > ZOOMED_IN

/** Stations with coordinates inside the view rectangle, deduped by uuid (the first source wins), nearest to the centre first. */
export function stationsInView(
  sources: readonly (readonly Station[])[],
  v: View,
  w: number,
  h: number,
  cap = IN_VIEW_CAP,
  approx?: ReadonlyMap<string, { lat: number; lon: number }>,
): Station[] {
  const seen = new Set<string>()
  const out: { s: Station; d: number }[] = []
  const centre = { lat: v.lat, lon: v.lon }
  for (const list of sources) {
    for (const s of list) {
      // Without coordinates, a Station counts at its approximate point when `approx` has one (a search's results).
      const g = s.geo ?? approx?.get(s.uuid)
      if (!g || seen.has(s.uuid)) continue
      seen.add(s.uuid)
      if (inView(v, w, h, g.lat, g.lon)) out.push({ s, d: haversineKm(centre, g) })
    }
  }
  out.sort((a, b) => a.d - b.d)
  return out.slice(0, cap).map((x) => x.s)
}

/**
 * The Station one step from `current` in `list` (j: +1, k: -1), stopping at the ends. With nothing selected, or a
 * selection that is not in the list, the first Station. Null for an empty list.
 */
export function stepStation(list: readonly Station[], current: string | null, dir: 1 | -1): Station | null {
  if (list.length === 0) return null
  const i = current ? list.findIndex((s) => s.uuid === current) : -1
  if (i < 0) return list[0]!
  return list[Math.max(0, Math.min(list.length - 1, i + dir))]!
}

/** `8×`, `1.6×`, `128×`: the zoom as the list header shows it. */
export function zoomLabel(zoom: number): string {
  const z = zoom >= 10 ? Math.round(zoom) : Math.round(zoom * 10) / 10
  return `${z}×`
}

/**
 * The list header: `in view · 8× · 37 Stations` while zoomed in. Otherwise it says what the number is, since the directory holds
 * tens of thousands of Stations and a search fetches a page at a time: `top 500+ by votes` (empty query; `+` while more pages
 * exist), `1000+ matches` (more pages exist), `results · 120 Stations`. Short: a half-screen window has no room for more
 * (user, 2026-12-23: "first 1000 matches · more as you scroll" was too long).
 */
export function listHeader(zoomedIn: boolean, zoom: number, count: number, kind: 'results' | 'top' | 'capped' = 'results', more = false): string {
  const n = `${count} ${count === 1 ? 'Station' : 'Stations'}`
  if (zoomedIn) return `in view · ${zoomLabel(zoom)} · ${n}`
  if (kind === 'top') return `top ${count}${more ? '+' : ''} by votes`
  if (kind === 'capped') return `${count}+ matches`
  return `results · ${n}`
}
