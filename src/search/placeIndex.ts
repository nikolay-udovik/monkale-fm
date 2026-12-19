// The populated places by name, accent-insensitive. Pure, with no app imports, so scripts (scripts/gen-density.ts) can use it.
import type { Place } from '../discover/geobin'

/** Lower-case, accents and punctuation removed, single spaces: "São  Paulo" -> "sao paulo". */
export function normalizeName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/đ/g, 'd')
    .replace(/ł/g, 'l')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export interface PlaceIndex {
  /** Sorted by population, descending. */
  places: Place[]
  byName: Map<string, Place[]>
}

export function buildPlaceIndex(places: Place[]): PlaceIndex {
  const sorted = places.slice().sort((a, b) => b.pop - a.pop)
  const byName = new Map<string, Place[]>()
  for (const p of sorted) {
    const k = normalizeName(p.name)
    if (!k) continue
    const l = byName.get(k)
    if (l) l.push(p)
    else byName.set(k, [p])
  }
  return { places: sorted, byName }
}
