// The Library page: one list, three filters. Favorites, Recent (History) and Songs (the Song log, while it is on). Live
// moved to Discover (spec §20).
import { favorites, history, lastBackupAt, setCursor } from '../core/store'
import { backupDueNow, snoozeBackupReminder } from '../core/durability'
import { exportJson } from '../data'
import { StationList } from '../ui/StationList'
import { Box, WinKey } from '../ui/kit'
import { SubTabs, type SubTabItem } from '../ui/SubTabs'
import { minute } from '../ui/clock'
import { relTime } from '../ui/format'
import { touch } from '../ui/mobile'
import { useEffect, useRef } from 'preact/hooks'
import { libraryAll, libraryFilter, libraryFilters, libraryFindOpen, libraryList, libraryQuery, librarySongs, likedOnly, shownFilter, type LibraryFilter } from './state'
import { songLog } from './songlog'
import { SongList, SongsBar } from './SongsView'
import './library.css'

export function setFilter(f: LibraryFilter): void {
  if (libraryFilter.peek() === f) return
  libraryFilter.value = f
  setCursor('library', 0)
}

const TAB_TITLES: Record<LibraryFilter, string> = {
  favorites: 'Stations you saved',
  recent: 'what you played, newest first',
  tracks: 'songs you heard, newest first',
}

/** The Library's sub-tabs: `‹[ ★ Favorites 12 ] [ ⟲ Recent 3 ] [ ♪ Songs 40 ]› [ ]` (Songs only while the Song log is on). */
export function librarySubTabs(): SubTabItem[] {
  const counts: Record<LibraryFilter, number> = { favorites: favorites.value.length, recent: history.value.length, tracks: songLog.value.length }
  return libraryFilters().map((f) => ({
    id: f.id,
    glyph: f.glyph,
    label: f.label,
    count: counts[f.id],
    title: TAB_TITLES[f.id],
  }))
}

/** One gentle line above the Favorites: `[--] 12 Favorites, last backup: never · [ back up ] [ later ]`. */
export function BackupReminder() {
  const now = Date.now()
  if (!backupDueNow(now)) return null
  const last = lastBackupAt.value
  return (
    <div class="lib__backup" role="status">
      <span class="tone-muted">[--]</span> {favorites.value.length} Favorites, last backup: {last ? relTime(last, now) : 'never'}
      <span class="tone-muted"> · </span>
      <button class="lib__backup-btn tone-accent" onClick={() => exportJson({ includeAccountKey: false })} title="download a JSON backup of your Favorites and settings">
        [ back up ]
      </button>{' '}
      <button class="lib__backup-btn tone-muted" onClick={() => snoozeBackupReminder()} title="ask again in 30 days">
        [ later ]
      </button>
    </div>
  )
}

/** Desktop: open the Library's filter box and put the caret in it (`/`). */
export function openLibraryFind(): void {
  libraryFindOpen.value = true
  queueMicrotask(() => document.querySelector<HTMLInputElement>('.lib__find input')?.focus())
}

/**
 * The filter box over the list (desktop, after `/`): typing narrows Favorites or Recent by name, genre, country or language.
 * Enter or the down arrow hands the keys back to the list and keeps the filter; Esc clears it and closes the box.
 */
function LibraryFind() {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <div class="lib__find">
      <WinKey k="/" />
      <input
        ref={ref}
        type="search"
        spellcheck={false}
        autocomplete="off"
        placeholder={shownFilter.value === 'tracks' ? 'filter: a song, artist or Station' : 'filter: a name, genre, country or language'}
        aria-label="Filter this list"
        value={libraryQuery.value}
        onInput={(e) => {
          libraryQuery.value = e.currentTarget.value
          setCursor('library', 0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            libraryQuery.value = ''
            libraryFindOpen.value = false
            setCursor('library', 0)
            e.currentTarget.blur()
          } else if (e.key === 'Enter' || e.key === 'ArrowDown') {
            e.preventDefault()
            if (!libraryQuery.value.trim()) libraryFindOpen.value = false
            e.currentTarget.blur()
          }
        }}
        onBlur={() => {
          if (!libraryQuery.peek().trim()) libraryFindOpen.value = false
        }}
      />
    </div>
  )
}

function count(n: number, all: number, noun: string): string {
  return n === all ? `${n} ${noun}` : `${n} of ${all} ${noun}`
}

export function LibraryView() {
  const f = shownFilter.value
  void minute.value // Recent shows relative times
  const stations = libraryList.value
  const phone = touch.value
  const t = Date.now()
  // Recent's relative times follow the rows shown (the filter may skip some).
  const when = new Map(history.value.map((h) => [h.station.uuid, h.playedAt]))
  const songs = f === 'tracks'
  const n = songs ? librarySongs.value.length : stations.length
  const all = songs ? (likedOnly.value ? songLog.value.filter((e) => e.liked).length : songLog.value.length) : libraryAll.value.length
  const find = !phone && (libraryFindOpen.value || libraryQuery.value.trim() !== '')
  return (
    <div class="lib">
      <SubTabs items={librarySubTabs()} active={f} onChange={(id) => setFilter(id as LibraryFilter)} label="Library" />
      {f === 'favorites' && <BackupReminder />}
      {songs && <SongsBar />}
      <Box
        class="lib__box"
        title={songs ? (likedOnly.value ? 'Liked songs' : 'Songs') : f === 'recent' ? 'Recent' : 'Favorites'}
        boxKey="s"
        right={<span class="tone-muted">{count(n, all, songs ? 'songs' : 'Stations')}</span>}
        focused
      >
        <div class="lib__body">
          {find && <LibraryFind />}
          {songs ? (
            <SongList
              empty={
                find
                  ? 'No songs match. Esc clears the filter.'
                  : likedOnly.value
                  ? 'No liked songs yet. Like the song playing with ♡ in the player, or here with l.'
                  : 'No songs yet. When a Station sends a song title, it shows here.'
              }
            />
          ) : f === 'recent' ? (
            <StationList
              tab="library"
              stations={stations}
              extra={(i) => relTime(when.get(stations[i]!.uuid) ?? t, t)}
              empty={find ? 'No Stations match. Esc clears the filter.' : 'No Stations. Recent lists what you played, newest first.'}
            />
          ) : (
            <StationList
              tab="library"
              stations={stations}
              empty={
                find
                  ? 'No Stations match. Esc clears the filter.'
                  : phone
                  ? 'No Stations. Tap the ☆ on a Station to save it. Find Stations on the Discover page.'
                  : 'No Favorites yet. Favorite a Station with ★ in the player bar or on the Station page. Find Stations on the Discover page.'
              }
            />
          )}
        </div>
      </Box>
    </div>
  )
}
