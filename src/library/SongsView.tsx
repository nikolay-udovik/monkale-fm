// Library → Songs: the Song log, newest first. A row copies its `Artist - Title` (click, tap, or Enter on the cursor row);
// its ♡ likes it (or l on the cursor row). The bar above shows only the liked songs, exports what it shows as CSV or text
// for a playlist elsewhere, and clears the log (press twice).
import { getCursor, setCursor, setStatus, settings } from '../core/store'
import type { KeyInput } from '../core/types'
import { signal } from '@preact/signals'
import { readJSON, writeJSON } from '../core/persist'
import { CloseX, Empty } from '../ui/kit'
import { VirtualList } from '../ui/VirtualList'
import { clampIndex } from '../ui/virtual'
import { copyText } from '../ui/actions'
import { touch as touchUi } from '../ui/mobile'
import { viewRows } from '../ui/state'
import { dayKey, pad2 } from '../core/util'
import { likeGlyph } from '../ui/glyphs'
import { confirmClearSongLog, exportSongs, songLog, songLine, songText, songTime, toggleLike, type SongEntry } from './songlog'
import { librarySongs, likedOnly } from './state'

/** Touch rows: tall enough for a finger. */
const TOUCH_SONG_H = 44

/** `14:05` today, `12-17 14:05` before. Pure. */
export function rowTime(at: number, now = Date.now()): string {
  const d = new Date(at)
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  return dayKey(d) === dayKey(new Date(now)) ? hm : `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hm}`
}

/** What the Song log is, in the note over it: what lands here, when it goes, how to keep and export. Pure. */
export function songsNoteText(days: number, keepLiked = true): string {
  const keep = days === 0 ? '' : days === 1 ? '24 hours' : `${days} days`
  const wiped = !keep ? 'They stay until you clear them.' : keepLiked ? `They're wiped after ${keep} unless you ♥ save them.` : `They're wiped after ${keep}, ♥ saved ones too.`
  return `Songs you hear on the radio land here. ${wiped} Export them to build a playlist in another app.`
}

const SONGS_NOTE_KEY = 'mr:v1:songsNote'
/** The note was closed: it stays closed (until the app's data is erased). */
export const songsNoteClosed = signal(readJSON<boolean>(SONGS_NOTE_KEY, false) === true)
export function closeSongsNote(): void {
  writeJSON(SONGS_NOTE_KEY, true)
  songsNoteClosed.value = true
}

/** The framed note over the Songs list, on every screen, until its close ✕ (user, 2026-12-19). */
function SongsNote() {
  if (songsNoteClosed.value) return null
  return (
    <div class="lib__note" data-title="song log" role="note">
      <span class="lib__note-x">
        <CloseX onClick={closeSongsNote} title="close this note" />
      </span>
      {songsNoteText(settings.value.trackLogDays, settings.value.keepLiked)}
    </div>
  )
}

export async function copySong(e: SongEntry): Promise<void> {
  const t = songText(e)
  const ok = await copyText(t)
  setStatus(ok ? `copied: ${t}` : 'could not copy the song', ok ? 'ok' : 'warn')
}

function onExport(kind: 'csv' | 'txt'): void {
  const liked = likedOnly.peek()
  if (!exportSongs(kind, liked)) setStatus(liked ? 'no liked songs to export yet' : 'no songs to export yet', 'warn')
}

/** Like or unlike a song of the list, and say so. */
export function likeSong(e: SongEntry): void {
  const on = toggleLike(e)
  if (on != null) setStatus(on ? `${likeGlyph(true)} saved to your songs: ${songText(e)}` : `removed from your songs: ${songText(e)}`, on ? 'ok' : 'info')
}

function onClear(): void {
  void confirmClearSongLog().then((ok) => {
    if (!ok) return
    setCursor('library', 0)
    setStatus('song log cleared', 'ok')
  })
}

/** The line over the Songs list: what it is, and `[ ♥ show liked only ] [ export CSV ] [ export text ] [ clear ]`. */
export function SongsBar() {
  const liked = likedOnly.value
  const empty = (liked ? songLog.value.filter((e) => e.liked) : songLog.value).length === 0
  // Touch: a short line, then the four buttons as an even row of finger-sized cells (no [ ] brackets).
  const t = touchUi.value
  const label = (desk: string, touch: string) => (t ? touch : `[ ${desk} ]`)
  return (
    <div class={`lib__songs${t ? ' lib__songs--touch' : ''}`} role="group" aria-label="Song log">
      <SongsNote />
      <div class="lib__songs-acts">
        <button
          class={`lib__backup-btn ${liked ? 'tone-accent2' : 'tone-muted'}`}
          aria-pressed={liked}
          onClick={() => (likedOnly.value = !liked)}
          title={liked ? 'show every song' : 'show and export only the songs you liked'}
        >
          {label(`${likeGlyph(liked)} show liked only`, `${likeGlyph(liked)} liked`)}
        </button>{' '}
        <button class="lib__backup-btn tone-accent" disabled={empty} onClick={() => onExport('csv')} title={`download time, Station, artist and title${liked ? ' of the liked songs' : ''} as CSV`}>
          {label('export CSV', '⇩ CSV')}
        </button>{' '}
        <button class="lib__backup-btn tone-accent" disabled={empty} onClick={() => onExport('txt')} title={`download one 'Artist - Title' per line${liked ? ', liked songs only' : ''}`}>
          {label('export text', '⇩ text')}
        </button>{' '}
        <button class="lib__backup-btn tone-muted" disabled={songLog.value.length === 0} onClick={onClear} title="empty the song log on this device (asks first)">
          {label('clear', 'clear')}
        </button>
      </div>
    </div>
  )
}

/** The songs, one per row: time, `Artist – Title`, Station (muted). The cursor row is reverse video. */
export function SongList(props: { empty: string }) {
  const list = librarySongs.value
  const n = list.length
  const cur = clampIndex(getCursor('library'), n)
  const touch = touchUi.value
  const now = Date.now()
  if (n === 0) return <Empty>{props.empty}</Empty>
  return (
    <div class="mr-list lib__songlist">
      <VirtualList
        count={n}
        rowH={touch ? TOUCH_SONG_H : undefined}
        reveal={cur}
        onRows={(r) => (viewRows.value = r)}
        onRowClick={(i, ev) => {
          setCursor('library', i)
          const e = list[i]
          if (!e) return
          if ((ev.target as Element | null)?.closest?.('.lib-song__like')) likeSong(e)
          else void copySong(e)
        }}
        renderRow={(i) => {
          const e = list[i]!
          const sel = i === cur
          return (
            <div class={`mr-row lib-song${sel ? ' is-sel' : ''}${e.liked ? ' is-liked' : ''}`} title={`${songTime(e.at)} · ${e.station} · click to copy`}>
              <button class="lib-song__like" aria-pressed={!!e.liked} aria-label={e.liked ? `Unlike ${songText(e)}` : `Like ${songText(e)}`} title={e.liked ? 'unlike' : 'like'} tabIndex={-1}>
                {likeGlyph(!!e.liked)}
              </button>
              {touch ? (
                // Phone: the song gets the width, the time and Station a muted line under it.
                <span class="lib-song__two">
                  <span class="lib-song__line">{songLine(e)}</span>
                  <span class="lib-song__sub tone-muted">
                    {rowTime(e.at, now)} · {e.station}
                  </span>
                </span>
              ) : (
                <>
                  <span class="lib-song__time tone-muted">{rowTime(e.at, now)}</span>
                  <span class="lib-song__line" data-key={sel ? 'Enter' : undefined}>
                    {songLine(e)}
                  </span>
                  <span class="lib-song__station tone-muted">{e.station}</span>
                </>
              )}
            </div>
          )
        }}
      />
    </div>
  )
}

/**
 * Keys on the Songs tab (desktop): j/k and the arrows move, g/G and Home/End jump, PageUp/PageDown and Ctrl-d/u page,
 * Enter and y copy the song under the cursor, l likes or unlikes it. Other keys fall through to the shell.
 */
export function songsOnKey(k: KeyInput): boolean {
  if (k.alt || k.meta) return false
  const list = librarySongs.peek()
  const n = list.length
  const at = clampIndex(getCursor('library'), n)
  const move = (d: number) => {
    if (n) setCursor('library', clampIndex(at + d, n))
    return true
  }
  const half = Math.max(1, Math.floor(viewRows.value / 2))
  if (k.ctrl) return k.key === 'd' ? move(half * k.count) : k.key === 'u' ? move(-half * k.count) : false
  switch (k.key) {
    case 'j':
    case 'ArrowDown':
      return move(k.count)
    case 'k':
    case 'ArrowUp':
      return move(-k.count)
    case 'g':
    case 'Home':
      return move(-n)
    case 'G':
    case 'End':
      return move(n)
    case 'PageDown':
      return move(half * k.count)
    case 'PageUp':
      return move(-half * k.count)
    case 'Enter':
    case 'y': {
      const e = list[at]
      if (e) void copySong(e)
      return true
    }
    case 'l': {
      const e = list[at]
      if (e) likeSong(e)
      return true
    }
    default:
      return false
  }
}
