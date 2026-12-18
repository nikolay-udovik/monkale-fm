// Normalise raw Radio Browser JSON into Station. Pure, no network.
import type { Station } from '../core/types'
import { cleanText, clip, safeHttpUrl, textField } from '../core/sanitize'

/** Display text from a directory: control and bidi characters stripped (a name cannot spoof another), length capped. */
function str(v: unknown): string | undefined {
  return textField(v, 200)
}

function num(v: unknown): number | undefined {
  if (v == null || v === '') return undefined
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : undefined
}

/** Split a comma list, trim, lower-case, drop empties, dedupe (keeps first-seen order). */
export function splitList(v: unknown): string[] {
  if (typeof v !== 'string') return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of v.slice(0, 5000).split(',')) {
    const t = clip(cleanText(part), 60).toLowerCase()
    if (t && !seen.has(t)) {
      seen.add(t)
      out.push(t)
    }
  }
  return out
}

/** Some Stations store bits per second (e.g. 128000). 0 or negative means unknown. */
function normBitrate(v: unknown): number | undefined {
  let b = num(v)
  if (b == null || b <= 0) return undefined
  if (b > 2000) b = Math.round(b / 1000)
  return b > 0 ? Math.round(b) : undefined
}

/** One raw record to a Station, or null when it has no uuid or no stream URL. */
export function normalizeStation(raw: unknown): Station | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const uuid = str(r.stationuuid)
  // Only http(s) streams: anything else cannot play and must not reach an <audio> element or a link.
  const url = safeHttpUrl(r.url_resolved) ?? safeHttpUrl(r.url)
  if (!uuid || !url) return null

  const s: Station = {
    uuid,
    name: str(r.name) ?? url,
    url,
    tags: splitList(r.tags),
  }
  const homepage = safeHttpUrl(r.homepage)
  if (homepage) s.homepage = homepage
  const favicon = safeHttpUrl(r.favicon)
  if (favicon) s.favicon = favicon
  const country = str(r.country)
  if (country) s.country = country
  const cc = str(r.countrycode)
  if (cc) s.countrycode = cc.toUpperCase()
  const state = str(r.state)
  if (state) s.state = state
  const languages = splitList(r.language).slice(0, 8)
  if (languages[0]) s.language = languages[0]
  if (languages.length > 1) s.languages = languages
  const codec = str(r.codec)
  if (codec) s.codec = codec
  const bitrate = normBitrate(r.bitrate)
  if (bitrate) s.bitrate = bitrate
  s.hls = r.hls === 1 || r.hls === true
  const votes = num(r.votes)
  if (votes != null) s.votes = votes
  const clicks = num(r.clickcount)
  if (clicks != null) s.clickcount = clicks
  const trend = num(r.clicktrend)
  if (trend != null) s.clicktrend = trend
  const lat = r.geo_lat == null ? undefined : num(r.geo_lat)
  const lon = r.geo_long == null ? undefined : num(r.geo_long)
  if (lat != null && lon != null) s.geo = { lat, lon }
  s.https = /^https:/i.test(url)
  s.lastcheckok = r.lastcheckok === 1 || r.lastcheckok === true
  return s
}

/** Normalise a response array; skips invalid records and dedupes by uuid. */
export function normalizeStations(raw: unknown): Station[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Station[] = []
  for (const item of raw) {
    const s = normalizeStation(item)
    if (s && !seen.has(s.uuid)) {
      seen.add(s.uuid)
      out.push(s)
    }
  }
  return out
}
