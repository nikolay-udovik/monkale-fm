// Query language: parseQuery / formatQuery round-trip. Spec §4.
import type { ParsedQuery, SortKey, SortSpec } from '../core/types'

export const DEFAULT_LIMIT = 500
export const MAX_LIMIT = 5000
export const SORT_KEYS: readonly SortKey[] = ['votes', 'clicks', 'trend', 'bitrate', 'name', 'country', 'codec', 'random']
const NUMERIC_SORT = new Set<SortKey>(['votes', 'clicks', 'trend', 'bitrate'])

/** Numeric keys default to descending, text keys to ascending. */
export function defaultDir(key: SortKey): 'asc' | 'desc' {
  return NUMERIC_SORT.has(key) ? 'desc' : 'asc'
}

/** Where `near:` points: a place name (resolved through places.bin) or fixed coordinates. */
export type NearSpec = { kind: 'place'; name: string } | { kind: 'point'; lat: number; lon: number }

/** ParsedQuery plus the geo tokens `near:<place|lat,lon>` and `r:<km>`. */
export interface GeoQuery extends ParsedQuery {
  near?: NearSpec
  /** Search radius in km. Only meaningful with `near`; default DEFAULT_RADIUS_KM. */
  radiusKm?: number
}

export const DEFAULT_RADIUS_KM = 100
export const MAX_RADIUS_KM = 20000

export function emptyQuery(): GeoQuery {
  return {
    name: '',
    tags: [],
    countrycodes: [],
    languages: [],
    codecs: [],
    httpsOnly: false,
    geoOnly: false,
    favOnly: false,
    sort: [],
    limit: DEFAULT_LIMIT,
    unknown: [],
  }
}

export interface Token {
  /** As typed, quotes included. */
  raw: string
  /** Quotes removed. */
  text: string
}

/** Split on whitespace; double quotes group words (also inside a token, as in country:"united kingdom"). */
export function tokenize(input: string): Token[] {
  const out: Token[] = []
  let raw = ''
  let text = ''
  let inQuote = false
  let has = false
  const flush = () => {
    if (has) out.push({ raw, text })
    raw = ''
    text = ''
    has = false
  }
  for (const ch of input) {
    if (ch === '"') {
      inQuote = !inQuote
      raw += ch
      has = true
    } else if (!inQuote && /\s/.test(ch)) {
      flush()
    } else {
      raw += ch
      text += ch
      has = true
    }
  }
  flush()
  return out
}

const INT = /^\d+$/
const LATLON = /^(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/
const KEYED = /^([a-z][a-z0-9_]*):(.*)$/i
const NUM_OP = /^(br|votes|clicks)(>=|<=|:)(.*)$/i
const RANGE = /^(\d*)-(\d*)$/

function addAll(into: string[], values: string[]): void {
  for (const v of values) if (!into.includes(v)) into.push(v)
}

function splitValues(v: string, norm: (s: string) => string): string[] {
  const out: string[] = []
  for (const part of v.split(',')) {
    const t = norm(part.trim())
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

const lower = (s: string) => s.toLowerCase()
const upper = (s: string) => s.toUpperCase()

/** Apply one token to q. Returns false when the token is a plain free word. */
function applyToken(q: GeoQuery, raw: string, text: string): boolean {
  const low = text.toLowerCase()
  switch (low) {
    case 'https':
      q.httpsOnly = true
      return true
    case 'geo':
      q.geoOnly = true
      return true
    case 'hls':
      q.hls = true
      return true
    case '-hls':
      q.hls = false
      return true
    case 'fav':
      q.favOnly = true
      return true
  }

  if (text.startsWith('#')) {
    const tag = text.slice(1).trim().toLowerCase()
    if (tag) addAll(q.tags, [tag])
    else q.unknown.push(raw)
    return true
  }

  const num = NUM_OP.exec(text)
  if (num) {
    const key = num[1]!.toLowerCase()
    const op = num[2]!
    const val = num[3]!.trim()
    if (key === 'br') {
      if (op === '>=' && INT.test(val)) q.bitrateMin = Number(val)
      else if (op === '<=' && INT.test(val)) q.bitrateMax = Number(val)
      else if (op === ':') {
        const r = RANGE.exec(val)
        if (INT.test(val)) {
          q.bitrateMin = q.bitrateMax = Number(val)
        } else if (r && (r[1] || r[2])) {
          if (r[1]) q.bitrateMin = Number(r[1])
          if (r[2]) q.bitrateMax = Number(r[2])
        } else q.unknown.push(raw)
      } else q.unknown.push(raw)
    } else if ((op === '>=' || op === ':') && INT.test(val)) {
      if (key === 'votes') q.votesMin = Number(val)
      else q.clicksMin = Number(val)
    } else q.unknown.push(raw)
    return true
  }

  const keyed = KEYED.exec(text)
  if (keyed) {
    const key = keyed[1]!.toLowerCase()
    const val = keyed[2]!.trim()
    switch (key) {
      case 'cc': {
        const list = splitValues(val, upper)
        if (list.length && list.every((c) => /^[A-Z]{2}$/.test(c))) addAll(q.countrycodes, list)
        else q.unknown.push(raw)
        return true
      }
      case 'country':
        if (val) q.country = val
        else q.unknown.push(raw)
        return true
      case 'lang':
      case 'language': {
        const list = splitValues(val, lower)
        if (list.length) addAll(q.languages, list)
        else q.unknown.push(raw)
        return true
      }
      case 'codec': {
        const list = splitValues(val, lower)
        if (list.length) addAll(q.codecs, list)
        else q.unknown.push(raw)
        return true
      }
      case 'sort': {
        let any = false
        for (const item of val.split(',')) {
          const it = item.trim()
          if (!it) continue
          any = true
          const sign = it[0] === '-' || it[0] === '+' ? it[0] : ''
          const k = it.slice(sign.length).toLowerCase() as SortKey
          if (!SORT_KEYS.includes(k)) {
            q.unknown.push(`sort:${it}`)
            continue
          }
          if (q.sort.some((s) => s.key === k)) continue
          q.sort.push({ key: k, dir: sign === '-' ? 'desc' : sign === '+' ? 'asc' : defaultDir(k) })
        }
        if (!any) q.unknown.push(raw)
        return true
      }
      case 'near': {
        const ll = LATLON.exec(val)
        if (ll) {
          const lat = Number(ll[1])
          const lon = Number(ll[2])
          if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) q.near = { kind: 'point', lat, lon }
          else q.unknown.push(raw)
        } else if (val) q.near = { kind: 'place', name: val.replace(/_/g, ' ').replace(/\s+/g, ' ') }
        else q.unknown.push(raw)
        return true
      }
      case 'r':
      case 'radius': {
        const km = /^\d+(?:\.\d+)?$/.test(val) ? Number(val) : NaN
        if (km > 0 && km <= MAX_RADIUS_KM) q.radiusKm = km
        else q.unknown.push(raw)
        return true
      }
      case 'limit':
        if (INT.test(val) && Number(val) >= 1) q.limit = Math.min(MAX_LIMIT, Number(val))
        else q.unknown.push(raw)
        return true
      default:
        q.unknown.push(raw)
        return true
    }
  }
  return false
}

export function parseQuery(input: string): GeoQuery {
  const q = emptyQuery()
  const words: string[] = []
  for (const { raw, text } of tokenize(input)) {
    // A token that starts with a quote is a literal phrase, never a keyed token.
    if (!raw.startsWith('"') && applyToken(q, raw, text)) continue
    const w = text.trim().replace(/\s+/g, ' ')
    if (w) words.push(w)
  }
  q.name = words.join(' ')
  return q
}

const quoteIfSpaced = (s: string) => (/\s/.test(s) ? `"${s}"` : s)

function formatSort(s: SortSpec): string {
  const def = defaultDir(s.key)
  if (s.dir === def) return s.key
  return (s.dir === 'desc' ? '-' : '+') + s.key
}

/** Canonical string for a ParsedQuery. parseQuery(formatQuery(q)) equals q. */
export function formatQuery(q: GeoQuery): string {
  const out: string[] = []
  for (const w of q.name.split(' ')) {
    if (!w) continue
    const probe = parseQuery(w)
    out.push(probe.name === w && !probe.unknown.length ? w : `"${w.replace(/"/g, '')}"`)
  }
  for (const t of q.tags) out.push(`#${quoteIfSpaced(t)}`)
  if (q.countrycodes.length) out.push(`cc:${q.countrycodes.join(',')}`)
  if (q.country) out.push(`country:${quoteIfSpaced(q.country)}`)
  if (q.languages.length) out.push(`lang:${quoteIfSpaced(q.languages.join(','))}`)
  if (q.codecs.length) out.push(`codec:${quoteIfSpaced(q.codecs.join(','))}`)
  if (q.bitrateMin != null && q.bitrateMax != null) out.push(`br:${q.bitrateMin}-${q.bitrateMax}`)
  else if (q.bitrateMin != null) out.push(`br>=${q.bitrateMin}`)
  else if (q.bitrateMax != null) out.push(`br<=${q.bitrateMax}`)
  if (q.votesMin != null) out.push(`votes>=${q.votesMin}`)
  if (q.clicksMin != null) out.push(`clicks>=${q.clicksMin}`)
  if (q.near) {
    out.push(q.near.kind === 'point' ? `near:${q.near.lat},${q.near.lon}` : `near:${quoteIfSpaced(q.near.name)}`)
  }
  if (q.radiusKm != null) out.push(`r:${q.radiusKm}`)
  if (q.httpsOnly) out.push('https')
  if (q.geoOnly) out.push('geo')
  if (q.hls === true) out.push('hls')
  else if (q.hls === false) out.push('-hls')
  if (q.favOnly) out.push('fav')
  if (q.sort.length) out.push(`sort:${q.sort.map(formatSort).join(',')}`)
  if (q.limit !== DEFAULT_LIMIT) out.push(`limit:${q.limit}`)
  for (const u of q.unknown) out.push(u)
  return out.join(' ')
}
