// The Library page: one list, two filters. Favorites and Recent (History). Live moved to Discover (spec §20).
import { favorites, history, lastBackupAt, setCursor } from '../core/store'
import { backupDueNow, snoozeBackupReminder } from '../core/durability'
import { exportJson } from '../data'
import { StationList } from '../ui/StationList'
import { Box } from '../ui/kit'
import { SubTabs, type SubTabItem } from '../ui/SubTabs'
import { minute } from '../ui/clock'
import { relTime } from '../ui/format'
import { touch } from '../ui/mobile'
import { LIBRARY_FILTERS, libraryFilter, libraryList, type LibraryFilter } from './state'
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

export function LibraryView() {
  const f = libraryFilter.value
  void minute.value // Recent shows relative times
  const stations = libraryList.value
  const phone = touch.value
  const t = Date.now()
  const entries = history.value
  const n = stations.length
  return (
    <div class="lib">
      <SubTabs items={librarySubTabs()} active={f} onChange={(id) => setFilter(id as LibraryFilter)} label="Library" />
      {f === 'favorites' && <BackupReminder />}
      <Box class="lib__box" title={f === 'recent' ? 'Recent' : 'Favorites'} boxKey="s" right={<span class="tone-muted">{n} Stations</span>} focused>
        <div class="lib__body">
          {f === 'recent' ? (
            <StationList
              tab="library"
              stations={stations}
              extra={(i) => relTime(entries[i]!.playedAt, t)}
              empty="No Stations. Recent lists what you played, newest first."
            />
          ) : (
            <StationList
              tab="library"
              stations={stations}
              empty={
                phone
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
