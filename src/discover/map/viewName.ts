// The name of what the map shows, for the search bar's "in view · …" (user, 2026-12-20: a whole continent on screen said
// "Luxembourg", the country nearest the centre). Pure.
import type { Place } from '../geobin'
import { CONTINENT } from './continents'
import { project, worldPx, type View } from './proj'

/** A view wider than this many degrees of longitude shows more than a country: it is named by its continent(s). */
export const CONTINENT_SPAN_DEG = 45
/** A continent that holds at least this share of the places in view names the view alone. */
export const NAME_SHARE = 0.6
/** From this zoom the nearest city is named too: "Moscow, Russia". */
export const CITY_ZOOM = 48

/** Degrees of longitude the view spans. Pure. */
export function spanDeg(v: View, w: number, h: number): number {
  return (w / worldPx(v.zoom, w, h)) * 360
}

/**
 * What the view shows. Wide (more than CONTINENT_SPAN_DEG): the continent most of the places in view are on, else the two
 * that hold most of them ("Europe · Africa"). Narrower: the country of the place nearest the centre, and close in that place
 * too ("Moscow, Russia"). Null with no places loaded.
 */
export function viewName(places: readonly Place[] | null, v: View, w: number, h: number): string | null {
  if (!places || places.length === 0) return null
  const c = Math.cos((v.lat * Math.PI) / 180)
  let nearest: Place | null = null
  let nd = Infinity
  for (const p of places) {
    const dx = (p.lon - v.lon) * c
    const dy = p.lat - v.lat
    const d = dx * dx + dy * dy
    if (d < nd) {
      nd = d
      nearest = p
    }
  }
  if (!nearest) return null
  const country = nearest.country || nearest.name
  if (spanDeg(v, w, h) <= CONTINENT_SPAN_DEG) return v.zoom >= CITY_ZOOM && nearest.country ? `${nearest.name}, ${nearest.country}` : country
  const continents = new Map<string, number>()
  let n = 0
  for (const p of places) {
    const cont = CONTINENT[p.country]
    if (!cont) continue
    const pt = project(v, w, h, p.lat, p.lon)
    if (pt.x < 0 || pt.x > w || pt.y < 0 || pt.y > h) continue
    continents.set(cont, (continents.get(cont) ?? 0) + 1)
    n++
  }
  const ranked = [...continents].sort((a, b) => b[1] - a[1])
  if (ranked.length === 0) return CONTINENT[nearest.country] ?? country
  if (ranked.length === 1 || ranked[0]![1] / n >= NAME_SHARE) return ranked[0]![0]
  return `${ranked[0]![0]} · ${ranked[1]![0]}`
}
