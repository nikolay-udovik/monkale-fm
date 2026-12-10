// Pure data helpers: export builders, playlist parsers, share link codec, QR text, merge.
// No store access here, so everything is unit-testable. Spec §9.
import { deflateSync, Inflate, strFromU8, strToU8 } from 'fflate'
import qrcode from 'qrcode-generator'
import type { EqProfile, FavoriteEntry, HistoryEntry, PersistedState, Station } from '../core/types'
import { mergeProfiles } from '../audio/eq'
import { isEqProfilesFile, parseEqProfilesFile } from '../audio/eqFile'
import { HISTORY_LIMIT, migrate } from '../core/persist'
import {
  hasForbiddenKeys,
  relaysOfBackup,
  sanitizeAccountRecord,
  sanitizeStation,
  stripUrlSecrets,
  urlHasSecrets,
  type AccountRecord,
} from '../core/sanitize'

export const APP_ID = 'monkale-fm'
/** Earlier names of the app: their backups still import. */
export const LEGACY_APP_IDS: readonly string[] = ['monkale-radio']
export const SHARE_PREFIX = '#import='
/** Above this many characters the QR gets dense. */
export const SHARE_WARN_CHARS = 2000
/** Hard cap on inflated link payloads (bytes). */
const MAX_INFLATED = 2_000_000

export interface ImportPreview {
  /** `eq` is an EQ profile file (spec §30): no Favorites, only profiles. */
  source: 'json' | 'm3u' | 'pls' | 'link' | 'eq'
  favorites: FavoriteEntry[]
  history: HistoryEntry[]
  /** EQ profiles the file carries (backup or EQ profile file), sanitized. */
  eqProfiles: EqProfile[]
  /** How they would merge into the current profiles. */
  eqMerge: { added: number; renamed: number; duplicates: number }
  /** Full backup content when source === 'json'. */
  state?: Partial<PersistedState>
  /** Favorites not yet present. */
  newCount: number
  dupCount: number
  hasAccountKey: boolean
  /** The Account record from the backup (validated); written back only on explicit confirm. */
  account?: AccountRecord
  /** Valid relay URLs the backup lists. Never applied unless the Listener ticks "import relays". */
  relays: string[]
}

// ---------- hashing ----------

/** cyrb53: tiny non-crypto string hash, 53 bits. Used for stable synthetic uuids. */
export function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

/** Stable uuid for playlist entries that carry none: `url:<hash>`. */
export function syntheticUuid(url: string): string {
  return `url:${cyrb53(url.trim()).toString(36)}`
}

// ---------- export ----------

export interface Backup {
  app: typeof APP_ID
  schema: 1
  exportedAt: string
  favorites: FavoriteEntry[]
  history: HistoryEntry[]
  settings: PersistedState['settings']
  eq: PersistedState['eq']
  eqProfiles: PersistedState['eqProfiles']
  savedSearches: PersistedState['savedSearches']
  mutes: string[]
  /** The Account key, only when the Listener chose to include it. Older backups call this field `guest`. */
  account?: unknown
}

export function buildBackup(s: PersistedState, account: unknown, includeAccountKey: boolean, now = new Date()): Backup {
  const b: Backup = {
    app: APP_ID,
    schema: 1,
    exportedAt: now.toISOString(),
    favorites: s.favorites,
    history: s.history,
    settings: s.settings,
    eq: s.eq,
    eqProfiles: s.eqProfiles,
    savedSearches: s.savedSearches,
    mutes: s.mutes,
  }
  if (includeAccountKey && account != null) b.account = account
  return b
}

/** 'monkale-fm-backup-YYYYMMDD.json' */
export function backupFilename(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${APP_ID}-backup-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}.json`
}

export function m3uFilename(now = new Date()): string {
  return backupFilename(now).replace('-backup-', '-favorites-').replace(/\.json$/, '.m3u8')
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()

export function buildM3u(favs: FavoriteEntry[]): string {
  const out = ['#EXTM3U']
  for (const f of favs) {
    const st = f.station
    const logo = oneLine(st.favicon ?? '').replace(/"/g, "'")
    const group = oneLine(st.country || st.countrycode || '').replace(/"/g, "'")
    out.push(`#EXTINF:-1 tvg-logo="${logo}" group-title="${group}",${oneLine(st.name)}`)
    out.push(oneLine(st.url))
  }
  return out.join('\n') + '\n'
}

// ---------- playlist parsing ----------

/** A playlist entry as a Station through the shared sanitizer, or null when its URL is not http(s). */
function playlistStation(url: string, name: string, extra: Partial<Station> = {}): Station | null {
  const u = url.trim()
  return sanitizeStation({
    uuid: syntheticUuid(u),
    name: name.trim() || hostOf(u),
    url: u,
    tags: [],
    ...extra,
  })
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname || url
  } catch {
    return url
  }
}

const isUrl = (s: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s)

export function parseM3u(text: string): Station[] {
  const out: Station[] = []
  let pending: { name: string; attrs: Record<string, string> } | null = null
  for (const rawLine of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    if (line.startsWith('#EXTINF:')) {
      const body = line.slice(8)
      let q = false
      let comma = -1
      for (let i = 0; i < body.length; i++) {
        const c = body[i]
        if (c === '"') q = !q
        else if (c === ',' && !q) {
          comma = i
          break
        }
      }
      const head = comma < 0 ? body : body.slice(0, comma)
      const name = comma < 0 ? '' : body.slice(comma + 1)
      const attrs: Record<string, string> = {}
      for (const m of head.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[m[1].toLowerCase()] = m[2]
      pending = { name, attrs }
      continue
    }
    if (line.startsWith('#')) continue
    if (!isUrl(line)) {
      pending = null
      continue
    }
    const extra: Partial<Station> = {}
    const a = pending?.attrs ?? {}
    if (a['tvg-logo']) extra.favicon = a['tvg-logo']
    const group = a['group-title']
    if (group) {
      extra.country = group
      if (/^[A-Za-z]{2}$/.test(group)) extra.countrycode = group.toUpperCase()
    }
    const st = playlistStation(line, pending?.name ?? '', extra)
    if (st) out.push(st)
    pending = null
  }
  return out
}

export function parsePls(text: string): Station[] {
  const files = new Map<number, string>()
  const titles = new Map<number, string>()
  for (const rawLine of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const m = /^\s*(File|Title)(\d+)\s*=\s*(.*?)\s*$/i.exec(rawLine)
    if (!m) continue
    const n = Number(m[2])
    if (m[1].toLowerCase() === 'file') files.set(n, m[3])
    else titles.set(n, m[3])
  }
  return [...files.keys()]
    .sort((a, b) => a - b)
    .filter((n) => isUrl(files.get(n)!))
    .map((n) => playlistStation(files.get(n)!, titles.get(n) ?? ''))
    .filter((st): st is Station => st !== null)
}

// ---------- merge / dedupe ----------

export function countAgainst(
  incoming: FavoriteEntry[],
  existing: FavoriteEntry[],
): { newCount: number; dupCount: number } {
  const uuids = new Set(existing.map((f) => f.station.uuid))
  const urls = new Set(existing.map((f) => f.station.url))
  let newCount = 0
  let dupCount = 0
  for (const f of incoming) {
    if (uuids.has(f.station.uuid) || urls.has(f.station.url)) dupCount++
    else {
      newCount++
      uuids.add(f.station.uuid)
      urls.add(f.station.url)
    }
  }
  return { newCount, dupCount }
}

/** Keep every existing entry; append incoming ones whose uuid and URL are both new. */
export function mergeFavorites(existing: FavoriteEntry[], incoming: FavoriteEntry[]): FavoriteEntry[] {
  const uuids = new Set(existing.map((f) => f.station.uuid))
  const urls = new Set(existing.map((f) => f.station.url))
  const out = [...existing]
  for (const f of incoming) {
    if (uuids.has(f.station.uuid) || urls.has(f.station.url)) continue
    uuids.add(f.station.uuid)
    urls.add(f.station.url)
    out.push(f)
  }
  return out
}

/** Dedupe by uuid (existing wins), most recent first, capped. */
export function mergeHistory(existing: HistoryEntry[], incoming: HistoryEntry[], limit = HISTORY_LIMIT): HistoryEntry[] {
  const seen = new Set<string>()
  const out: HistoryEntry[] = []
  for (const h of [...existing, ...incoming]) {
    if (seen.has(h.station.uuid)) continue
    seen.add(h.station.uuid)
    out.push(h)
  }
  return out.sort((a, b) => b.playedAt - a.playedAt).slice(0, limit)
}

// ---------- import preview ----------

export function detectFormat(name: string, text: string): 'json' | 'm3u' | 'pls' {
  const t = text.replace(/^﻿/, '').trimStart()
  if (t.startsWith('{')) return 'json'
  if (/^\[playlist\]/i.test(t)) return 'pls'
  if (/^#EXTM3U/i.test(t) || /^#EXTINF/im.test(t)) return 'm3u'
  const n = name.toLowerCase()
  if (n.endsWith('.json')) return 'json'
  if (n.endsWith('.pls')) return 'pls'
  if (/^file\d+\s*=/im.test(t)) return 'pls'
  return 'm3u'
}

const asFavs = (stations: Station[], now = Date.now()): FavoriteEntry[] => stations.map((station) => ({ station, addedAt: now }))

const noEq = { eqProfiles: [] as EqProfile[], eqMerge: { added: 0, renamed: 0, duplicates: 0 } }

export function previewFromText(name: string, text: string, existing: FavoriteEntry[], existingProfiles: readonly EqProfile[] = []): ImportPreview {
  const fmt = detectFormat(name, text)
  if (fmt === 'json') {
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      throw new Error('not valid JSON')
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('not a monkale-fm backup')
    if (hasForbiddenKeys(raw)) throw new Error('the backup contains forbidden keys (__proto__, constructor or prototype)')
    if (isEqProfilesFile(raw)) {
      const eqProfiles = parseEqProfilesFile(raw)
      const { added, renamed, duplicates } = mergeProfiles(existingProfiles, eqProfiles)
      return { source: 'eq', favorites: [], history: [], eqProfiles, eqMerge: { added, renamed, duplicates }, newCount: 0, dupCount: 0, hasAccountKey: false, relays: [] }
    }
    const r = raw as Record<string, unknown>
    if (r.app !== undefined && r.app !== APP_ID && !LEGACY_APP_IDS.includes(String(r.app))) throw new Error(`backup is from "${String(r.app)}", not ${APP_ID}`)
    if (r.app === undefined && !Array.isArray(r.favorites) && !Array.isArray(r.history))
      throw new Error('not a monkale-fm backup')
    // `imported`: the settings that decide where data goes (Social mode on, relays) are never read from a file.
    const state = migrate(raw, { imported: true })
    const account = sanitizeAccountRecord(r.account ?? r.guest) ?? undefined
    const { added, renamed, duplicates } = mergeProfiles(existingProfiles, state.eqProfiles)
    return {
      source: 'json',
      favorites: state.favorites,
      history: state.history,
      eqProfiles: state.eqProfiles,
      eqMerge: { added, renamed, duplicates },
      state,
      ...countAgainst(state.favorites, existing),
      hasAccountKey: !!account,
      account,
      relays: relaysOfBackup(raw),
    }
  }
  const stations = fmt === 'pls' ? parsePls(text) : parseM3u(text)
  if (!stations.length) throw new Error(`no stations found in ${fmt.toUpperCase()} file`)
  const favorites = asFavs(stations)
  return { source: fmt, favorites, history: [], ...noEq, ...countAgainst(favorites, existing), hasAccountKey: false, relays: [] }
}

// ---------- share link ----------

interface MinStation {
  u: string
  n: string
  s: string
  c?: string
  t?: string[]
}

export function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(s: string): Uint8Array {
  const b = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function encodeShare(favs: FavoriteEntry[]): string {
  const min: MinStation[] = favs.map(({ station: st }) => {
    // Query strings and credentials (`?token=`, `user:pass@`) are private: a share link never carries them.
    const m: MinStation = { u: st.uuid, n: st.name, s: stripUrlSecrets(st.url) }
    if (st.countrycode) m.c = st.countrycode
    if (st.tags.length) m.t = st.tags.slice(0, 3)
    return m
  })
  return toBase64Url(deflateSync(strToU8(JSON.stringify(min)), { level: 9 }))
}

/** Raw-inflate with an output cap, so a tiny hostile link cannot balloon in memory. */
function inflateCapped(bytes: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = []
  let total = 0
  const inf = new Inflate((chunk) => {
    total += chunk.length
    if (total > MAX_INFLATED) throw new Error('too large')
    chunks.push(chunk)
  })
  inf.push(bytes, true)
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

/** How many of these Favorites have a stream URL with credentials or a query string (stripped from share links). */
export function countSecretUrls(favs: FavoriteEntry[]): number {
  return favs.filter((f) => urlHasSecrets(f.station.url)).length
}

export function decodeShare(payload: string): FavoriteEntry[] {
  let min: unknown
  try {
    min = JSON.parse(strFromU8(inflateCapped(fromBase64Url(payload.trim()))))
  } catch {
    throw new Error('share link is damaged or truncated')
  }
  if (!Array.isArray(min) || hasForbiddenKeys(min)) throw new Error('share link has no stations')
  const now = Date.now()
  const out: FavoriteEntry[] = []
  for (const m of min.slice(0, 2000) as Partial<MinStation>[]) {
    if (!m || typeof m !== 'object' || typeof m.s !== 'string') continue
    const station = sanitizeStation({
      uuid: typeof m.u === 'string' && m.u ? m.u : syntheticUuid(m.s),
      name: typeof m.n === 'string' && m.n ? m.n : hostOf(m.s),
      url: m.s,
      tags: Array.isArray(m.t) ? m.t.slice(0, 3) : [],
      countrycode: m.c,
    })
    if (station) out.push({ station, addedAt: now })
  }
  if (!out.length) throw new Error('share link has no stations')
  return out
}

export function buildShareLink(favs: FavoriteEntry[], loc: { origin: string; pathname: string }): string {
  return loc.origin + loc.pathname + SHARE_PREFIX + encodeShare(favs)
}

/** Payload after `#import=` in a hash, or null. */
export function shareFromHash(hash: string): string | null {
  return hash.startsWith(SHARE_PREFIX) ? hash.slice(SHARE_PREFIX.length) : null
}

export function previewFromLink(payload: string, existing: FavoriteEntry[]): ImportPreview {
  const favorites = decodeShare(payload)
  return { source: 'link', favorites, history: [], ...noEq, ...countAgainst(favorites, existing), hasAccountKey: false, relays: [] }
}

// ---------- QR as half-block text ----------

export interface QrText {
  /** Lines of ▀ ▄ █ and space. */
  lines: string[]
  /** Modules per side, without the quiet zone. */
  modules: number
  /** Quiet zone in modules on every side. */
  quiet: number
}

/** Throws when the text does not fit a QR code. Dark module = filled glyph. */
export function renderQrText(text: string, ecl: 'L' | 'M' = 'L', quiet = 2): QrText {
  const qr = qrcode(0, ecl)
  qr.addData(text, 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  const total = n + quiet * 2
  const dark = (r: number, c: number) => {
    const rr = r - quiet
    const cc = c - quiet
    return rr >= 0 && cc >= 0 && rr < n && cc < n && qr.isDark(rr, cc)
  }
  const lines: string[] = []
  for (let r = 0; r < total; r += 2) {
    let line = ''
    for (let c = 0; c < total; c++) {
      const top = dark(r, c)
      const bot = dark(r + 1, c)
      line += top && bot ? '█' : top ? '▀' : bot ? '▄' : ' '
    }
    lines.push(line)
  }
  return { lines, modules: n, quiet }
}

// ---------- fingerprint ----------

/** First 16 hex chars of SHA-256 (falls back to a non-crypto hash without crypto.subtle). */
export async function fingerprint(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (subtle) {
    const buf = await subtle.digest('SHA-256', strToU8(text) as BufferSource)
    return [...new Uint8Array(buf)]
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }
  return (cyrb53(text, 1).toString(16).padStart(14, '0') + cyrb53(text, 2).toString(16)).slice(0, 16)
}

const BARS = '▁▂▃▄▅▆▇█'
/** Hex digest as a mini block bar: one glyph per nibble. */
export function fingerprintBar(hex: string): string {
  return [...hex].map((h) => BARS[Math.min(7, parseInt(h, 16) >> 1) || 0]).join('')
}

/** Fingerprint covers the data, not the timestamp, so equal data gives an equal fingerprint. */
export function backupFingerprintInput(b: Backup): string {
  return JSON.stringify({ ...b, exportedAt: '' })
}
