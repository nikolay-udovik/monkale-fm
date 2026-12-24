// One sanitizer for everything that comes from outside: backups, share links, playlists, stored state, Radio Browser.
// Rules: type-check every field, cap every string, allow only http(s) URLs, strip control and bidi characters,
// keep only known keys, refuse `__proto__`, `constructor` and `prototype`. Pure.
import { DEFAULT_RELAYS, DEFAULT_SETTINGS } from './store'
import { hasViz } from '../viz/modes'
import type { EqProfile, EqState, FavoriteEntry, HistoryEntry, SavedSearch, Settings, Station } from './types'

export const MAX_NAME = 200
export const MAX_URL = 2048
export const MAX_TAGS = 16
export const MAX_TAG = 60
export const MAX_FAVORITES = 5000
export const MAX_SAVED_SEARCHES = 200
export const MAX_MUTES = 2000
export const MAX_RELAYS = 12
export const MAX_EQ_PROFILES = 100
export const MAX_EQ_NAME = 32

// Control, surrogate and private-use characters, and invisible format characters (bidi overrides,
// zero-width spaces) except the zero-width joiner, which emoji sequences need.
const INVISIBLE = /[\p{Cc}\p{Cs}\p{Co}]|(?!\u200d)\p{Cf}/gu

/** Plain single-line text: no control, bidi or invisible characters, runs of spaces collapsed, trimmed. */
export function cleanText(raw: string): string {
  return raw
    .replace(/[\r\n\t\v\f\u2028\u2029]+/g, ' ')
    .replace(INVISIBLE, '')
    .replace(/ {2,}/g, ' ')
    .trim()
}

/** Characters (not UTF-16 units) kept at most. */
export function clip(s: string, max: number): string {
  const chars = [...s]
  return chars.length <= max ? s : chars.slice(0, max).join('').trimEnd()
}

/** `cleanText` then `clip`, for a value that must be a string; undefined for anything else or when nothing is left. */
export function textField(v: unknown, max = MAX_NAME): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = clip(cleanText(v), max)
  return t === '' ? undefined : t
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/** True when an own key of `v` (or of anything nested up to 8 levels) is `__proto__`, `constructor` or `prototype`. */
export function hasForbiddenKeys(v: unknown, depth = 0, budget = { n: 200_000 }): boolean {
  if (!v || typeof v !== 'object' || depth > 8) return false
  if (--budget.n < 0) return true
  if (Array.isArray(v)) return v.some((x) => hasForbiddenKeys(x, depth + 1, budget))
  for (const k of Object.keys(v)) {
    if (FORBIDDEN_KEYS.has(k)) return true
    if (hasForbiddenKeys((v as Record<string, unknown>)[k], depth + 1, budget)) return true
  }
  return false
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

/** `http:` or `https:` URL with a host and no control characters, else undefined. Returns the text unchanged. */
export function safeHttpUrl(v: unknown, max = MAX_URL): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim()
  if (!t || t.length > max || /[\u0000-\u001f\u007f-\u009f]/.test(t)) return undefined
  try {
    const u = new URL(t)
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? t : undefined
  } catch {
    return undefined
  }
}

/** `https:` URLs only (cover links, which open in a new tab). */
export function safeHttpsUrl(v: unknown, max = MAX_URL): string | undefined {
  const u = safeHttpUrl(v, max)
  return u && /^https:/i.test(u) ? u : undefined
}

function num(v: unknown, lo: number, hi: number): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined
}

const UUID_OK = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,63}$/

/** A relay URL: `wss://`, or `ws://` only for this machine (localhost, 127.x, ::1). No credentials. */
export function validRelayUrl(u: unknown): boolean {
  if (typeof u !== 'string' || u.length > 300) return false
  try {
    const x = new URL(u.trim())
    if (!x.hostname || x.username || x.password) return false
    if (x.protocol === 'wss:') return true
    if (x.protocol !== 'ws:') return false
    const h = x.hostname.toLowerCase()
    return h === 'localhost' || h.endsWith('.localhost') || /^127\.\d+\.\d+\.\d+$/.test(h) || h === '[::1]'
  } catch {
    return false
  }
}

/** One Station from untrusted data, or null when it has no usable uuid or http(s) stream URL. Unknown keys are dropped. */
export function sanitizeStation(raw: unknown): Station | null {
  if (!isRecord(raw) || hasForbiddenKeys(raw, 7)) return null
  const uuid = typeof raw.uuid === 'string' ? raw.uuid.trim() : ''
  if (!UUID_OK.test(uuid)) return null
  const url = safeHttpUrl(raw.url)
  if (!url) return null
  let host = ''
  try {
    host = new URL(url).hostname
  } catch {
    /* validated above */
  }
  const tags: string[] = []
  if (Array.isArray(raw.tags)) {
    for (const t of raw.tags) {
      const s = textField(t, MAX_TAG)?.toLowerCase()
      if (s && !tags.includes(s)) tags.push(s)
      if (tags.length >= MAX_TAGS) break
    }
  }
  const st: Station = { uuid, name: textField(raw.name) ?? (host || url), url, tags }
  const homepage = safeHttpUrl(raw.homepage)
  if (homepage) st.homepage = homepage
  const favicon = safeHttpUrl(raw.favicon)
  if (favicon) st.favicon = favicon
  const country = textField(raw.country, 100)
  if (country) st.country = country
  const cc = typeof raw.countrycode === 'string' ? raw.countrycode.trim().toUpperCase() : ''
  if (/^[A-Z]{2}$/.test(cc)) st.countrycode = cc
  const state = textField(raw.state, 100)
  if (state) st.state = state
  const language = textField(raw.language, 40)
  if (language) st.language = language.toLowerCase()
  if (Array.isArray(raw.languages)) {
    const langs: string[] = []
    for (const l of raw.languages) {
      const s = textField(l, 40)?.toLowerCase()
      if (s && !langs.includes(s)) langs.push(s)
      if (langs.length >= 8) break
    }
    if (langs.length > 1) st.languages = langs
  }
  const codec = textField(raw.codec, 20)
  if (codec) st.codec = codec
  const bitrate = num(raw.bitrate, 0, 100_000)
  if (bitrate) st.bitrate = Math.round(bitrate)
  if (typeof raw.hls === 'boolean') st.hls = raw.hls
  const votes = num(raw.votes, 0, 1e12)
  if (votes != null) st.votes = votes
  const clicks = num(raw.clickcount, 0, 1e12)
  if (clicks != null) st.clickcount = clicks
  const trend = num(raw.clicktrend, -1e9, 1e9)
  if (trend != null) st.clicktrend = trend
  if (isRecord(raw.geo)) {
    const lat = num(raw.geo.lat, -90, 90)
    const lon = num(raw.geo.lon, -180, 180)
    if (lat != null && lon != null) st.geo = { lat, lon }
  }
  st.https = /^https:/i.test(url)
  if (typeof raw.lastcheckok === 'boolean') st.lastcheckok = raw.lastcheckok
  return st
}

const when = (v: unknown, fallback: number) => num(v, 0, 8.64e15) ?? fallback

export function sanitizeFavorites(raw: unknown, now = Date.now()): FavoriteEntry[] {
  if (!Array.isArray(raw)) return []
  const out: FavoriteEntry[] = []
  for (const f of raw) {
    if (!isRecord(f)) continue
    const station = sanitizeStation(f.station)
    if (station) out.push({ station, addedAt: when(f.addedAt, now) })
    if (out.length >= MAX_FAVORITES) break
  }
  return out
}

export function sanitizeHistory(raw: unknown, limit: number, now = Date.now()): HistoryEntry[] {
  if (!Array.isArray(raw)) return []
  const out: HistoryEntry[] = []
  for (const h of raw) {
    if (!isRecord(h)) continue
    const station = sanitizeStation(h.station)
    if (station) out.push({ station, playedAt: when(h.playedAt, now) })
    if (out.length >= limit) break
  }
  return out
}

export function sanitizeSavedSearches(raw: unknown): SavedSearch[] {
  if (!Array.isArray(raw)) return []
  const out: SavedSearch[] = []
  for (const s of raw) {
    if (!isRecord(s)) continue
    const name = textField(s.name, 80)
    const query = textField(s.query, 500)
    if (name && query) out.push({ name, query })
    if (out.length >= MAX_SAVED_SEARCHES) break
  }
  return out
}

const HEX64 = /^[0-9a-f]{64}$/

export function sanitizeMutes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const m of raw) if (typeof m === 'string' && HEX64.test(m) && !out.includes(m)) out.push(m)
  return out.slice(0, MAX_MUTES)
}

export function sanitizeEq(raw: unknown, base: EqState): EqState {
  const r = isRecord(raw) ? raw : {}
  const gains =
    Array.isArray(r.gains) && r.gains.length === 10 ? r.gains.map((g) => num(g, -12, 12) ?? 0) : [...base.gains]
  const out: EqState = {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : base.enabled,
    preamp: num(r.preamp, -12, 12) ?? base.preamp,
    gains,
    preset: textField(r.preset, 40) ?? base.preset,
  }
  const profile = textField(r.profile, MAX_EQ_NAME)
  if (profile) out.profile = profile
  return out
}

/** A profile name: single line, no control, bidi or invisible characters, at most 32 characters; undefined when nothing is left. */
export function eqProfileName(v: unknown): string | undefined {
  return textField(v, MAX_EQ_NAME)
}

/** One EQ profile `{ name, preamp, gains[10] }`, or null. Gains and preamp are clamped to +-12 dB; anything but 10 numbers is rejected. */
export function sanitizeEqProfile(raw: unknown): EqProfile | null {
  if (!isRecord(raw)) return null
  const name = eqProfileName(raw.name)
  if (!name) return null
  if (!Array.isArray(raw.gains) || raw.gains.length !== 10) return null
  if (!raw.gains.every((g) => typeof g === 'number' && Number.isFinite(g))) return null
  return {
    name,
    preamp: num(raw.preamp, -12, 12) ?? 0,
    gains: raw.gains.map((g) => num(g, -12, 12) ?? 0),
  }
}

/** The profile list: invalid entries dropped, names unique ignoring case (first wins), at most MAX_EQ_PROFILES. */
export function sanitizeEqProfiles(raw: unknown): EqProfile[] {
  if (!Array.isArray(raw)) return []
  const out: EqProfile[] = []
  const seen = new Set<string>()
  for (const item of raw.slice(0, MAX_EQ_PROFILES * 2)) {
    const p = sanitizeEqProfile(item)
    if (!p || seen.has(p.name.toLowerCase())) continue
    seen.add(p.name.toLowerCase())
    out.push(p)
    if (out.length >= MAX_EQ_PROFILES) break
  }
  return out
}

const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined)
const id = (v: unknown): string | undefined => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : undefined)

/** A registered Visualizer id; anything else (a removed mode, markup) is refused and the default stands. */
const vizId = (v: unknown): string | undefined => (typeof v === 'string' && hasViz(v) ? v : undefined)

const SETTING_RULES: { [K in keyof Settings]: (v: unknown) => Settings[K] | undefined } = {
  theme: id,
  volume: (v) => num(v, 0, 1),
  muted: bool,
  fps: (v) => (v === 15 || v === 30 || v === 60 ? v : undefined),
  showFps: bool,
  vizMode: vizId,
  vizDefault: vizId,
  vizAutoCycle: bool,
  fetchTitles: bool,
  covers: bool,
  countryLookup: (v) => (typeof v === 'boolean' ? v : undefined),
  listenerCountry: (v) => (v === 'auto' || v === 'off' || (typeof v === 'string' && /^[A-Z]{2}$/.test(v)) ? v : undefined),
  coverStyle: (v) => (v === 'pixel' || v === 'image' ? v : undefined),
  socialEnabled: bool,
  chatNotify: bool,
  chatSound: bool,
  notifyMessages: bool,
  notifyMentions: bool,
  notifyJoins: bool,
  relays: (v) => {
    if (!Array.isArray(v)) return undefined
    const out: string[] = []
    for (const r of v) if (typeof r === 'string' && validRelayUrl(r) && !out.includes(r.trim())) out.push(r.trim())
    return out.slice(0, MAX_RELAYS)
  },
  countPlays: bool,
  clickPlays: bool,
  pageSize: (v) => (v === 250 || v === 500 || v === 1000 || v === 2000 ? v : undefined),
  idleStation: (v) => (v === 0 || v === 30 || v === 60 || v === 120 ? v : undefined),
  backupReminder: bool,
  trackLog: bool,
  trackLogDays: (v) => (v === 0 || v === 1 || v === 7 || v === 30 || v === 90 ? v : undefined),
  keepLiked: bool,
  recentOn: bool,
  recentDays: (v) => (v === 0 || v === 7 || v === 30 || v === 90 ? v : undefined),
  coverShows: (v) => (v === 'song' || v === 'logo' ? v : undefined),
}

/** Settings of removed features. An old stored value or backup that still has one loads fine: it is dropped, not carried on. */
const RETIRED_SETTINGS: readonly string[] = ['freshPersona', 'stationMap']

/** Settings fields that an import never sets: they decide where data goes. They keep the current value. */
export const NEVER_IMPORTED: readonly (keyof Settings)[] = ['socialEnabled', 'relays']

/**
 * Settings from untrusted or stored data on top of the defaults. Each value is checked against its own rule and falls
 * back to the default; unknown keys are dropped. With `imported`, `socialEnabled` and `relays` are not read at all.
 * With `keepUnknown` (stored data, never an import) unknown keys are carried through untouched, so an older Release does not
 * erase the settings a newer one added.
 */
export function sanitizeSettings(raw: unknown, opts: { imported?: boolean; keepUnknown?: boolean } = {}): Settings {
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS, relays: [...DEFAULT_RELAYS] }
  if (!isRecord(raw) || hasForbiddenKeys(raw, 7)) return out as unknown as Settings
  if (opts.keepUnknown && !opts.imported) {
    for (const k of Object.keys(raw)) if (!Object.hasOwn(SETTING_RULES, k) && !RETIRED_SETTINGS.includes(k)) out[k] = raw[k]
  }
  for (const k of Object.keys(SETTING_RULES) as (keyof Settings)[]) {
    if (opts.imported && NEVER_IMPORTED.includes(k)) continue
    if (!Object.hasOwn(raw, k)) continue
    const v = SETTING_RULES[k](raw[k])
    if (v !== undefined) out[k] = v
  }
  // Migration: before `vizDefault`, `vizMode` was the saved choice. Read it as the default so nobody loses theirs.
  // `vizMode` is a session value: it starts as the default.
  if (SETTING_RULES.vizDefault(raw.vizDefault) === undefined && Object.hasOwn(raw, 'vizMode') && SETTING_RULES.vizMode(raw.vizMode) !== undefined) {
    out.vizDefault = raw.vizMode
  }
  out.vizMode = out.vizDefault
  return out as unknown as Settings
}

/** The relay list a backup carries (valid ones only), for the separate "import relays" choice. */
export function relaysOfBackup(raw: unknown): string[] {
  if (!isRecord(raw) || !isRecord(raw.settings)) return []
  return SETTING_RULES.relays(raw.settings.relays) ?? []
}

export interface AccountRecord {
  sk: string
  nick?: string
  createdAt: number
}

/** An Account record from a file or storage: a 64-hex key, a cleaned nickname of at most 24 characters. */
export function sanitizeAccountRecord(raw: unknown): AccountRecord | null {
  if (!isRecord(raw) || hasForbiddenKeys(raw, 7)) return null
  if (typeof raw.sk !== 'string' || !HEX64.test(raw.sk)) return null
  const nick = textField(raw.nick, 24)
  return { sk: raw.sk, ...(nick ? { nick } : {}), createdAt: when(raw.createdAt, Date.now()) }
}

/** Query strings and credentials removed from a stream URL, for links that get shared. */
export function stripUrlSecrets(url: string): string {
  try {
    const u = new URL(url)
    if (!u.search && !u.username && !u.password) return url
    u.search = ''
    u.username = ''
    u.password = ''
    u.hash = ''
    return u.toString()
  } catch {
    return url
  }
}

/** True when a URL carries credentials or a query string (possible token). */
export function urlHasSecrets(url: string): boolean {
  try {
    const u = new URL(url)
    return !!u.search || !!u.username || !!u.password
  } catch {
    return false
  }
}
