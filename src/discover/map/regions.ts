// Stations without coordinates, by where the map puts them (data/regions.json, made by `task density` at each release).
// Two thirds of Radio Browser has no `geo_lat`/`geo_long` (45k of 70k, 2026-12-28), so the near search, which asks for
// coordinates, never finds them: zoomed into Tokyo the map counted [116] and the list showed 3 (user, 2026-12-28).
//   - A Station whose `state` names a known place (stationPoint's city) is local there: its entry is (country code, state)
//     at that place, and a zoomed-in view fetches exactly those (`state=Tokyo&stateExact=true&has_geo_info=false`).
//   - Every other one (no state, or a state that is no known place, such as "Bayern") has no location the map knows: it is
//     counted per country (state ''), shown as "+N in Japan without a location", which runs the country search.
// Pure: no DOM, no fetch.
import type { Station } from '../../core/types'
import type { Place } from '../geobin'
import { type ApproxPoint, approxFor, cityFor } from './approx'
import { type View, inView } from './proj'

/** One group: country code, `state` as Radio Browser spells it ('' for those placed by country only), point, count, country name. */
export type RegionEntry = [cc: string, state: string, lat: number, lon: number, n: number, country: string]

/** Regions fetched per settled view at most, biggest first: a view over half of Germany asks for its eight largest. */
export const REGION_MAX_PER_VIEW = 8
/** Stations per region request. The largest region (New South Wales) had 551. */
export const REGION_LIMIT = 600

const round2 = (x: number) => Math.round(x * 100) / 100

/** Group the Stations without coordinates by region (city-placed) or by country (the rest). Biggest first. Pure. */
export function buildRegions(
  stations: readonly Pick<Station, 'geo' | 'state' | 'country' | 'countrycode'>[],
  anchors: ReadonlyMap<string, ApproxPoint>,
  cities: ReadonlyMap<string, readonly Place[]>,
): RegionEntry[] {
  const groups = new Map<string, RegionEntry>()
  for (const st of stations) {
    if (st.geo) continue
    const cc = st.countrycode?.trim().toUpperCase() ?? ''
    if (cc.length !== 2) continue // the requests go by country code
    const city = cityFor(cities, st)
    const at = city ?? approxFor(anchors, st)
    if (!at) continue
    const state = city ? st.state!.trim() : ''
    const key = `${cc}|${state}`
    const g = groups.get(key)
    if (g) g[4]++
    else groups.set(key, [cc, state, round2(at.lat), round2(at.lon), 1, at.country])
  }
  return [...groups.values()].sort((a, b) => b[4] - a[4])
}

/** The city-placed regions inside the view, biggest first, at most `max`. Pure. */
export function regionsInView(entries: readonly RegionEntry[], v: View, w: number, h: number, max = REGION_MAX_PER_VIEW): RegionEntry[] {
  const out: RegionEntry[] = []
  for (const e of entries) {
    if (!e[1] || !inView(v, w, h, e[2], e[3])) continue
    out.push(e)
    if (out.length >= max) break
  }
  return out
}

/** The countries whose Stations without a location sit (at the capital) inside the view, biggest first. Pure. */
export function countryOnlyInView(entries: readonly RegionEntry[], v: View, w: number, h: number): { cc: string; country: string; n: number }[] {
  const out: { cc: string; country: string; n: number }[] = []
  for (const e of entries) if (!e[1] && inView(v, w, h, e[2], e[3])) out.push({ cc: e[0], country: e[5], n: e[4] })
  return out
}

/** The cache key of a region request. */
export const regionKey = (e: RegionEntry) => `${e[0]}|${e[1]}`
