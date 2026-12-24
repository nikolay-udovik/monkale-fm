// Global app state as Preact signals. The single source of truth that every module reads/writes.
// Persisted parts are saved by persist.ts (debounced) whenever they change.

import { signal, computed } from '@preact/signals'
import { DEFAULT_THEME_ID } from '../themes'
import type {
  AccountView,
  EqProfile,
  EqState,
  FavoriteEntry,
  HistoryEntry,
  InputMode,
  ListenerPresence,
  NowPlaying,
  Palette,
  Queue,
  RoomMessage,
  SavedSearch,
  SearchState,
  Settings,
  SocialState,
  Station,
  StatusLevel,
  StatusMessage,
  TabId,
} from './types'

export const DEFAULT_RELAYS = [
  'wss://nos.lol',
  'wss://relay.nostr.net',
  'wss://relay.ditto.pub',
  'wss://offchain.pub',
  'wss://nostr.mom',
  'wss://nostr.bitcoiner.social',
]

export const DEFAULT_SETTINGS: Settings = {
  theme: DEFAULT_THEME_ID,
  volume: 0.8,
  muted: false,
  fps: 30,
  showFps: false,
  vizMode: 'panel', // session: starts as vizDefault
  vizDefault: 'panel', // the measuring view (spec §29); a stored choice always wins
  vizAutoCycle: false,
  fetchTitles: true,
  covers: true,
  listenerCountry: 'auto',
  countryLookup: true,
  coverStyle: 'pixel',
  socialEnabled: false,
  chatNotify: false,
  chatSound: true,
  notifyMessages: false,
  notifyMentions: true,
  notifyJoins: false,
  relays: DEFAULT_RELAYS,
  countPlays: true,
  clickPlays: true,
  pageSize: 500,
  idleStation: 120, // 2 minutes (user, 2026-12-19)
  backupReminder: true,
  trackLog: true,
  trackLogDays: 1, // 24 hours: the log is for "what was that song?", a ♥ keeps one (user, 2026-12-19)
  keepLiked: true,
  recentOn: true,
  recentDays: 30,
  coverShows: 'song',
}

export const DEFAULT_EQ: EqState = {
  enabled: true,
  preamp: 0,
  gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  preset: 'flat',
}

export const IDLE_NOW_PLAYING: NowPlaying = {
  station: null,
  state: 'idle',
  access: 'none',
  recording: false,
}

// ---------- persisted ----------
export const favorites = signal<FavoriteEntry[]>([])
export const history = signal<HistoryEntry[]>([])
export const settings = signal<Settings>({ ...DEFAULT_SETTINGS })
export const eq = signal<EqState>({ ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] })
/** Custom EQ profiles (spec §30). */
export const eqProfiles = signal<EqProfile[]>([])
export const lastQuery = signal<string>('')
export const savedSearches = signal<SavedSearch[]>([])
/** Muted pubkeys (hex). */
export const mutes = signal<string[]>([])
/** ms since epoch of the last Favorites export; 0 = never. */
export const lastBackupAt = signal(0)
/** The backup reminder stays quiet until this time; 0 = not snoozed. */
export const backupSnoozedUntil = signal(0)

// ---------- session ----------
export const results = signal<Station[]>([])
export const search = signal<SearchState>({ query: '', status: 'idle' })
export const nowPlaying = signal<NowPlaying>({ ...IDLE_NOW_PLAYING })
export const queue = signal<Queue>({ source: 'other', list: [], index: -1 })
export const activeTab = signal<TabId>('library')
export const mode = signal<InputMode>('normal')
/** Per-tab list cursor (selected row index). */
export const cursors = signal<Record<string, number>>({})
export const status = signal<StatusMessage | null>(null)
export const palette = signal<Palette>({
  bg: '#0d0208',
  surface: '#16020a',
  fg: '#d5d3d3',
  muted: '#979797',
  accent: '#e6007a',
  accent2: '#19ff85',
  warn: '#ffb000',
  error: '#ff3b3b',
  border: '#43162a',
  glow: '#e6007a',
})
/** Cover image URL for the current track, if resolved. */
export const cover = signal<{ url: string; source: 'itunes' | 'caa' | 'wiki' | 'provider' | 'favicon'; link?: string } | null>(null)
export const helpOpen = signal(false)
/** Full-screen Visualizer overlay (key `F`, Shift+f). */
export const vizFullscreen = signal(false)
export const disclaimerOpen = signal(false)

// ---------- social ----------
export const account = signal<AccountView | null>(null)
export const socialState = signal<SocialState>({ conn: 'off', connected: 0, total: 0 })
export const listeners = signal<ListenerPresence[]>([])
export const roomMessages = signal<RoomMessage[]>([])

// ---------- pwa ----------
/** Stashed `beforeinstallprompt` event, when the browser offers install. */
export const installPrompt = signal<Event | null>(null)
export const updateReady = signal(false)

// ---------- derived ----------
export const favoriteUuids = computed(() => new Set(favorites.value.map((f) => f.station.uuid)))

export function isFavorite(uuid: string): boolean {
  return favoriteUuids.value.has(uuid)
}

let statusTimer: ReturnType<typeof setTimeout> | undefined

/** Show a message in the status line. Info/ok messages fade after 6 s. */
export function setStatus(text: string, level: StatusLevel = 'info', opts: { quiet?: boolean } = {}): void {
  status.value = { text, level, at: Date.now(), ...(opts.quiet ? { quiet: true } : {}) }
  clearTimeout(statusTimer)
  if (level === 'info' || level === 'ok') {
    statusTimer = setTimeout(() => {
      if (status.value?.text === text) status.value = null
    }, 6000)
  }
}

export function getCursor(tab: string): number {
  return cursors.value[tab] ?? 0
}

export function setCursor(tab: string, index: number): void {
  cursors.value = { ...cursors.value, [tab]: Math.max(0, index) }
}
