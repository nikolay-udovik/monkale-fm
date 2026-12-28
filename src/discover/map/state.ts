// Shared Discover state: the map view, data loading, near-view Stations,
// the list source, and the list <-> map selection sync. Module-level, so the view survives tab switches.
import { computed, effect, signal } from '@preact/signals'
import { playStation } from '../../audio'
import { stationsByUuid, stationsInRegion, stationsNear } from '../../api'
import { account, cursors, favorites, history, lastQuery, listeners, mutes, nowPlaying, results, setCursor, setStatus, settings } from '../../core/store'
import type { Station } from '../../core/types'
import { type LiveSelf, knownStations, liveGroups as buildLiveGroups, liveStation, missingUuids } from '../live'
import { log } from '../../core/log'
import { flyMapTo, haversineKm, mapTarget } from '../../search/geo'
import { parseQuery } from '../../search/query'
import { compileFilter, sortStations } from '../../search/filter'
import { buildPlaceIndex, loadPlaces, resolvePlace } from '../../search/places'
import { searchFocus } from '../../ui/state'
import { mobile, viewport } from '../../ui/mobile'
import { chatPanelsOn } from '../../social/panels'
import { myCountry } from '../../social/country'
import { isPublicStation } from '../../social/nostr-events'
import { LISTENING_STATES } from '../../social/presence'
import { refreshPresence } from '../../social/engine'
import type { Place } from '../geobin'
import { type Admin1, type GeoData, type GeoPaths, buildGeoPaths, loadAdmin1, loadGeoData } from './geodata'
import { type ApproxPoint, buildCountryAnchors, stationPoint } from './approx'
import { NEAR_MIN_ZOOM, NEAR_TTL_MS, createNearFetcher } from './near'
import { REGION_LIMIT, type RegionEntry, countryOnlyInView, regionKey, regionsInView } from './regions'
import { type DensityCell, decodeDensity } from './density'
import { fetchWithTimeout } from '../../core/util'
import {
  type View,
  clampView,
  inView,
  panBy,
  viewBounds,
  zoomAt,
  zoomForRadius,
} from './proj'
import { isZoomedIn, stationsInView, stepStation } from './inview'
import { viewName } from './viewName'

export const WORLD_VIEW: View = { zoom: 1, lat: 25, lon: 15 }

export const mapView = signal<View>(WORLD_VIEW)
export const mapSize = signal({ w: 800, h: 600 })
/** How long the view must rest before the "in view" list follows it. */
export const SETTLE_MS = 150
/** The view 150 ms after the last change: the "in view" list and the header use it. */
export const settledView = signal<View>(WORLD_VIEW)
export const geoData = signal<GeoData | null>(null)
export const geoPaths = signal<GeoPaths | null>(null)
export const placeList = signal<Place[] | null>(null)
/** Country -> its approximate point (capital), from the loaded places: the fallback for a Station without coordinates. */
const countryAnchors = computed(() => (placeList.value ? buildCountryAnchors(placeList.value) : null))
/** Place name -> places, from the loaded places: a Station's `state` is often its city, a closer point than the capital. */
const cityIndex = computed(() => (placeList.value ? buildPlaceIndex(placeList.value).byName : null))
export const nearStations = signal<Station[]>([])
export const nearStatus = signal<'idle' | 'loading' | 'error'>('idle')
export const mapLabel = signal<string>('')
/**
 * Desktop Search view: the Listener is searching (typing in or focusing the query). The right pane is then the filter
 * column instead of the map; Esc leaves it and the map returns, results kept. Spec §27.
 */
export const searching = signal(false)
/** Phone Search view: is the filter sheet open (the `[ filters ]` toggle)? */
export const filtersOpen = signal(false)
/** Desktop Search view: is the map showing on the right? (Not while searching.) Zoom and pan are kept either way. */
export const mapOpen = computed(() => filterColumn.value || !searching.value)

/** A window at least this wide (css px) shows Discover in three columns. Narrower, the Map │ Filters tabs share the right pane. */
export const WIDE_DISCOVER_PX = 1360
/**
 * Desktop, Search view, a wide window: Filters | Stations | Map, all three on screen (user, 2026-12-19). Typing then no longer
 * swaps the map for the filters: both are there.
 */
export const filterColumn = computed(() => !mobile.value && viewport.value.w >= WIDE_DISCOVER_PX && discoverView.value === 'search')
/** Phone layout: which of the two Discover views is showing (List | Map). */
export const mobilePane = signal<'list' | 'map' | 'chat'>('list')

/** Phone: the map shows this Station (selected, zoomed to its region). The list is the page; the map is one tap away. */
export function showOnMap(st: { uuid: string; geo?: { lat: number; lon: number } | null }): void {
  if (!st.geo) return
  selectedUuid.value = st.uuid
  const v = mapView.peek()
  moveTo({ ...v, zoom: Math.max(v.zoom, 6), lat: st.geo.lat, lon: st.geo.lon })
  mobilePane.value = 'map'
}

/** Phone: back from the map or a chat to the list. The map stays where it is: zoomed in, the list is what it shows ([ × ] zooms out). */
export function backToList(): void {
  mobilePane.value = 'list'
}
export type Region = 'query' | 'list' | 'map' | 'filters' | 'chat'
/** True while the query input has the keyboard. Otherwise the shell's `searchFocus` says which pane does. */
export const queryFocus = signal(false)
export const discoverRegion = computed<Region>(() => (queryFocus.value ? 'query' : searchFocus.value))

export function setRegion(r: Region): void {
  queryFocus.value = r === 'query'
  if (r !== 'query') searchFocus.value = r
  if (r === 'map') leaveSearching() // the map is back, so the filter column is closed
  if (r === 'filters' || r === 'query') setSearching(true)
}

/** Enter searching mode (desktop): the right pane becomes the filter column. On a phone the sheet has its own toggle. */
export function setSearching(on: boolean): void {
  if (on) {
    if (mobile.peek() || discoverView.peek() !== 'search') return
    searching.value = true
    return
  }
  leaveSearching()
}

/** Leave searching mode: the filter column (or sheet) closes and the map returns. The results stay. */
export function leaveSearching(): void {
  searching.value = false
  filtersOpen.value = false
  if (searchFocus.peek() === 'filters') searchFocus.value = 'list'
}

/**
 * `f`, `→` from the list and the `[f] Filters` tab: the right pane shows the filters (with the keys) instead of the map.
 * Already there: it stays (`m` is the map, `s` the list). Search view only; Live has no filters.
 */
export function showFilters(): void {
  if (discoverView.peek() !== 'search') return
  setSearching(true)
  setRegion('filters')
}

/**
 * A search the Listener ran (Enter in the query, a saved search, `:search`). The map stays where it is: zoomed into an area,
 * the search is in that area, and the search bar says so ("◎ in view · Warsaw, Poland"); `[ × reset ]` searches the whole
 * world (user, 2026-12-19: "I need to look at exactly this area; if I don't, I can reset"). A `near:` search moves the map.
 */
export function onUserSearch(_query: string): void {}
export const selectedUuid = signal<string | null>(null)
export const hoverUuid = signal<string | null>(null)
export const mapNow = signal(Date.now())

export function setMapSize(w: number, h: number): void {
  const s = mapSize.peek()
  if (s.w === w && s.h === h) return
  mapSize.value = { w, h }
  mapView.value = clampView(mapView.peek(), w, h)
}

// ---------- view changes: instant (spec §18.7, no easing) ----------

/** Set the view now. */
export function setView(v: View): void {
  const { w, h } = mapSize.peek()
  mapView.value = clampView(v, w, h)
}

/** Jump to a view. Zoom, pan and fly-to redraw at once; the map never glides. */
export function moveTo(target: View): void {
  setView(target)
}

export function zoomBy(factor: number, px?: number, py?: number): void {
  const { w, h } = mapSize.peek()
  moveTo(zoomAt(mapView.peek(), w, h, px ?? w / 2, py ?? h / 2, factor))
}

/** Wheel and pinch zoom: the point under the cursor stays put. */
export function wheelZoom(factor: number, px: number, py: number): void {
  const { w, h } = mapSize.peek()
  setView(zoomAt(mapView.peek(), w, h, px, py, factor))
}

export function dragPan(dx: number, dy: number): void {
  const { w, h } = mapSize.peek()
  setView(panBy(mapView.peek(), w, h, dx, dy))
}

/** Pan by a fraction of the viewport (keys). */
export function panFraction(fx: number, fy: number): void {
  const { w, h } = mapSize.peek()
  moveTo(panBy(mapView.peek(), w, h, -fx * w, -fy * h))
}

export function resetView(): void {
  moveTo(WORLD_VIEW)
}

/**
 * Where a Station is, as well as the loaded places can tell: its coordinates, else its city, else its country (`approx`).
 * Null when it has no place, or (without coordinates) until the places load. Reads signals: a component redraws when they load.
 */
export function stationSpot(st: Station): ReturnType<typeof stationPoint> {
  return stationPoint(countryAnchors.value, st, cityIndex.value)
}

/** The Station can be put on a map: coordinates, or at least a country. */
export function hasSpot(st: Pick<Station, 'geo' | 'country' | 'countrycode'>): boolean {
  return !!(st.geo || st.country?.trim() || st.countrycode?.trim())
}

/** Zoom `P` flies to: the region around a Station or its city; only its country known, the country. */
export const PLAYING_ZOOM = 16
export const PLAYING_COUNTRY_ZOOM = 6

/**
 * `P` on Discover and the `[P] playing` / `▶` map buttons: the map shows the Station that plays, at its coordinates, else
 * its city, else its country (`approx.`), zoomed in so its neighbours show too (user, 2026-12-19). On a phone the Map pane
 * opens; on the desktop the map comes back (the filter column closes) and gets the keys. False when nothing plays or the
 * Station has no place at all.
 */
export function showPlayingOnMap(): boolean {
  const st = nowPlaying.peek().station
  if (!st) {
    setStatus('Nothing playing', 'warn')
    return false
  }
  const at = stationPoint(countryAnchors.peek(), st, cityIndex.peek())
  if (!at) {
    setStatus(`${st.name.trim()}: Radio Browser has no place for it`, 'warn')
    return false
  }
  const zoom = at.approx && !at.place ? PLAYING_COUNTRY_ZOOM : PLAYING_ZOOM
  moveTo({ zoom: Math.max(mapView.peek().zoom, zoom), lat: at.lat, lon: at.lon })
  selectedUuid.value = st.uuid
  if (mobile.peek()) mobilePane.value = 'map'
  else setRegion('map') // the filter column closes, the map has the keys
  return true
}

/** The map is zoomed in above the world view (its list then shows what is in view): something `[ × reset ]` undoes. */
export const mapZoomed = computed(() => isZoomedIn(mapView.value))

/**
 * A row was selected in the list: bring its Station into sight. Search view: the zoom never changes (it would change the
 * list), the map only pans when the Station is outside the rectangle, and at world view nothing moves. Zoomed in, the list
 * holds the Stations in the rectangle, so a row from it never moves the map: a pan would re-centre the list and drop most of
 * it (the furthest rows sit near the edge; with an edge margin, stepping to them made the map jump and the list shrink). Live view: the small
 * map always centres on the Station and zooms to at least 6 (spec §29).
 */
export function flyToStation(st: Station): void {
  const live = liveNowOn.peek()
  // A Station without coordinates flies to its approximate point: its city, else its country.
  const at = stationPoint(countryAnchors.peek(), st, cityIndex.peek())
  if (!at) return
  const v = mapView.peek()
  const { w, h } = mapSize.peek()
  if (live) {
    if (v.zoom >= 6 && Math.abs(v.lat - at.lat) < 1e-6 && Math.abs(v.lon - at.lon) < 1e-6) return
    moveTo({ zoom: Math.max(v.zoom, 6), lat: at.lat, lon: at.lon })
    return
  }
  if (!isZoomedIn(v) || inView(v, w, h, at.lat, at.lon)) return
  moveTo({ zoom: v.zoom, lat: at.lat, lon: at.lon })
}

// ---------- targets: near: searches and :goto ----------

effect(() => {
  const t = mapTarget.value
  if (!t) return
  const { w, h } = mapSize.peek()
  // Fit the radius on the short axis too, so Stations at its edge are not clipped.
  const zoom = t.radiusKm ? zoomForRadius(t.radiusKm * 1.4, t.lat, w, h) : 128
  mapLabel.value = t.label ?? ''
  labelAt = { lat: t.lat, lon: t.lon }
  moveTo({ zoom, lat: t.lat, lon: t.lon })
})

// The place's name in the map header goes once the place has left the view, or the map is back at the world (user,
// 2026-12-20: "Moscow, Russia" stayed over the whole world after :goto Moscow).
let labelAt: { lat: number; lon: number } | null = null
effect(() => {
  const v = settledView.value
  if (!labelAt) return
  const { w, h } = mapSize.peek()
  if (isZoomedIn(v) && inView(v, w, h, labelAt.lat, labelAt.lon)) return
  mapLabel.value = ''
  labelAt = null
})

/** Move the map to a city by name (populated places) or "lat,lon". Resolves false when unknown. */
export async function gotoPlace(query: string): Promise<boolean> {
  const q = query.trim()
  if (!q) return false
  const r = await resolvePlace(q)
  if (!r) return false
  flyMapTo(r.lat, r.lon, 100, r.label)
  return true
}

// ---------- data ----------

let dataStarted = false

/** Fetch land, borders and places once (first Discover open). The 1 degree mask is the fallback meanwhile. */
export function ensureMapData(): void {
  if (dataStarted) return
  dataStarted = true
  loadGeoData().then(
    (d) => {
      geoData.value = d
      geoPaths.value = buildGeoPaths(d)
    },
    () => (dataStarted = false),
  )
  loadPlaces().then(
    (p) => (placeList.value = p.places),
    () => undefined,
  )
  void loadDensity()
  void loadRegions()
}

export { ADMIN1_NAMES_ZOOM, ADMIN1_ZOOM } from './zoomLevels'
export const admin1 = signal<Admin1 | null>(null)
let admin1Started = false

/** Fetch the state and province data once, the first time the map zooms in. */
export function ensureAdmin1(): void {
  if (admin1Started) return
  admin1Started = true
  loadAdmin1().then(
    (d) => (admin1.value = d),
    () => (admin1Started = false),
  )
}

/** How many Stations sit in each 0.5° cell (data/density.bin, made at release). Null until loaded, or when the file is missing (a dev build). */
export const densityCells = signal<DensityCell[] | null>(null)
export const DENSITY_URL = './data/density.bin'

async function loadDensity(): Promise<void> {
  try {
    const res = await fetchWithTimeout(DENSITY_URL, { timeoutMs: 15000 })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const cells = decodeDensity(new Uint8Array(await res.arrayBuffer()))
    densityCells.value = cells.length ? cells : null
    log('map', `density: ${cells.length} cells`)
  } catch (e) {
    log('map', `density.bin not loaded (${e instanceof Error ? e.message : String(e)}): the map shows only what it fetched`, 'debug')
  }
}

// ---------- Stations without coordinates, by region (src/discover/map/regions.ts) ----------

/** Where the Stations without coordinates are (data/regions.json, made at release). Null until loaded, or in a dev build. */
export const regionEntries = signal<RegionEntry[] | null>(null)
export const REGIONS_URL = './data/regions.json'

async function loadRegions(): Promise<void> {
  try {
    const res = await fetchWithTimeout(REGIONS_URL, { timeoutMs: 15000 })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as unknown
    if (!Array.isArray(data)) throw new Error('not a list')
    regionEntries.value = data.filter((e): e is RegionEntry => Array.isArray(e) && e.length === 6 && typeof e[0] === 'string' && typeof e[1] === 'string' && typeof e[2] === 'number' && typeof e[3] === 'number' && typeof e[4] === 'number')
    log('map', `regions: ${regionEntries.value.length} groups of Stations without coordinates`)
  } catch (e) {
    log('map', `regions.json not loaded (${e instanceof Error ? e.message : String(e)}): Stations without coordinates are not fetched for a zoomed-in view`, 'debug')
  }
}

/** The Stations without coordinates fetched for the regions in zoomed-in views (all fetched this session, deduped). */
export const regionStations = signal<Station[]>([])
const regionCache = new Map<string, { stations: Station[]; at: number }>()
const regionAsked = new Set<string>()

function publishRegions(): void {
  const seen = new Map<string, Station>()
  for (const e of regionCache.values()) for (const s of e.stations) if (!s.geo && !seen.has(s.uuid)) seen.set(s.uuid, s)
  regionStations.value = [...seen.values()]
}

/** Fetch the regions in the settled view that are not cached yet, one at a time (a few per view, biggest first). */
async function fetchRegions(list: RegionEntry[]): Promise<void> {
  for (const e of list) {
    const k = regionKey(e)
    const hit = regionCache.get(k)
    if ((hit && Date.now() - hit.at < NEAR_TTL_MS) || regionAsked.has(k)) continue
    regionAsked.add(k)
    try {
      const stations = await stationsInRegion(e[0], e[1], REGION_LIMIT)
      regionCache.set(k, { stations, at: Date.now() })
      publishRegions()
    } catch (err) {
      log('map', `region ${k}: ${err instanceof Error ? err.message : String(err)}`, 'debug')
    } finally {
      regionAsked.delete(k)
    }
  }
}

/** The countries in the zoomed-in view whose Stations have no location the map knows (the list's "+N in Japan" rows). */
export const countryOnlyRows = computed(() => {
  const entries = regionEntries.value
  const v = settledView.value
  const { w, h } = mapSize.value
  if (!entries || !isZoomedIn(v) || !w || !h) return []
  return countryOnlyInView(entries, v, w, h)
})

/** The region Stations that match the search (all of them without one). */
export const regionMatching = computed<Station[]>(() => {
  const st = regionStations.value
  if (!searchActive.value) return st
  const keep = compileFilter(mapQuery.value)
  return st.filter(keep)
})

/** The region Stations at their city (the point regions.json grouped them by). */
export const regionApprox = computed(() => {
  const out = new Map<string, ApproxPoint>()
  const anchors = countryAnchors.value
  if (!anchors) return out
  const cities = cityIndex.value
  for (const st of regionStations.value) {
    const at = stationPoint(anchors, st, cities)
    if (at) out.set(st.uuid, { lat: at.lat, lon: at.lon, country: at.country ?? '', ...(at.place ? { place: at.place } : {}) })
  }
  return out
})

// ---------- near-view Stations ----------

const fetcher = createNearFetcher({
  fetch: stationsNear,
  onChange: (all, status) => {
    nearStations.value = all
    nearStatus.value = status
  },
})

/** Ask for Stations around the current view (debounced and cached inside). */
export function requestNear(): void {
  const { w, h } = mapSize.peek()
  fetcher.request(mapView.peek(), w, h)
}

export function cancelNear(): void {
  fetcher.cancel()
}

// settled view
let settleTimer: ReturnType<typeof setTimeout> | undefined
effect(() => {
  const v = mapView.value
  clearTimeout(settleTimer)
  settleTimer = setTimeout(() => (settledView.value = v), SETTLE_MS)
})

// ---------- layers ----------

/** Stations that have coordinates, from every source, by uuid. */
export const geoIndex = computed(() => {
  const m = new Map<string, Station>()
  const add = (s: Station | null | undefined) => {
    if (s?.geo && !m.has(s.uuid)) m.set(s.uuid, s)
  }
  for (const s of results.value) add(s)
  for (const s of nearStations.value) add(s)
  for (const f of favorites.value) add(f.station)
  for (const h of history.value) add(h.station)
  add(nowPlaying.value.station)
  for (const s of liveExtra.value) add(s)
  return m
})

/** The Station we play and announce (Social mode on), or null. A Station imported from a file or link is private: never announced. */
const listeningNow = computed<Station | null>(() => {
  const np = nowPlaying.value
  return settings.value.socialEnabled && np.station && LISTENING_STATES.has(np.state) ? np.station : null
})

/** Us in Discover → Live, from local state: Persona, shared country and what plays. Null while Social mode is off. */
export const liveSelf = computed<LiveSelf | null>(() => {
  const acc = account.value
  if (!settings.value.socialEnabled || !acc) return null
  const st = listeningNow.value
  const shown = st && isPublicStation(st.uuid) ? st : null
  return { pubkey: acc.pubkey, label: acc.label, cc: myCountry.value, station: shown ? { uuid: shown.uuid, name: shown.name, url: shown.url } : null }
})

/** We play a Station that is not announced (private), so Live cannot show us in a group. */
export const livePrivate = computed(() => !!listeningNow.value && !liveSelf.value?.station)

/** Stations Listeners play (Social mode on, mutes applied): the Live view and the map counts. Ours is first, with us in it. */
export const liveGroups = computed(() =>
  settings.value.socialEnabled ? buildLiveGroups(listeners.value, new Set(mutes.value), account.value?.pubkey, liveSelf.value) : [],
)


/** Stations inside the settled viewport (results plus near-fetched), nearest to the centre first. */
/** The query the map follows: the last search the Listener ran, parsed. */
const mapQuery = computed(() => parseQuery(lastQuery.value))

/**
 * A search or a filter is on (words, country, genre, language, codec, bitrate, `near:`...): the map and its list show only what
 * matches (user, 2026-12-19). A sort alone (or a limit) is no search: it reorders what is there, it does not take any of it away.
 */
export const searchActive = computed(() => {
  const q = mapQuery.value
  return !!(
    q.name.trim() ||
    q.tags.length ||
    q.countrycodes.length ||
    q.country ||
    q.languages.length ||
    q.codecs.length ||
    q.bitrateMin != null ||
    q.bitrateMax != null ||
    q.votesMin != null ||
    q.clicksMin != null ||
    q.httpsOnly ||
    q.geoOnly ||
    q.hls != null ||
    q.favOnly ||
    q.near
  )
})

/** The Stations near the view that match the search (all of them without one): a zoomed-in search covers the area, not only its top results. */
export const nearMatching = computed<Station[]>(() => {
  const near = nearStations.value
  if (!searchActive.value) return near
  const keep = compileFilter(mapQuery.value)
  return near.filter(keep)
})

/** What the map plots and the in-view list draws from: the results and the Stations near the view (those that match, with a search). */
function mapSources(): Station[][] {
  return [results.value, nearMatching.value, regionMatching.value]
}

/** A search's results without coordinates, at their city or country, so they are on the map too. */
export const resultApprox = computed(() => {
  const out = new Map<string, ApproxPoint>()
  const anchors = countryAnchors.value
  if (!anchors || !searchActive.value) return out
  const cities = cityIndex.value
  for (const st of results.value) {
    if (st.geo) continue
    const at = stationPoint(anchors, st, cities)
    if (at) out.set(st.uuid, { lat: at.lat, lon: at.lon, country: at.country ?? '', ...(at.place ? { place: at.place } : {}) })
  }
  return out
})

/** Approximate points the in-view list places Stations without coordinates at: a search's results, then the region Stations. */
const listApprox = computed(() => {
  const r = regionApprox.value
  if (!r.size) return resultApprox.value
  const out = new Map<string, ApproxPoint>(r)
  for (const [k, p] of resultApprox.value) out.set(k, p)
  return out
})

/** The Stations in view, nearest the centre first, or in the order the Listener picked (sort:clicks and so on). */
export const inViewList = computed<Station[]>(() => {
  const { w, h } = mapSize.value
  const list = stationsInView(mapSources(), settledView.value, w, h, undefined, listApprox.value)
  const sort = mapQuery.value.sort
  return sort.length ? sortStations(list, sort) : list
})

/** Discover's two views, switched at the top: `Search` and `◉ Live`. Module-level, so it is remembered for the session. */
export type DiscoverViewId = 'search' | 'live'
export const discoverView = signal<DiscoverViewId>('search')
export const liveNowOn = computed(() => discoverView.value === 'live')

/**
 * Each view keeps its own map: Live flies to every Station it selects, and Search came back zoomed into the last one's town
 * (user, 2026-12-21: "I went back to search and I am in view in Versailles"). Live opens where it was left; at first, where
 * Search was.
 */
const viewOf: Partial<Record<DiscoverViewId, View>> = {}

export function setDiscoverView(v: DiscoverViewId): void {
  if (v === 'live' && !settings.peek().socialEnabled) v = 'search' // Live exists only with Social mode on
  const was = discoverView.peek()
  if (was === v) return
  viewOf[was] = mapView.peek()
  const back = viewOf[v]
  if (back) {
    setView(back)
    clearTimeout(settleTimer)
    settledView.value = mapView.peek() // the list follows at once, not 150 ms later from the other view's map
  }
  discoverView.value = v
  setCursor('discover', 0)
  if (v === 'live') leaveSearching()
  if (v === 'search' && searchFocus.peek() === 'chat') searchFocus.value = 'list'
  queryFocus.value = false
  if (v === 'search' && mobilePane.peek() === 'chat') mobilePane.value = 'list'
}

export function toggleDiscoverView(): void {
  setDiscoverView(discoverView.peek() === 'live' ? 'search' : 'live')
}

/** Social mode switched off while Live is showing: back to Search (Live has no view without it). */
effect(() => {
  if (!settings.value.socialEnabled && discoverView.peek() === 'live') setDiscoverView('search')
})

/** `r` in Live, `:live refresh`, `[r] refresh`: ask the relays for Presence again. */
export function refreshLive(): boolean {
  if (!settings.peek().socialEnabled) {
    setStatus('Social mode is off: turn it on to see who is listening', 'warn')
    return false
  }
  if (!refreshPresence()) {
    setStatus('Social mode is connecting: try again in a moment', 'warn')
    return false
  }
  setStatus('refreshing Live…', 'info')
  return true
}

/** Live Stations fetched from Radio Browser by uuid, so they carry coordinates for the map. */
export const liveExtra = signal<Station[]>([])
const askedLive = new Set<string>()

/** Fetch the Stations the Live list holds no details for (once each, capped). Failures are ignored: the row stays list-only. */
export async function fetchLiveStations(): Promise<void> {
  const known = knownStations(favorites.peek(), history.peek(), [...results.peek(), ...nearStations.peek()], nowPlaying.peek().station, liveExtra.peek())
  const ids = missingUuids(liveGroups.peek(), known, askedLive)
  if (ids.length === 0) return
  for (const id of ids) askedLive.add(id)
  try {
    const found = await stationsByUuid(ids)
    if (found.length) liveExtra.value = [...liveExtra.peek(), ...found]
  } catch {
    /* offline or API down: the rows stay list-only */
  }
}

/**
 * Stations other Listeners play, most Listeners first. A Station we already hold in full (results, near the map,
 * Favorites, History, the one playing) comes with its details and coordinates; any other is a bare row
 * (list only, since the map needs coordinates).
 */
export const liveNowList = computed<Station[]>(() => {
  const known = knownStations(favorites.value, history.value, [...results.value, ...nearStations.value], nowPlaying.value.station, liveExtra.value)
  return liveGroups.value.map((g) => liveStation(g, known))
})

/**
 * Approximate points (the Station's city, else its country's capital) for the Stations the map plots that carry no
 * coordinates: those Listeners play, the selected one (a search result, before it plays: user, 2026-12-19) and the one we
 * play. Only Stations with a known country; an exact `geo` is never replaced. Empty until the places load.
 */
export const approxPoints = computed(() => {
  const out = new Map<string, ApproxPoint>(listApprox.value)
  const anchors = countryAnchors.value
  if (!anchors) return out
  const cities = cityIndex.value
  const add = (st: Station | null | undefined) => {
    if (!st || st.geo || out.has(st.uuid)) return
    const at = stationPoint(anchors, st, cities)
    if (at) out.set(st.uuid, { lat: at.lat, lon: at.lon, country: at.country ?? '', ...(at.place ? { place: at.place } : {}) })
  }
  for (const s of liveNowList.value) add(s)
  add(selectedStation.value)
  add(nowPlaying.value.station)
  return out
})

/** One ◆ per live Station: with exact coordinates, or the approximate point of its country. */
export const listenerCounts = computed(() => {
  const out: { station: Station; count: number; you?: boolean }[] = []
  const live = new Map(liveNowList.value.map((s) => [s.uuid, s]))
  for (const g of liveGroups.value) {
    const station = geoIndex.value.get(g.stationUuid) ?? (approxPoints.value.has(g.stationUuid) ? live.get(g.stationUuid) : undefined)
    if (station) out.push({ station, count: g.listeners.length, you: g.mine })
  }
  return out
})

/** Is any marker on the map only an approximate point (a Listener ◆, the selected or the playing Station)? Then the legend says `approx.`. */
export const approxShown = computed(() => {
  const m = approxPoints.value
  if (m.size === 0) return false
  if (listenerCounts.value.some((l) => !l.station.geo)) return true
  const sel = selectedStation.value
  if (sel && !sel.geo && m.has(sel.uuid)) return true
  const p = nowPlaying.value.station
  return !!p && !p.geo && m.has(p.uuid)
})

/** The live row under the cursor: the Station whose chat the Live view shows. */
export const selectedLiveGroup = computed(() => {
  const gs = liveGroups.value
  if (!liveNowOn.value || gs.length === 0) return null
  const i = Math.min(Math.max(0, cursors.value['discover'] ?? 0), gs.length - 1)
  return gs[i] ?? null
})

/** Live view: the selected Station has no coordinates (yet): the map cannot show where it is, and says so. */
export const selectedLiveUnknown = computed(() => {
  const g = selectedLiveGroup.value
  if (!g) return false
  return !liveNowList.value.find((s) => s.uuid === g.stationUuid)?.geo && !approxPoints.value.has(g.stationUuid)
})

/** Live view: the selected Station has no coordinates but a country, so the map shows an approximate point (`approx.`). */
export const selectedLiveApprox = computed(() => {
  const g = selectedLiveGroup.value
  if (!g) return false
  return !liveNowList.value.find((s) => s.uuid === g.stationUuid)?.geo && approxPoints.value.has(g.stationUuid)
})

/** True while a chat is on screen in the Live view: always on the desktop (the right column holds the map and the chat), the Chat tab on a phone. */
export const liveChatOn = computed(() => liveNowOn.value && chatPanelsOn.value && (mobile.value ? mobilePane.value === 'chat' : true))


/**
 * Where the zoomed-in map is, for the search bar (user, 2026-12-19: working on the filters, "still on Cyprus" must show): the
 * country, continent or two continents most of the places in view are in, the nearest city close in (viewName). Null at
 * world view or before the places load.
 */
export const viewPlace = computed<string | null>(() => {
  const v = settledView.value
  if (!isZoomedIn(v)) return null
  const { w, h } = mapSize.value
  return viewName(placeList.value, v, w, h)
})

/**
 * Search view, map zoomed in above world view: the list shows what the map rectangle holds, not the search results. Whether
 * the map is on screen or not (a narrow window shows the filters in its place while typing): the area stays the search's
 * until [ × reset ] (user, 2026-12-19: Poland's 10 rock Stations became 500 when the window was resized).
 */
export const listIsInView = computed(() => !liveNowOn.value && isZoomedIn(settledView.value))

/** The Stations the list shows: the Live list, the Stations in the map rectangle (zoomed in), or the search results. */
export const discoverList = computed<Station[]>(() => (liveNowOn.value ? liveNowList.value : listIsInView.value ? inViewList.value : results.value))

export const selectedStation = computed<Station | null>(() => {
  const u = selectedUuid.value
  return u ? (geoIndex.value.get(u) ?? discoverList.value.find((s) => s.uuid === u) ?? null) : null
})

// ---------- list <-> map selection ----------

let suppressFly: string | null = null

/** Select a Station from the map: highlights and scrolls its row, without moving the map. */
export function selectFromMap(st: Station): void {
  const i = discoverList.peek().findIndex((s) => s.uuid === st.uuid)
  selectedUuid.value = st.uuid
  if (i < 0) return
  if ((cursors.peek()['discover'] ?? 0) !== i) {
    suppressFly = st.uuid
    setCursor('discover', i)
  }
}

/** Keep the list cursor and the selected Station in step. Returns a disposer. */
export function startSelectionSync(): () => void {
  let prevCursor: number | null = null
  let prevList: Station[] | null = null
  // Live view: the small map follows the selected live Station, also when the view opens and when its coordinates arrive.
  let liveSeen: string | null = null
  const stopLive = effect(() => {
    if (!liveNowOn.value) {
      liveSeen = null
      return
    }
    const g = selectedLiveGroup.value
    const st = g ? liveNowList.value.find((s) => s.uuid === g.stationUuid) : undefined
    // Exact coordinates, else the country's approximate point; the key changes when exact ones arrive, so the map flies again.
    const key = st ? (st.geo ? st.uuid : approxPoints.value.has(st.uuid) ? `${st.uuid}~` : null) : null
    if (key !== liveSeen) {
      liveSeen = key
      if (st && key) flyToStation(st)
    }
  })
  const stopList = effect(() => {
    const list = discoverList.value
    const cursor = cursors.value['discover'] ?? 0
    const sel = selectedUuid.peek()
    if (prevCursor !== null && cursor !== prevCursor) {
      prevCursor = cursor
      prevList = list
      const st = list[cursor]
      selectedUuid.value = st?.uuid ?? null
      if (st && suppressFly !== st.uuid) flyToStation(st)
      suppressFly = null
      return
    }
    if (list !== prevList) {
      prevList = list
      prevCursor = cursor
      const i = sel ? list.findIndex((s) => s.uuid === sel) : -1
      if (i >= 0) {
        if (i !== cursor) {
          prevCursor = i
          setCursor('discover', i)
        }
      } else selectedUuid.value = list[Math.min(cursor, list.length - 1)]?.uuid ?? null
    }
  })
  return () => {
    stopLive()
    stopList()
  }
}

// ---------- keys on the focused map ----------

/** The Stations in the map rectangle right now (not the settled one), nearest to the centre first. */
export function inViewNow(): Station[] {
  const { w, h } = mapSize.peek()
  return stationsInView(mapSources(), mapView.peek(), w, h, undefined, resultApprox.peek())
}

/** `j`/`k` on the focused map: select the next or previous Station in the rectangle. The map does not move. */
export function stepMapSelection(dir: 1 | -1): void {
  const st = stepStation(inViewNow(), selectedUuid.peek(), dir)
  if (st) selectFromMap(st)
  else setStatus('No Station in view: zoom out or search first', 'warn')
}

/** Play a Station picked on the map. The queue is the Stations in view, so `n`/`p` walk the same set. */
export function playFromMap(st: Station): void {
  const list = inViewNow()
  const i = list.findIndex((s) => s.uuid === st.uuid)
  log('map', `play ${st.name}`)
  selectFromMap(st)
  void playStation(st, i >= 0 ? { source: 'map', list: list.slice(0, 200), index: i } : { source: 'map', list: [st], index: 0 })
}

/** `Enter` on the focused map: play the selected Station when it is in view, else the one nearest the crosshair. */
export function playOnMap(): boolean {
  const sel = selectedStation.peek()
  const { w, h } = mapSize.peek()
  const v = mapView.peek()
  if (sel?.geo && inView(v, w, h, sel.geo.lat, sel.geo.lon)) {
    playFromMap(sel)
    setStatus(`Playing ${sel.name.trim()}`)
    return true
  }
  return playNearestToCentre()
}

/** Play the Station nearest the crosshair (view centre) among those in view. */
export function playNearestToCentre(): boolean {
  const first = inViewNow()[0]
  if (!first) {
    setStatus('No Station in view: zoom out or search first', 'warn')
    return false
  }
  const v = mapView.peek()
  const km = first.geo ? haversineKm({ lat: v.lat, lon: v.lon }, first.geo) : 0
  playFromMap(first)
  setStatus(`Playing ${first.name.trim()} · ${Math.round(km)} km from the crosshair`)
  return true
}

/** Header text: the viewport as a bounding box. */
export function viewSummary(v: View, w: number, h: number): string {
  const b = viewBounds(v, w, h)
  return `${v.lat.toFixed(2)}°, ${v.lon.toFixed(2)}° · ${v.zoom < 10 ? v.zoom.toFixed(1) : Math.round(v.zoom)}× · ${Math.abs(b.north - b.south).toFixed(b.north - b.south < 2 ? 2 : 0)}° tall`
}

// Zoomed in on Search: fetch the Stations without coordinates of the regions in view (after discoverView is defined).
effect(() => {
  const entries = regionEntries.value
  const v = settledView.value
  const { w, h } = mapSize.value
  if (!entries || v.zoom < NEAR_MIN_ZOOM || discoverView.value !== 'search' || !w || !h) return
  void fetchRegions(regionsInView(entries, v, w, h))
})
