// The Song log: each song title a Station resolves is kept on this device with the time and the Station, so a Listener can
// look a song up later without Shazam, and export the list to build a playlist in another app (CSV or plain text).
// On by default (Settings → Data → Song log); kept 24 hours by default, or 7, 30, 90 days or forever. A liked song (♥) stays past
// the keep time (Keep liked songs, on by default), and can be exported on its own. Stored under its own key, mr:v1:songlog, never in the JSON backup.
import { computed, effect, signal } from '@preact/signals'
import { nowPlaying, setStatus, settings } from '../core/store'
import type { NowPlaying, Settings } from '../core/types'
import { readJSON, writeJSON } from '../core/persist'
import { kv } from '../core/storage'
import { textField } from '../core/sanitize'
import { cleanStreamTitle, dayKey, downloadBlob, pad2, parseArtistTitle } from '../core/util'
import { log } from '../core/log'
import { askConfirm } from '../social/modals'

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
  /** The Listener liked it (♥): it stays past the keep time. */
  liked?: true
}

/** The log, newest first. */
export const songLog = signal<SongEntry[]>([])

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
  if (!title || isPromo(title)) return null
  const name = fold(st.name)
  if (fold(title) === name || (split && fold(`${split.artist} - ${split.track}`) === name)) return null
  return { at, uuid: st.uuid, station: st.name.trim() || st.uuid, ...(split ?? {}), title }
}

/**
 * A title with a web address is the Station talking ("Tracklist: https://dancewave.online/"), not a song: never logged,
 * nothing to like (user, 2026-12-19). Pure.
 */
export function isPromo(title: string): boolean {
  return /\bhttps?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]{2,}/i.test(title)
}

/** A title back within this many of its Station's newest lines is a slogan taking turns with others, not a new song. */
export const RECENT_REPEAT = 3

/** Entries younger than `days` (0 keeps all), or liked while `keepLiked`, at most SONGLOG_MAX. Pure. */
export function pruneSongs(list: readonly SongEntry[], days: Settings['trackLogDays'], now: number, keepLiked = true): SongEntry[] {
  const from = days > 0 ? now - days * DAY_MS : -Infinity
  const out = list.filter((e) => (keepLiked && e.liked) || e.at >= from)
  return out.length > SONGLOG_MAX ? out.slice(0, SONGLOG_MAX) : out
}

/**
 * `list` with `e` added at the front, or the same list when `e` repeats one of the last RECENT_REPEAT songs logged for its
 * Station (by raw title or by artist and track): the same song again, or slogans taking turns ("All about Dance…",
 * "Tracklist: …", every 15 s, user 2026-12-19). A repeat of the last one that now has the artist and track it lacked fills
 * them in. Pure.
 */
export function addSong(list: readonly SongEntry[], e: SongEntry): SongEntry[] {
  const ek = keysOf(e)
  let seen = 0
  for (let i = 0; i < list.length && seen < RECENT_REPEAT; i++) {
    const x = list[i]!
    if (x.uuid !== e.uuid) continue
    seen++
    const xk = keysOf(x)
    if (!ek.some((k) => xk.includes(k))) continue
    if (seen === 1 && e.artist && e.track && !(x.artist && x.track)) {
      const next = list.slice()
      next[i] = { ...x, artist: e.artist, track: e.track }
      return next
    }
    return list as SongEntry[]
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
    out.push({ at, uuid, station, ...(artist && track ? { artist, track } : {}), title, ...(o.liked === true ? { liked: true as const } : {}) })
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
  const read = sanitizeSongs(readJSON<unknown>(SONGLOG_KEY, []))
  const stored = repairSongs(read)
  const s = settings.peek()
  const kept = pruneSongs(stored, s.trackLogDays, now, s.keepLiked)
  songLog.value = kept
  if (kept.length !== read.length || stored !== read) save(kept)
}

/**
 * Lines logged before a title format was understood, made right (user, 2026-12-19: one Radio Monte Carlo song logged 4
 * times, 46 lines in 10 minutes): a packed title cleaned (cleanStreamTitle) and split, then each Station's repeats folded
 * together as addSong would have; a liked repeat keeps the like. The same array when nothing changes. Pure.
 */
export function repairSongs(list: readonly SongEntry[]): SongEntry[] {
  let changed = false
  let out: SongEntry[] = []
  for (let i = list.length - 1; i >= 0; i--) {
    let e = list[i]!
    if (!e.liked && isPromo(e.title)) {
      changed = true
      continue
    }
    const clean = cleanStreamTitle(e.title)
    if (clean !== e.title) {
      const p = parseArtistTitle(clean)
      e = { ...e, title: clean, ...(p ? { artist: p.artist, track: p.track } : {}) }
      changed = true
    }
    const next = addSong(out, e)
    if (next === out || next.length === out.length) {
      changed = true
      const ek = keysOf(e)
      const j = next.findIndex((x) => x.uuid === e.uuid && keysOf(x).some((k) => ek.includes(k)))
      if (e.liked && j >= 0 && !next[j]!.liked) {
        const copy = next.slice()
        copy[j] = { ...next[j]!, liked: true }
        out = copy
        continue
      }
    }
    out = next
  }
  return changed ? out : (list as SongEntry[])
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
  setLog(pruneSongs(next, s.trackLogDays, now, s.keepLiked))
  return true
}

// ---------- like ----------

/**
 * Where the song nowPlaying holds sits in `list`: the newest line of its Station, when that line is this song (playing or
 * paused). -1 when nothing plays, the Station sent no song, or the song is not logged. Pure.
 */
export function currentSongIndex(list: readonly SongEntry[], np: Pick<NowPlaying, 'station' | 'state' | 'title' | 'artist' | 'track'>): number {
  const e = songOf(np.state === 'paused' ? { ...np, state: 'playing' } : np, 0)
  if (!e) return -1
  const i = list.findIndex((x) => x.uuid === e.uuid)
  if (i < 0) return -1
  const ek = keysOf(e)
  return keysOf(list[i]!).some((k) => ek.includes(k)) ? i : -1
}

/** A song plays (or is paused) that the Listener can like: the Song log is on and the Station sent a title. */
export const canLike = computed(() => {
  const np = nowPlaying.value
  return settings.value.trackLog && !!songOf(np.state === 'paused' ? { ...np, state: 'playing' } : np, 0)
})

/** The song playing now is liked. */
export const nowLiked = computed(() => {
  const list = songLog.value
  const i = currentSongIndex(list, nowPlaying.value)
  return i >= 0 && !!list[i]!.liked
})

/** `e` liked or not. Pure. */
function withLike(e: SongEntry, on: boolean): SongEntry {
  if (on) return { ...e, liked: true }
  const { liked: _, ...rest } = e
  return rest
}

/** Like or unlike one line of the log (found by its time and Station). The new state, or null when it is not in the log. */
export function toggleLike(e: Pick<SongEntry, 'at' | 'uuid'>): boolean | null {
  const list = songLog.peek()
  const i = list.findIndex((x) => x.at === e.at && x.uuid === e.uuid)
  if (i < 0) return null
  const on = !list[i]!.liked
  const next = list.slice()
  next[i] = withLike(list[i]!, on)
  setLog(next)
  return on
}

/** Like or unlike the song playing now. The new state, or null when there is no song to like (or the log is off). */
export function toggleLikeNow(now = Date.now()): boolean | null {
  if (!settings.peek().trackLog) return null
  captureSong(now)
  const list = songLog.peek()
  const i = currentSongIndex(list, nowPlaying.peek())
  return i < 0 ? null : toggleLike(list[i]!)
}

/** `l` and the ♡ buttons: like or unlike the song playing now, and say so. */
export function likePlaying(): void {
  if (!settings.peek().trackLog) return setStatus('the Song log is off: turn it on in Settings → Data to like songs', 'warn')
  const on = toggleLikeNow()
  if (on == null) return setStatus('no song to like: the Station sent no title', 'warn')
  const list = songLog.peek()
  const e = list[currentSongIndex(list, nowPlaying.peek())]
  const t = e ? songText(e) : ''
  setStatus(on ? `♥ saved to your songs: ${t}` : `removed from your songs: ${t}`, on ? 'ok' : 'info')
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

/** `[ clear ]` and Settings → Data → `[ clear song log ]`: ask in a dialog, then empty the log. True when cleared. */
export async function confirmClearSongLog(): Promise<boolean> {
  const n = songLog.peek().length
  if (n === 0) return false
  const ok = await askConfirm({
    title: 'Clear the song log?',
    body: [`This deletes the ${n === 1 ? 'song' : `${n} songs`} kept on this device, liked ones too. It cannot be undone.`],
    yes: 'Clear',
  })
  if (ok) clearSongLog()
  return ok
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

/** `monkalefm-songs-YYYY-MM-DD.csv` / `.txt`, `monkalefm-liked-songs-…` for the liked ones only. Pure. */
export function songsFileName(kind: 'csv' | 'txt', now = new Date(), liked = false): string {
  return `monkalefm-${liked ? 'liked-' : ''}songs-${dayKey(now)}.${kind}`
}

/** Download the log, or only the liked songs, as CSV or text. False when there is nothing to export. */
export function exportSongs(kind: 'csv' | 'txt', liked = false): boolean {
  const list = liked ? songLog.peek().filter((e) => e.liked) : songLog.peek()
  if (list.length === 0) return false
  const body = kind === 'csv' ? songsCsv(list) : songsText(list)
  downloadBlob(new Blob([body], { type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8' }), songsFileName(kind, new Date(), liked))
  return true
}

/** The Song log's life: load and prune once, then log each new song, and prune again when the keep time or Keep liked songs changes. */
export function initSongLog(): () => void {
  loadSongLog()
  let rule = `${settings.peek().trackLogDays}|${settings.peek().keepLiked}`
  const stopPrune = effect(() => {
    const { trackLogDays: d, keepLiked } = settings.value
    if (`${d}|${keepLiked}` === rule) return
    rule = `${d}|${keepLiked}`
    const cur = songLog.peek()
    const kept = pruneSongs(cur, d, Date.now(), keepLiked)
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
