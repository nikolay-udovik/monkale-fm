// The Song log: each song title a Station resolves is kept on this device with the time and the Station, so a Listener can
// look a song up later without Shazam, and export the list to build a playlist in another app (CSV or plain text).
// On by default (Settings → Data → Song log); kept 30 days by default, or 7, 90 or forever. Stored under its own key,
// mr:v1:songlog, never in the JSON backup.
import { effect, signal } from '@preact/signals'
import { nowPlaying, settings } from '../core/store'
import type { NowPlaying, Settings } from '../core/types'
import { readJSON, writeJSON } from '../core/persist'
import { kv } from '../core/storage'
import { textField } from '../core/sanitize'
import { dayKey, downloadBlob, pad2 } from '../core/util'
import { log } from '../core/log'

export const SONGLOG_KEY = 'mr:v1:songlog'
/** Entries kept at most, newest first. */
export const SONGLOG_MAX = 5000
const MAX_TITLE = 300
const DAY_MS = 86_400_000

export interface SongEntry {
  /** Date.now() when the title was resolved. */
  at: number
  /** The Station's uuid. */
  uuid: string
  /** The Station's name at that time. */
  station: string
  /** Set together with `track` when the title split into artist and track. */
  artist?: string
  track?: string
  /** The raw title as the Station sent it. */
  title: string
}

/** The log, newest first. */
export const songLog = signal<SongEntry[]>([])

/** True for a moment after the first `[ clear ]`: the second press clears. */
export const clearArmed = signal(false)

const fold = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()

/** `Artist - Title` when split, else the raw title. ASCII hyphen: this is the line that is copied and exported. Pure. */
export function songText(e: Pick<SongEntry, 'artist' | 'track' | 'title'>): string {
  return e.artist && e.track ? `${e.artist} - ${e.track}` : e.title
}

/** `Artist – Title` for the screen (en dash, like the player), else the raw title. Pure. */
export function songLine(e: Pick<SongEntry, 'artist' | 'track' | 'title'>): string {
  return e.artist && e.track ? `${e.artist} – ${e.track}` : e.title
}

/** The two keys a song is known by: its raw title and its `artist - track`. Pure. */
function keysOf(e: Pick<SongEntry, 'artist' | 'track' | 'title'>): string[] {
  const k = [fold(e.title)]
  if (e.artist && e.track) k.push(fold(`${e.artist} - ${e.track}`))
  return k
}

/** The song nowPlaying holds now, if it is worth a log line: a Station plays and sent a title that is not its own name. Pure. */
export function songOf(np: Pick<NowPlaying, 'station' | 'state' | 'title' | 'artist' | 'track'>, at: number): SongEntry | null {
  const st = np.station
  if (!st || np.state !== 'playing') return null
  const split = np.artist?.trim() && np.track?.trim() ? { artist: np.artist.trim(), track: np.track.trim() } : null
  const title = np.title?.trim() || (split ? `${split.artist} - ${split.track}` : np.track?.trim() || '')
  if (!title) return null
  const name = fold(st.name)
  if (fold(title) === name || (split && fold(`${split.artist} - ${split.track}`) === name)) return null
  return { at, uuid: st.uuid, station: st.name.trim() || st.uuid, ...(split ?? {}), title }
}

/** Entries younger than `days` (0 keeps all), at most SONGLOG_MAX. Pure. */
export function pruneSongs(list: readonly SongEntry[], days: Settings['trackLogDays'], now: number): SongEntry[] {
  const from = days > 0 ? now - days * DAY_MS : -Infinity
  const out = list.filter((e) => e.at >= from)
  return out.length > SONGLOG_MAX ? out.slice(0, SONGLOG_MAX) : out
}

/**
 * `list` with `e` added at the front, or the same list when `e` repeats the last song logged for its Station (by raw title
 * or by artist and track). A repeat that now has the artist and track the logged one lacked fills them in. Pure.
 */
export function addSong(list: readonly SongEntry[], e: SongEntry): SongEntry[] {
  const i = list.findIndex((x) => x.uuid === e.uuid)
  const last = i >= 0 ? list[i]! : null
  if (last) {
    const lk = keysOf(last)
    if (keysOf(e).some((k) => lk.includes(k))) {
      if (e.artist && e.track && !(last.artist && last.track)) {
        const next = list.slice()
        next[i] = { ...last, artist: e.artist, track: e.track }
        return next
      }
      return list as SongEntry[]
    }
  }
  return [e, ...list]
}

/** Stored entries, checked like any outside data: known keys, typed, cleaned and capped strings; newest first. Pure. */
export function sanitizeSongs(raw: unknown): SongEntry[] {
  if (!Array.isArray(raw)) return []
  const out: SongEntry[] = []
  for (const r of raw.slice(0, SONGLOG_MAX * 2)) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue
    const o = r as Record<string, unknown>
    const at = typeof o.at === 'number' && Number.isFinite(o.at) && o.at > 0 && o.at < 8.64e15 ? Math.floor(o.at) : null
    const uuid = typeof o.uuid === 'string' && /^[A-Za-z0-9][A-Za-z0-9:._-]{0,63}$/.test(o.uuid) ? o.uuid : null
    const station = textField(o.station)
    const title = textField(o.title, MAX_TITLE)
    if (at == null || !uuid || !station || !title) continue
    const artist = textField(o.artist)
    const track = textField(o.track, MAX_TITLE)
    out.push({ at, uuid, station, ...(artist && track ? { artist, track } : {}), title })
  }
  return out.sort((a, b) => b.at - a.at).slice(0, SONGLOG_MAX)
}

function save(list: readonly SongEntry[]): void {
  writeJSON(SONGLOG_KEY, list)
}

function setLog(next: SongEntry[]): void {
  if (next === songLog.peek()) return
  songLog.value = next
  save(next)
}

/** Read the stored log and drop what is older than the setting allows. */
export function loadSongLog(now = Date.now()): void {
  const stored = sanitizeSongs(readJSON<unknown>(SONGLOG_KEY, []))
  const kept = pruneSongs(stored, settings.peek().trackLogDays, now)
  songLog.value = kept
  if (kept.length !== stored.length) save(kept)
}

/** Log the song nowPlaying holds (if any, and if the log is on). Returns true when a line was added or filled in. */
export function captureSong(now = Date.now()): boolean {
  const s = settings.peek()
  if (!s.trackLog) return false
  const e = songOf(nowPlaying.peek(), now)
  if (!e) return false
  const cur = songLog.peek()
  const next = addSong(cur, e)
  if (next === cur) return false
  setLog(pruneSongs(next, s.trackLogDays, now))
  return true
}

/** The songs logged for one Station, newest first; `limit` caps how many. */
export function songsAt(uuid: string, limit?: number): SongEntry[] {
  const out: SongEntry[] = []
  for (const e of songLog.value) {
    if (e.uuid !== uuid) continue
    out.push(e)
    if (limit != null && out.length >= limit) break
  }
  return out
}

/** Empty the log, here and in storage. */
export function clearSongLog(): void {
  songLog.value = []
  try {
    kv.removeItem(SONGLOG_KEY)
  } catch (e) {
    log('data', `storage remove failed for ${SONGLOG_KEY}: ${String(e)}`, 'error')
  }
}

let armTimer: ReturnType<typeof setTimeout> | undefined
/** How long the first `[ clear ]` waits for the second. */
export const CLEAR_ARM_MS = 4000

/** `[ clear ]` asks twice (no browser dialog): the first press arms, a second within CLEAR_ARM_MS clears. True when cleared. */
export function requestClearSongLog(): boolean {
  clearTimeout(armTimer)
  if (clearArmed.peek()) {
    clearArmed.value = false
    clearSongLog()
    return true
  }
  clearArmed.value = true
  armTimer = setTimeout(() => (clearArmed.value = false), CLEAR_ARM_MS)
  return false
}

// ---------- export ----------

/** `YYYY-MM-DD HH:MM`, local time. Pure. */
export function songTime(at: number): string {
  const d = new Date(at)
  return `${dayKey(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** One CSV cell: quoted when needed (RFC 4180), and a leading = + - @ (or tab, CR) made inert for spreadsheets. Pure. */
export function csvCell(v: string): string {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** `time,station,artist,title`, oldest first, CRLF lines. Unsplit titles leave the artist empty. Pure. */
export function songsCsv(list: readonly SongEntry[]): string {
  const rows = ['time,station,artist,title']
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i]!
    const split = !!(e.artist && e.track)
    rows.push([songTime(e.at), e.station, split ? e.artist! : '', split ? e.track! : e.title].map(csvCell).join(','))
  }
  return rows.join('\r\n') + '\r\n'
}

/** One `Artist - Title` per line (the raw title when not split), oldest first, each song once. Pure. */
export function songsText(list: readonly SongEntry[]): string {
  const seen = new Set<string>()
  const lines: string[] = []
  for (let i = list.length - 1; i >= 0; i--) {
    const t = songText(list[i]!)
    const k = fold(t)
    if (seen.has(k)) continue
    seen.add(k)
    lines.push(t)
  }
  return lines.length ? lines.join('\n') + '\n' : ''
}

/** `monkalefm-songs-YYYY-MM-DD.csv` / `.txt`. Pure. */
export function songsFileName(kind: 'csv' | 'txt', now = new Date()): string {
  return `monkalefm-songs-${dayKey(now)}.${kind}`
}

/** Download the log as CSV or text. False when there is nothing to export. */
export function exportSongs(kind: 'csv' | 'txt'): boolean {
  const list = songLog.peek()
  if (list.length === 0) return false
  const body = kind === 'csv' ? songsCsv(list) : songsText(list)
  downloadBlob(new Blob([body], { type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8' }), songsFileName(kind))
  return true
}

/** The Song log's life: load and prune once, then log each new song, and prune again when the keep time changes. */
export function initSongLog(): () => void {
  loadSongLog()
  let days = settings.peek().trackLogDays
  const stopPrune = effect(() => {
    const d = settings.value.trackLogDays
    if (d === days) return
    days = d
    const cur = songLog.peek()
    const kept = pruneSongs(cur, d, Date.now())
    if (kept.length !== cur.length) setLog(kept)
  })
  // Only a change of song (or of the switch) logs: a new cover, a pause or a [ clear ] does not bring the same song back.
  let seen = ''
  const stopCapture = effect(() => {
    const on = settings.value.trackLog
    const e = songOf(nowPlaying.value, 0)
    if (!e) return
    const key = `${on}|${e.uuid}|${e.title}|${e.artist ?? ''}|${e.track ?? ''}`
    if (key === seen) return
    seen = key
    captureSong()
  })
  return () => {
    stopPrune()
    stopCapture()
  }
}
