// The Library page: one list, two filters. Favorites and Recent (History). Live moved to Discover (spec §20).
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
import { LIBRARY_FILTERS, libraryAll, libraryFilter, libraryFindOpen, libraryList, libraryQuery, type LibraryFilter } from './state'
import './library.css'

export function setFilter(f: LibraryFilter): void {
  if (libraryFilter.peek() === f) return
  libraryFilter.value = f
  setCursor('library', 0)
}

/** The Library's sub-tabs: `‹[ ♥ Favorites 12 ] [ ⟲ Recent 3 ]› [ ]`. */
export function librarySubTabs(): SubTabItem[] {
  const counts: Record<LibraryFilter, number> = { favorites: favorites.value.length, recent: history.value.length }
  return LIBRARY_FILTERS.map((f) => ({
    id: f.id,
    label: `${f.glyph} ${f.label}`,
    count: counts[f.id],
    title: f.id === 'recent' ? 'what you played, newest first' : 'Stations you saved',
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
        placeholder="filter: a name, genre, country or language"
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

export function LibraryView() {
  const f = libraryFilter.value
  void minute.value // Recent shows relative times
  const stations = libraryList.value
  const phone = touch.value
  const t = Date.now()
  // Recent's relative times follow the rows shown (the filter may skip some).
  const when = new Map(history.value.map((h) => [h.station.uuid, h.playedAt]))
  const n = stations.length
  const all = libraryAll.value.length
  const find = !phone && (libraryFindOpen.value || libraryQuery.value.trim() !== '')
  return (
    <div class="lib">
      <SubTabs items={librarySubTabs()} active={f} onChange={(id) => setFilter(id as LibraryFilter)} label="Library" />
      {f === 'favorites' && <BackupReminder />}
      <Box class="lib__box" title={f === 'recent' ? 'Recent' : 'Favorites'} boxKey="s" right={<span class="tone-muted">{n === all ? `${n} Stations` : `${n} of ${all} Stations`}</span>} focused>
        <div class="lib__body">
          {find && <LibraryFind />}
          {f === 'recent' ? (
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
                  ? 'No Stations. Tap the ♡ on a Station to save it. Find Stations on the Discover page.'
                  : 'No Favorites yet. Favorite a Station with ♥ in the player bar or on the Station page. Find Stations on the Discover page.'
              }
            />
          )}
        </div>
      </Box>
    </div>
  )
}
