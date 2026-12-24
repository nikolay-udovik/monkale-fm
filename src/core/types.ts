// Core domain types: the contract every module codes against.
// Change only through the orchestrator.

import type { ComponentType } from 'preact'

// ---------- Stations ----------

export interface Station {
  /** Radio Browser `stationuuid`. Stable key for Favorites. */
  uuid: string
  name: string
  /** Stream URL (Radio Browser `url_resolved`, falling back to `url`). */
  url: string
  homepage?: string
  favicon?: string
  country?: string
  /** ISO 3166-1 alpha-2, upper case. */
  countrycode?: string
  state?: string
  /** Comma-joined in Radio Browser; lower-cased, first value kept here (search, filters). */
  language?: string
  /** Every language Radio Browser lists, lower-cased, when there is more than one (`language` is the first). */
  languages?: string[]
  /** Lower-cased, trimmed, deduped. */
  tags: string[]
  codec?: string
  /** kbps; 0 or undefined when unknown. */
  bitrate?: number
  hls?: boolean
  votes?: number
  clickcount?: number
  clicktrend?: number
  geo?: { lat: number; lon: number }
  /** Stream URL scheme is https. */
  https?: boolean
  lastcheckok?: boolean
}

export interface FavoriteEntry {
  station: Station
  addedAt: number
}

export interface HistoryEntry {
  station: Station
  playedAt: number
}

// ---------- Search ----------

export type SortKey =
  | 'votes'
  | 'clicks'
  | 'trend'
  | 'bitrate'
  | 'name'
  | 'country'
  | 'codec'
  | 'random'

export interface SortSpec {
  key: SortKey
  dir: 'asc' | 'desc'
}

export interface ParsedQuery {
  /** Free words, joined with a space: API `name`. */
  name: string
  tags: string[]
  countrycodes: string[]
  country?: string
  languages: string[]
  codecs: string[]
  bitrateMin?: number
  bitrateMax?: number
  votesMin?: number
  clicksMin?: number
  httpsOnly: boolean
  geoOnly: boolean
  /** true = HLS only, false = exclude HLS, undefined = either. */
  hls?: boolean
  favOnly: boolean
  sort: SortSpec[]
  limit: number
  /** Tokens that could not be understood; shown as a warning. */
  unknown: string[]
}

export interface FacetBucket {
  value: string
  label: string
  count: number
}

export interface Facets {
  countries: FacetBucket[]
  tags: FacetBucket[]
  codecs: FacetBucket[]
  languages: FacetBucket[]
  bitrates: FacetBucket[]
}

export type FacetKind = keyof Facets

export interface SearchState {
  query: string
  status: 'idle' | 'loading' | 'done' | 'error'
  error?: string
  /** ms the last search took. */
  tookMs?: number
  /** Count before client-side limiting, for the header echo. */
  total?: number
  /** No exact name match: the list holds close (typo-tolerant) matches. */
  fuzzy?: boolean
}

// ---------- Playback ----------

/**
 * How much of the audio the page can reach.
 * cors: full Web Audio (EQ, Visualizers, Recording).
 * opaque: plays, but no sample access.
 * none: nothing playing.
 */
export type AudioAccess = 'none' | 'cors' | 'opaque'

export type PlayState = 'idle' | 'loading' | 'playing' | 'paused' | 'reconnecting' | 'error'

export interface NowPlaying {
  station: Station | null
  state: PlayState
  access: AudioAccess
  /** Raw ICY StreamTitle, if known. */
  title?: string
  artist?: string
  track?: string
  /** A picture of the current track from the stream host's now-playing API (https), if it sent one. */
  thumb?: string
  /** Human-readable reason when state === 'error'. */
  error?: string
  /** Date.now() when playback (re)started. */
  startedAt?: number
  /** The URL that actually played after the https ladder. */
  playingUrl?: string
  recording: boolean
  recordingStartedAt?: number
}

export type QueueSource = 'favorites' | 'search' | 'history' | 'map' | 'social' | 'other'

export interface Queue {
  source: QueueSource
  list: Station[]
  index: number
}

export interface EqState {
  enabled: boolean
  /** dB, -12..12 */
  preamp: number
  /** 10 bands, dB, -12..12. Frequencies: EQ_BANDS. */
  gains: number[]
  preset: string
  /** Name of the custom EQ profile in use (one of `eqProfiles`), remembered across reloads. Absent for a built-in preset. */
  profile?: string
}

/** A saved custom EQ curve (spec §30). Built-in presets are not profiles. */
export interface EqProfile {
  /** 1..32 characters, no control or bidi characters; unique ignoring case. */
  name: string
  /** dB, -12..12 */
  preamp: number
  /** 10 bands, dB, -12..12. */
  gains: number[]
}

export const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const

// ---------- Visualizers ----------

/** A Visualizer id from the Visualizer registry (src/viz/modes). */
export type VizMode = string

// ---------- Look ----------

/** A Theme id from the Theme registry (src/themes). */
export type ThemeId = string

/** Theme tokens as hex strings; mirrored into CSS variables by the UI. */
export interface Palette {
  bg: string
  surface: string
  fg: string
  muted: string
  accent: string
  accent2: string
  warn: string
  error: string
  border: string
  glow: string
}

// ---------- Settings ----------

/** 'pixel': pixel-art covers (default, terminal look); 'image': the real image. */
export type CoverStyle = 'pixel' | 'image'

export interface Settings {
  theme: ThemeId
  /** 0..1 */
  volume: number
  muted: boolean
  fps: 15 | 30 | 60
  showFps: boolean
  /** The Visualizer on screen now. A session value: v/V/w, auto-cycle and `:viz <id>` change it, a save never writes it (a stored one is read as `vizDefault`). */
  vizMode: VizMode
  /** The Visualizer the Station page and full screen open with. The only one that is saved; set with the ★ action, `D`, `:viz default`. */
  vizDefault: VizMode
  vizAutoCycle: boolean
  /** Read titles: ICY over a second connection (doubles bandwidth), else the stream host's public now-playing API. */
  fetchTitles: boolean
  covers: boolean
  /** Country flag shared with Presence and chat in Social mode: 'auto' (from browser locale/time zone), 'off', or an ISO 3166-1 alpha-2 code. */
  listenerCountry: string
  /** In `auto`, look the country up from the IP (wtfismyip.com) while Social mode is on. Opt-out. */
  countryLookup: boolean
  coverStyle: CoverStyle
  socialEnabled: boolean
  /** A desktop or phone notification, and an unread count in the tab title, for new messages in your current Station Room while this tab is in the background. Needs the browser's permission. Off by default. */
  chatNotify: boolean
  /** A short chime with each chat notification (only while `chatNotify` is on). */
  chatSound: boolean
  /** With `chatNotify`: every new message in your Station Room. Off by default (user, 2026-12-24). */
  notifyMessages: boolean
  /** With `chatNotify`: a message that mentions you (`@yourname`). On by default. */
  notifyMentions: boolean
  /** With `chatNotify`: someone starts playing your Station. Off by default. */
  notifyJoins: boolean
  relays: string[]
  /** Tell Radio Browser, anonymously, which Station you play (once per Station per day). On by default. */
  countPlays: boolean
  /** Discover: one mouse click on a Station plays it (no select-then-play). Mouse only; touch keeps tap-to-select. On by default. */
  clickPlays: boolean
  /** Stations a search loads at a time (then more as the list scrolls); a search's own `limit:` wins. 500 by default. */
  pageSize: 250 | 500 | 1000 | 2000
  /** Seconds without input, while a Station plays, before the Station page shows. 0 = off. */
  idleStation: 0 | 30 | 60 | 120
  /** Remind about a JSON backup in Library → Favorites once there are 10 or more Favorites. On by default. */
  backupReminder: boolean
  /** Song log: each resolved track title is kept on this device with the time and the Station (Library → Tracks). On by default. */
  trackLog: boolean
  /** Days the Song log keeps a track; 0 = forever. */
  trackLogDays: 0 | 1 | 7 | 30 | 90
  /** Liked songs (♥) stay in the Song log past the keep time. On by default. */
  keepLiked: boolean
  /** Library → Recent: remember the Stations played. Off: nothing is kept, the list is emptied and the Recent tab hides. On by default. */
  recentOn: boolean
  /** Days a Station stays in Recent after it last played; 0 = forever. */
  recentDays: 0 | 7 | 30 | 90
  /** What the big cover shows first when there is both: the song's art or the Station's logo (a click flips it). */
  coverShows: 'song' | 'logo'
}

export interface SavedSearch {
  name: string
  query: string
}

/** Everything persisted under mr:v1:state. */
export interface PersistedState {
  schema: 1
  favorites: FavoriteEntry[]
  history: HistoryEntry[]
  settings: Settings
  eq: EqState
  /** Custom EQ profiles, in the order they were saved. */
  eqProfiles: EqProfile[]
  lastQuery: string
  savedSearches: SavedSearch[]
  /** Muted pubkeys (hex). */
  mutes: string[]
  /** ms since epoch of the last JSON or M3U export of the Favorites; 0 = never. */
  lastBackupAt: number
  /** The backup reminder stays quiet until this time (ms since epoch); 0 = not snoozed. */
  backupSnoozedUntil: number
  /**
   * Set by `migrate()` for stored data only (never for imports): what the stored copy carried that this version does not
   * know (top-level fields; unknown settings stay inside `settings`) and the schema it was written with. Saved back untouched,
   * so an older Release cannot destroy data a newer one wrote. Not part of snapshots or backups.
   */
  kept?: { schema: number; fields: Record<string, unknown> }
}

// ---------- UI ----------

/** The pages, in the order of the tab bar and keys 1-3. */
export const TAB_IDS = ['discover', 'library', 'settings'] as const
export type PageId = (typeof TAB_IDS)[number]
/** A page, or `station`: the Now playing sheet, shown over the page it was opened from (not a tab of its own). */
export type TabId = PageId | 'station'

export type InputMode = 'normal' | 'command' | 'search' | 'insert'

/** Normalised key press handed to tab handlers. */
export interface KeyInput {
  /** KeyboardEvent.key, e.g. 'j', 'Enter', 'ArrowDown', '+'. */
  key: string
  ctrl: boolean
  shift: boolean
  alt: boolean
  meta: boolean
  /** Numeric prefix typed before the key (vim count), default 1. */
  count: number
}

/** A tab's view plus optional local key handler. Return true when the key was handled. */
export interface TabModule {
  /** A page id (TabId) or a Settings section id. */
  id: string
  /** Short label for the header, e.g. 'FAV'. */
  label: string
  View: ComponentType
  onKey?: (k: KeyInput) => boolean
}

export type StatusLevel = 'info' | 'ok' | 'warn' | 'error'

export interface StatusMessage {
  text: string
  level: StatusLevel
  at: number
  /** Status line only: the phone toast skips it, because the screen already shows the same thing (a search count). */
  quiet?: boolean
}

// ---------- Log ----------

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'
export type LogSource = 'app' | 'api' | 'search' | 'audio' | 'viz' | 'covers' | 'map' | 'social' | 'data' | 'pwa'

export interface LogEntry {
  id: number
  at: number
  level: LogLevel
  source: LogSource
  text: string
  /** Optional duration in ms (network calls). */
  ms?: number
}

// ---------- Social ----------

/** The Account as the Listener sees it; also what the header badge shows. */
export interface AccountView {
  /** Nostr pubkey (hex) of the in-browser key; signs Presence and chat, and seeds the Persona. */
  pubkey: string
  /** Persona name: the nickname when set, else the generated name ('GlitchRonin'). The dim `#tag` is shown beside it. */
  label: string
  nick?: string
}

export type SocialConnState = 'off' | 'connecting' | 'online' | 'degraded' | 'error'

export interface SocialState {
  conn: SocialConnState
  /** Relays (or peers) currently connected / configured. */
  connected: number
  total: number
  error?: string
}

/** One Listener's Presence as seen by others. */
export interface ListenerPresence {
  /** Listener's shared country (ISO alpha-2), if they share it. */
  cc?: string
  pubkey: string
  label: string
  stationUuid: string
  stationName: string
  stationUrl: string
  /** Seconds since epoch when announced. */
  at: number
  expiresAt: number
}

export interface RoomMessage {
  /** Sender's shared country (ISO alpha-2), if shared. */
  cc?: string
  id: string
  stationUuid: string
  pubkey: string
  label: string
  text: string
  /** Seconds since epoch. */
  at: number
  /** Proof-of-work bits the event carried. */
  pow: number
  mine: boolean
  /** A line the app adds, not a message anyone sent: `join` is "→ Name joined" (they started playing this Station). */
  system?: 'join'
}
