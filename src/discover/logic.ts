// Pure helpers for the Discover page: focus cycle and filter activity.
import { genreKey } from '../search/genres'
import type { FacetKind } from '../core/types'
import { BITRATE_BUCKETS, type GeoQuery } from '../search'
import type { Region } from './map/state'

/**
 * Tab order on the Search view: query, list, then the right pane (the map; the filter column while searching). In the Live
 * view there is no query: list, the small map, the chat (spec §29); with the chat hidden, list and map.
 */
export function nextRegion(from: Region, back: boolean, live = false, searching = false, chat = true, three = false): Region {
  // Three columns (a wide window): the regions in screen order, filters on the left.
  const order: Region[] = live ? (chat ? ['list', 'map', 'chat'] : ['list', 'map']) : three ? ['query', 'filters', 'list', 'map'] : ['query', 'list', searching ? 'filters' : 'map']
  const i = Math.max(0, order.indexOf(from))
  return order[(i + (back ? -1 : 1) + order.length) % order.length]!
}

/** Is this Facet value already part of the query? */
export function activeFacet(q: GeoQuery, kind: FacetKind, value: string): boolean {
  switch (kind) {
    case 'countries':
      return q.countrycodes.includes(value.toUpperCase())
    case 'tags':
      return q.tags.some((t) => genreKey(t) === genreKey(value))
    case 'codecs':
      return q.codecs.includes(value.toLowerCase())
    case 'languages':
      return q.languages.includes(value.toLowerCase())
    case 'bitrates': {
      const b = BITRATE_BUCKETS.find((x) => x.value === value)
      if (!b) return false
      // Same ranges applyFacet writes: "<64" is br<=63, "256+" is br>=256.
      const min = value.startsWith('<') ? undefined : b.min
      const max = Number.isFinite(b.max) ? b.max : undefined
      return q.bitrateMin === min && q.bitrateMax === max
    }
  }
}
