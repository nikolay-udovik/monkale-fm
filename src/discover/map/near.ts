// "Stations near the view": radius and cache-key rules, and the debounced, cached, abortable fetcher.
import type { Station } from '../../core/types'
import { type View, halfDiagonalKm } from './proj'

export const NEAR_MIN_ZOOM = 4
export const NEAR_CAP_KM = 500
export const NEAR_LIMIT = 300
export const NEAR_DEBOUNCE_MS = 400
export const NEAR_TTL_MS = 10 * 60 * 1000
const NEAR_ERROR_TTL_MS = 30 * 1000
const NEAR_CACHE_MAX = 60
/** At most this many network requests per minute. */
const NEAR_MAX_PER_MIN = 12
export const RADIUS_BUCKETS = [5, 10, 20, 40, 80, 150, 250, 500] as const

export interface NearRequest {
  lat: number
  lon: number
  radiusKm: number
  key: string
}

/** Smallest bucket covering the viewport half-diagonal (plus 15%), capped at NEAR_CAP_KM. */
export function nearRadiusKm(halfDiagKm: number): number {
  const need = halfDiagKm * 1.15
  for (const b of RADIUS_BUCKETS) if (need <= b) return b
  return NEAR_CAP_KM
}

/** Cache key: the centre snapped to a grid of radius/4 and the radius bucket. Nearby views share a key. */
export function nearKey(lat: number, lon: number, radiusKm: number): string {
  const step = radiusKm / 4 / 111
  const la = Math.round(lat / step) * step
  const lo = Math.round(lon / step) * step
  return `${la.toFixed(3)},${lo.toFixed(3)},${radiusKm}`
}

/** The request for a view, or null below NEAR_MIN_ZOOM. The centre is the snapped one, so a cached entry covers the view. */
export function nearRequestFor(v: View, w: number, h: number): NearRequest | null {
  if (v.zoom < NEAR_MIN_ZOOM) return null
  const radiusKm = nearRadiusKm(halfDiagonalKm(v, w, h))
  const key = nearKey(v.lat, v.lon, radiusKm)
  const [la, lo] = key.split(',').map(Number)
  return { lat: la!, lon: lo!, radiusKm, key }
}

export type NearFetch = (lat: number, lon: number, radiusM: number, limit: number, signal?: AbortSignal) => Promise<Station[]>

interface Entry {
  stations: Station[]
  at: number
  failed: boolean
}

export interface NearFetcherOpts {
  fetch: NearFetch
  /** Called with every Station fetched so far (deduped), and the status. */
  onChange: (all: Station[], status: 'idle' | 'loading' | 'error') => void
  debounceMs?: number
  now?: () => number
}

/** Debounced, cached `stationsNear` with one in-flight request: a new request aborts the previous one. */
export function createNearFetcher(opts: NearFetcherOpts) {
  const now = opts.now ?? Date.now
  const debounceMs = opts.debounceMs ?? NEAR_DEBOUNCE_MS
  const cache = new Map<string, Entry>()
  const recent: number[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let ctrl: AbortController | null = null
  let inflightKey: string | null = null

  const publish = (status: 'idle' | 'loading' | 'error') => {
    const seen = new Map<string, Station>()
    for (const e of cache.values()) for (const s of e.stations) if (s.geo && !seen.has(s.uuid)) seen.set(s.uuid, s)
    opts.onChange([...seen.values()], status)
  }

  const run = async (req: NearRequest) => {
    const t = now()
    const hit = cache.get(req.key)
    if (hit && t - hit.at < (hit.failed ? NEAR_ERROR_TTL_MS : NEAR_TTL_MS)) {
      cache.delete(req.key)
      cache.set(req.key, hit) // LRU
      publish(hit.failed ? 'error' : 'idle')
      return
    }
    while (recent.length && t - recent[0]! > 60000) recent.shift()
    if (recent.length >= NEAR_MAX_PER_MIN) return // throttled: the next view change tries again
    recent.push(t)
    ctrl?.abort()
    const mine = new AbortController()
    ctrl = mine
    inflightKey = req.key
    publish('loading')
    try {
      const stations = await opts.fetch(req.lat, req.lon, req.radiusKm * 1000, NEAR_LIMIT, mine.signal)
      if (mine.signal.aborted) return
      cache.set(req.key, { stations, at: now(), failed: false })
      while (cache.size > NEAR_CACHE_MAX) cache.delete(cache.keys().next().value as string)
      publish('idle')
    } catch {
      if (mine.signal.aborted) return
      cache.set(req.key, { stations: [], at: now(), failed: true })
      publish('error')
    } finally {
      if (ctrl === mine) {
        ctrl = null
        inflightKey = null
      }
    }
  }

  return {
    /** Ask for Stations near this view. Below NEAR_MIN_ZOOM this cancels instead. */
    request(v: View, w: number, h: number): void {
      clearTimeout(timer)
      const req = nearRequestFor(v, w, h)
      if (!req) {
        ctrl?.abort()
        ctrl = null
        inflightKey = null
        return
      }
      if (ctrl && req.key === inflightKey) return // already on its way
      timer = setTimeout(() => void run(req), debounceMs)
    },
    cancel(): void {
      clearTimeout(timer)
      ctrl?.abort()
      ctrl = null
      inflightKey = null
    },
    cacheSize: () => cache.size,
  }
}
