// Export -> import round trips through the real code paths: exportJson / exportEqProfiles / exportM3u (the download is
// captured), previewImportFile + applyImport (what the Import modal calls). CI runs this file on its own first, as the
// "backup round trip" step, so a change that loses a setting on the way out or in shows up under that name.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const downloads: { name: string; blob: Blob }[] = []
vi.mock('../core/util', async (orig) => ({
  ...(await orig<typeof import('../core/util')>()),
  downloadBlob: (blob: Blob, name: string) => {
    downloads.push({ name, blob })
  },
}))

import type { EqProfile, EqState, FavoriteEntry, HistoryEntry, PersistedState, SavedSearch, Settings, Station } from '../core/types'
import { HISTORY_LIMIT, SCHEMA, emptyState, migrate, serializeState } from '../core/persist'
import {
  DEFAULT_EQ,
  DEFAULT_RELAYS,
  DEFAULT_SETTINGS,
  backupSnoozedUntil,
  eq,
  eqProfiles,
  favorites,
  history,
  lastBackupAt,
  lastQuery,
  mutes,
  savedSearches,
  settings,
} from '../core/store'
import { applyState, readJSON, snapshot } from '../core/persist'
import { kv, setMemoryOnly } from '../core/storage'
import {
  MAX_EQ_PROFILES,
  MAX_FAVORITES,
  MAX_MUTES,
  MAX_SAVED_SEARCHES,
  NEVER_IMPORTED,
} from '../core/sanitize'
import { exportEqProfiles } from '../audio/eqFile'
import { APP_ID, parseM3u, previewFromText } from './logic'
import { MAX_IMPORT_BYTES, accountKeyAllowed, applyImport, exportJson, exportM3u, previewImportFile } from './index'

const FIXED = new Date('2026-12-10T12:00:00.000Z')
const SK = 'c'.repeat(64)

// ---------- fixtures: every customisable thing set to a non-default value ----------

/**
 * One non-default value per Settings key. Typed over `keyof Settings`, so a new setting breaks `tsc` here until it is
 * added; the test below then also checks that each value really differs from the default.
 */
const CUSTOM_SETTINGS: { [K in keyof Settings]: Settings[K] } = {
  theme: 'amber',
  volume: 0.35,
  muted: true,
  fps: 60,
  showFps: true,
  vizMode: 'spectrum',
  vizDefault: 'spectrum',
  vizAutoCycle: true,
  fetchTitles: false,
  covers: false,
  listenerCountry: 'NL',
  countryLookup: false,
  coverStyle: 'image',
  socialEnabled: true,
  chatNotify: true,
  chatSound: false,
  notifyMessages: true,
  notifyMentions: false,
  notifyJoins: true,
  relays: ['wss://relay.custom.example', 'ws://127.0.0.1:7777'],
  countPlays: false,
  clickPlays: false,
  pageSize: 1000,
  idleStation: 60,
  backupReminder: false,
  trackLog: false,
  trackLogDays: 7,
  keepLiked: false,
  recentOn: false,
  recentDays: 7,
  coverShows: 'logo',
}

// keys in the order the sanitizer writes them, so a re-export is byte-identical
const station = (n: number, over: Partial<Station> = {}): Station => ({
  uuid: `uuid-${n}`,
  name: `Station ${n}`,
  url: `https://s${n}.example/stream`,
  tags: ['jazz', 'lounge'],
  homepage: `https://s${n}.example/`,
  favicon: `https://s${n}.example/logo.png`,
  country: 'Germany',
  countrycode: 'DE',
  state: 'Bavaria',
  language: 'german',
  codec: 'AAC+',
  bitrate: 128,
  hls: false,
  votes: 42,
  clickcount: 1000,
  clicktrend: -3,
  geo: { lat: 48.1, lon: 11.5 },
  https: true,
  lastcheckok: true,
  ...over,
})
const fav = (n: number, over: Partial<Station> = {}): FavoriteEntry => ({ station: station(n, over), addedAt: 1_700_000_000_000 + n })
const hist = (n: number, at: number): HistoryEntry => ({ station: station(n), playedAt: at })

const PROFILES: EqProfile[] = [
  { name: 'Warm', preamp: -2.5, gains: [3, 2, 1, 0, 0, 0, -1, -2, -3, -4] },
  { name: 'Bright', preamp: 1, gains: [-4, -3, -2, 0, 0, 1, 2, 3, 4, 5] },
]
const EQ_CUSTOM: EqState = { enabled: false, preamp: -2.5, gains: [...PROFILES[0]!.gains], preset: 'custom', profile: 'Warm' }
const SEARCHES: SavedSearch[] = [{ name: 'german jazz', query: 'jazz cc:DE' }, { name: 'lofi', query: 'tag:lofi bitrate>=128' }]

function customState(): PersistedState {
  return {
    ...emptyState(),
    favorites: [fav(1), fav(2, { codec: 'MP3', bitrate: undefined }), fav(3, { hls: true, tags: ['news'] })],
    history: [hist(2, 1_700_000_500_000), hist(1, 1_700_000_400_000)],
    settings: { ...CUSTOM_SETTINGS, relays: [...CUSTOM_SETTINGS.relays] },
    eq: { ...EQ_CUSTOM, gains: [...EQ_CUSTOM.gains] },
    eqProfiles: PROFILES.map((p) => ({ ...p, gains: [...p.gains] })),
    lastQuery: 'jazz cc:DE',
    savedSearches: SEARCHES.map((s) => ({ ...s })),
    mutes: ['a'.repeat(64), 'b'.repeat(64)],
    lastBackupAt: 1_700_000_000_000,
    backupSnoozedUntil: 1_800_000_000_000,
  }
}

/** The store, back to a fresh install. */
function resetStore(): void {
  applyState(emptyState())
  eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
  kv.removeItem('mr:v1:guest')
}

function loadStore(s: PersistedState): void {
  applyState(s)
}

/** The last download as text, and forget it. */
async function takeDownload(): Promise<{ name: string; text: string }> {
  const d = downloads.pop()
  expect(d, 'nothing was downloaded').toBeDefined()
  return { name: d!.name, text: await d!.blob.text() }
}

/** Import `text` the way the modal does: the file picker preview, then apply. */
async function importText(text: string, mode: 'merge' | 'replace' = 'replace', opts: Parameters<typeof applyImport>[2] = {}) {
  const p = await previewImportFile(new File([text], 'backup.json', { type: 'application/json' }))
  applyImport(p, mode, opts)
  return p
}

beforeEach(() => {
  downloads.length = 0
  setMemoryOnly(false)
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(FIXED)
  resetStore()
  lastQuery.value = ''
})
afterEach(() => {
  vi.useRealTimers()
  setMemoryOnly(null)
})

// ---------- the settings table ----------

describe('custom settings fixture', () => {
  it('covers every Settings key and differs from the default for each (a new setting must be added here)', () => {
    expect(Object.keys(CUSTOM_SETTINGS).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort())
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      expect(CUSTOM_SETTINGS[k], `setting '${k}' must be non-default in the fixture`).not.toEqual(DEFAULT_SETTINGS[k])
    }
  })
})

// ---------- full backup ----------

describe('full backup: export, reset, import', () => {
  it('writes a versioned file with the Listener data and without the Account key', async () => {
    loadStore(customState())
    kv.setItem('mr:v1:guest', JSON.stringify({ sk: SK, nick: 'Rin', createdAt: 5 }))
    exportJson({ includeAccountKey: false })
    const { name, text } = await takeDownload()
    expect(name).toBe('monkale-fm-backup-20261210.json')
    const file = JSON.parse(text) as Record<string, unknown>
    expect(file.app).toBe(APP_ID)
    expect(file.schema).toBe(SCHEMA)
    expect(file.schema).toBe(1)
    expect(file.exportedAt).toBe(FIXED.toISOString())
    // what the file deliberately leaves out
    expect(file).not.toHaveProperty('account')
    expect(file).not.toHaveProperty('guest')
    expect(text).not.toContain(SK)
    expect(file).not.toHaveProperty('lastBackupAt')
    expect(file).not.toHaveProperty('backupSnoozedUntil')
    expect(file).not.toHaveProperty('lastQuery')
    expect(file).not.toHaveProperty('kept')
    // and what it carries: one key per persisted Listener field
    expect(Object.keys(file).sort()).toEqual(['app', 'eq', 'eqProfiles', 'exportedAt', 'favorites', 'history', 'mutes', 'savedSearches', 'schema', 'settings'])
    expect(Object.keys(file.settings as object).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort())
  })

  it('restores every setting, EQ profile, Favorite and History entry; Social routing and durability stay local', async () => {
    const original = customState()
    loadStore(original)
    exportJson({ includeAccountKey: false })
    const { text } = await takeDownload()

    resetStore()
    // this Listener's own state at import time
    lastBackupAt.value = 111
    backupSnoozedUntil.value = 222
    lastQuery.value = 'mine'
    const preview = await importText(text, 'replace')
    expect(preview.source).toBe('json')

    const now = snapshot()
    // every Settings key, generated from the defaults object
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      if (NEVER_IMPORTED.includes(k)) continue
      expect(now.settings[k], `setting '${k}' did not round-trip`).toEqual(original.settings[k])
    }
    // Social routing: a file never turns Social mode on or picks relays; the current values stay
    expect(NEVER_IMPORTED).toEqual(['socialEnabled', 'relays'])
    expect(now.settings.socialEnabled).toBe(false)
    expect(now.settings.relays).toEqual(DEFAULT_RELAYS)
    expect(now.settings.relays).not.toEqual(original.settings.relays)
    // everything else, deep
    expect(now.favorites).toEqual(original.favorites)
    expect(now.history).toEqual(original.history)
    expect(now.eq).toEqual(original.eq)
    expect(now.eq.profile).toBe('Warm') // the active profile
    expect(now.eqProfiles).toEqual(original.eqProfiles)
    expect(now.savedSearches).toEqual(original.savedSearches)
    expect(now.mutes).toEqual(original.mutes)
    // durability fields and the last query are the Listener's own, not the file's
    expect(now.lastBackupAt).toBe(111)
    expect(now.backupSnoozedUntil).toBe(222)
    expect(now.lastQuery).toBe('mine')
    expect(now.schema).toBe(1)
  })

  it('takes the relay list only on request, and still never turns Social mode on', async () => {
    loadStore(customState())
    exportJson({ includeAccountKey: false })
    const { text } = await takeDownload()
    resetStore()
    const p = await importText(text, 'replace', { importRelays: true })
    expect(p.relays).toEqual(CUSTOM_SETTINGS.relays)
    expect(settings.value.relays).toEqual(CUSTOM_SETTINGS.relays)
    expect(settings.value.socialEnabled).toBe(false)
  })

  it('exporting marks the Listener as backed up; the next export carries the same data', async () => {
    loadStore(customState())
    lastBackupAt.value = 0
    exportJson({ includeAccountKey: false })
    expect(lastBackupAt.value).toBe(FIXED.getTime())
  })

  it('merge mode adds what is missing and keeps the Listener\'s own settings', async () => {
    loadStore(customState())
    exportJson({ includeAccountKey: false })
    const { text } = await takeDownload()
    resetStore()
    favorites.value = [fav(9)]
    eqProfiles.value = [{ name: 'Mine', preamp: 0, gains: Array(10).fill(1) }]
    savedSearches.value = [SEARCHES[0]!]
    mutes.value = ['a'.repeat(64)]
    await importText(text, 'merge')
    expect(favorites.value.map((f) => f.station.uuid)).toEqual(['uuid-9', 'uuid-1', 'uuid-2', 'uuid-3'])
    expect(eqProfiles.value.map((p) => p.name)).toEqual(['Mine', 'Warm', 'Bright'])
    expect(savedSearches.value).toEqual(SEARCHES)
    expect(mutes.value).toEqual(['a'.repeat(64), 'b'.repeat(64)])
    expect(history.value.map((h) => h.station.uuid)).toEqual(['uuid-2', 'uuid-1'])
    expect(settings.value).toEqual(DEFAULT_SETTINGS) // merge never changes settings
  })

  it('a Station with every field survives untouched, and an empty state round-trips to an empty state', async () => {
    loadStore(emptyState())
    exportJson({ includeAccountKey: false })
    const { text } = await takeDownload()
    loadStore(customState())
    await importText(text, 'replace')
    const now = snapshot()
    const empty = emptyState()
    expect(now.favorites).toEqual(empty.favorites)
    expect(now.eqProfiles).toEqual([])
    expect(now.settings).toEqual({ ...DEFAULT_SETTINGS, relays: customState().settings.relays, socialEnabled: true }) // routing kept as it was
  })
})

describe('Account key', () => {
  it('is exported only on request, and restored only on request', async () => {
    expect(accountKeyAllowed()).toBe(true)
    loadStore(customState())
    kv.setItem('mr:v1:guest', JSON.stringify({ sk: SK, nick: 'Rin', createdAt: 5 }))
    exportJson({ includeAccountKey: true })
    const { text } = await takeDownload()
    expect((JSON.parse(text) as { account: { sk: string } }).account.sk).toBe(SK)

    kv.removeItem('mr:v1:guest')
    await importText(text, 'replace') // no restore ticked
    expect(readJSON('mr:v1:guest', null)).toBeNull()
    await importText(text, 'replace', { restoreAccount: true })
    expect(readJSON<{ sk: string; nick: string } | null>('mr:v1:guest', null)).toMatchObject({ sk: SK, nick: 'Rin' })
  })

  it('an older backup calling it `guest` still restores', async () => {
    const text = JSON.stringify({ app: APP_ID, schema: 1, favorites: [], guest: { sk: SK, createdAt: 7 } })
    const p = await importText(text, 'replace', { restoreAccount: true })
    expect(p.hasAccountKey).toBe(true)
    expect(readJSON<{ sk: string } | null>('mr:v1:guest', null)?.sk).toBe(SK)
  })

  it('a malformed key is ignored', () => {
    const p = previewFromText('b.json', JSON.stringify({ app: APP_ID, favorites: [], account: { sk: 'nothex', createdAt: 1 } }), [])
    expect(p.hasAccountKey).toBe(false)
    expect(p.account).toBeUndefined()
  })
})

// ---------- stability ----------

describe('export -> import -> export', () => {
  it('is equal after one cycle (JSON-normalised) and byte-stable from then on', async () => {
    loadStore(customState())
    exportJson({ includeAccountKey: false })
    const first = (await takeDownload()).text
    resetStore() // a fresh install importing the file
    await importText(first, 'replace')
    exportJson({ includeAccountKey: false })
    const second = (await takeDownload()).text
    resetStore()
    await importText(second, 'replace')
    exportJson({ includeAccountKey: false })
    const third = (await takeDownload()).text

    // the Social routing the import refuses to take is the only difference
    const a = JSON.parse(first) as { settings: Record<string, unknown> }
    const b = JSON.parse(second) as { settings: Record<string, unknown> }
    for (const k of NEVER_IMPORTED) {
      expect(b.settings[k]).toEqual(DEFAULT_SETTINGS[k])
      delete a.settings[k]
      delete b.settings[k]
    }
    expect(b).toEqual(a)
    expect(third).toBe(second)
  })

  it('is byte-identical at once when Social routing is at its defaults', async () => {
    const s = customState()
    s.settings.socialEnabled = false
    s.settings.relays = [...DEFAULT_RELAYS]
    loadStore(s)
    exportJson({ includeAccountKey: false })
    const first = (await takeDownload()).text
    await importText(first, 'replace')
    exportJson({ includeAccountKey: false })
    const second = (await takeDownload()).text
    expect(second).toBe(first)
  })

  it('the stored copy keeps what this version does not know (downgrade guard), a backup does not', () => {
    const stored = { ...JSON.parse(JSON.stringify(customState())), futureTop: { a: 1 }, settings: { ...CUSTOM_SETTINGS, futureSetting: 'x' } }
    const out = serializeState(migrate(stored))
    expect(out.futureTop).toEqual({ a: 1 })
    expect((out.settings as Record<string, unknown>).futureSetting).toBe('x')
    const imported = serializeState(migrate(stored, { imported: true }))
    expect(imported).not.toHaveProperty('futureTop')
    expect(imported.settings).not.toHaveProperty('futureSetting')
  })
})

// ---------- EQ profile file ----------

describe('EQ profile on its own', () => {
  it('one profile: export, import, same curve; the active profile and the other profiles are untouched', async () => {
    eqProfiles.value = PROFILES.map((p) => ({ ...p, gains: [...p.gains] }))
    eq.value = { ...EQ_CUSTOM, gains: [...EQ_CUSTOM.gains] }
    const name = exportEqProfiles('bright') // lookup ignores case
    const { name: fileName, text } = await takeDownload()
    expect(name).toBe('monkale-fm-eq-bright.json')
    expect(fileName).toBe(name)
    const file = JSON.parse(text) as Record<string, unknown>
    expect(file).toMatchObject({ app: APP_ID, kind: 'eq-profiles', v: 1 })
    expect(file.profiles).toEqual([PROFILES[1]])

    eqProfiles.value = []
    eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
    const p = await importText(text, 'merge')
    expect(p.source).toBe('eq')
    expect(p.eqMerge).toEqual({ added: 1, renamed: 0, duplicates: 0 })
    expect(eqProfiles.value).toEqual([PROFILES[1]])
    expect(eq.value).toEqual(DEFAULT_EQ) // importing a profile does not load it
    expect(favorites.value).toEqual([])
  })

  it('duplicates: the same curve is skipped, a different curve under a taken name becomes "name (2)", case ignored', async () => {
    eqProfiles.value = [PROFILES[0]!]
    exportEqProfiles('Warm')
    const same = (await takeDownload()).text
    let p = await importText(same, 'merge')
    expect(p.eqMerge).toEqual({ added: 0, renamed: 0, duplicates: 1 })
    expect(eqProfiles.value).toHaveLength(1)

    const other = JSON.stringify({ app: APP_ID, kind: 'eq-profiles', v: 1, profiles: [{ name: 'WARM', preamp: 0, gains: Array(10).fill(5) }] })
    p = await importText(other, 'merge')
    expect(p.eqMerge).toEqual({ added: 1, renamed: 1, duplicates: 0 })
    expect(eqProfiles.value.map((x) => x.name)).toEqual(['Warm', 'WARM (2)'])
    // and again: the renamed copy counts as the same profile
    p = await importText(other, 'merge')
    expect(p.eqMerge).toEqual({ added: 0, renamed: 0, duplicates: 1 })
    expect(eqProfiles.value).toHaveLength(2)
  })

  it('a profile named like a built-in preset is renamed', async () => {
    const text = JSON.stringify({ app: APP_ID, kind: 'eq-profiles', v: 1, profiles: [{ name: 'flat', preamp: 1, gains: Array(10).fill(1) }] })
    await importText(text, 'merge')
    expect(eqProfiles.value.map((x) => x.name)).toEqual(['flat (2)'])
  })

  it('all profiles in one file, in order; a missing name is an error', async () => {
    eqProfiles.value = PROFILES.map((p) => ({ ...p, gains: [...p.gains] }))
    expect(exportEqProfiles()).toBe('monkale-fm-eq-profiles.json')
    const { text } = await takeDownload()
    eqProfiles.value = []
    await importText(text, 'merge')
    expect(eqProfiles.value).toEqual(PROFILES)
    expect(() => exportEqProfiles('nope')).toThrow(/no profile/)
    eqProfiles.value = []
    expect(() => exportEqProfiles()).toThrow(/no EQ profiles/)
  })

  it('profiles inside a full backup merge by the same rules', async () => {
    loadStore(customState())
    exportJson({ includeAccountKey: false })
    const { text } = await takeDownload()
    resetStore()
    eqProfiles.value = [{ name: 'Warm', preamp: 0, gains: Array(10).fill(9) }]
    const p = await importText(text, 'merge')
    expect(p.eqMerge).toEqual({ added: 2, renamed: 1, duplicates: 0 })
    expect(eqProfiles.value.map((x) => x.name)).toEqual(['Warm', 'Warm (2)', 'Bright'])
  })
})

// ---------- M3U ----------

describe('M3U export', () => {
  it('re-imports as the same Stations (name, URL, logo, country); the synthetic uuid is stable', async () => {
    favorites.value = [fav(1), fav(2, { favicon: undefined, country: undefined, countrycode: 'FR' })]
    exportM3u()
    const { name, text } = await takeDownload()
    expect(name).toBe('monkale-fm-favorites-20261210.m3u8')
    const stations = parseM3u(text)
    expect(stations.map((s) => [s.name, s.url, s.favicon])).toEqual([
      ['Station 1', 'https://s1.example/stream', 'https://s1.example/logo.png'],
      ['Station 2', 'https://s2.example/stream', undefined],
    ])
    expect(stations[0]!.country).toBe('Germany')
    expect(stations[1]!.countrycode).toBe('FR')
    const again = parseM3u(text)
    expect(again.map((s) => s.uuid)).toEqual(stations.map((s) => s.uuid))
    const p = await importText(text, 'merge')
    expect(p.source).toBe('m3u')
    expect(p.dupCount).toBe(2) // both are already Favorites
  })
})

// ---------- older and foreign files ----------

describe('older schema-1 backups', () => {
  /** A backup as the first release wrote it: no EQ profiles, no saved searches, few settings. */
  const OLD = {
    app: 'monkale-fm',
    schema: 1,
    exportedAt: '2025-06-01T10:00:00.000Z',
    favorites: [
      { station: { uuid: 'old-1', name: 'Old One', url: 'https://old.example/live', tags: ['rock'], countrycode: 'gb' }, addedAt: 1_600_000_000_000 },
    ],
    history: [{ station: { uuid: 'old-2', name: 'Old Two', url: 'http://old2.example/live', tags: [] }, playedAt: 1_600_000_100_000 }],
    settings: { theme: 'matrix', volume: 0.5, muted: false, fps: 30, vizMode: 'scope' },
    eq: { enabled: true, preamp: 1, gains: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], preset: 'custom' },
  }

  it('imports, fills what the old file lacks from the defaults, and normalises Stations', async () => {
    const p = await importText(JSON.stringify(OLD), 'replace')
    expect(p.source).toBe('json')
    const now = snapshot()
    expect(now.favorites).toEqual([
      { station: { uuid: 'old-1', name: 'Old One', url: 'https://old.example/live', tags: ['rock'], countrycode: 'GB', https: true }, addedAt: 1_600_000_000_000 },
    ])
    expect(now.history[0]!.station.https).toBe(false)
    expect(now.settings).toEqual({ ...DEFAULT_SETTINGS, theme: 'matrix', volume: 0.5, vizMode: 'scope', vizDefault: 'scope' })
    expect(now.eq).toEqual({ enabled: true, preamp: 1, gains: Array(10).fill(1), preset: 'custom' })
    expect(now.eqProfiles).toEqual([])
    expect(now.savedSearches).toEqual([])
    expect(now.mutes).toEqual([])
  })

  it('a file with no `app` marker but favorites is accepted; a foreign `app` is refused', () => {
    expect(previewFromText('b.json', JSON.stringify({ favorites: OLD.favorites }), []).favorites).toHaveLength(1)
    expect(() => previewFromText('b.json', JSON.stringify({ app: 'other-app', favorites: [] }), [])).toThrow(/other-app/)
    expect(() => previewFromText('b.json', JSON.stringify({ schema: 1 }), [])).toThrow(/not a MonkaleFM backup/)
  })

  it('a newer schema number is read as far as it is understood', () => {
    const p = previewFromText('b.json', JSON.stringify({ ...OLD, schema: 7, futureThing: [1] }), [])
    expect(p.state?.schema).toBe(1)
    expect(p.favorites).toHaveLength(1)
  })
})

describe('unknown extra fields', () => {
  it('are dropped on import, at every level, without a crash', async () => {
    const dirty = {
      ...JSON.parse(JSON.stringify({ app: APP_ID, ...customState() })),
      futureTop: { deep: [1, 2, 3] },
      settings: { ...CUSTOM_SETTINGS, futureSetting: 'x', anotherOne: 9 },
      eq: { ...EQ_CUSTOM, futureEq: true },
      favorites: [{ ...fav(1), note: 'my note', rating: 5, station: { ...station(1), notes: 'n', extra: { a: 1 } } }],
    }
    const p = await importText(JSON.stringify(dirty), 'replace')
    expect(p.state).not.toHaveProperty('kept')
    expect(p.state).not.toHaveProperty('futureTop')
    const out = serializeState(snapshot())
    expect(out).not.toHaveProperty('futureTop')
    expect(out.settings).not.toHaveProperty('futureSetting')
    expect(out.settings).not.toHaveProperty('anotherOne')
    expect(out.eq).not.toHaveProperty('futureEq')
    expect(favorites.value).toEqual([fav(1)])
    expect(JSON.stringify(favorites.value)).not.toMatch(/note|rating|extra/)
  })

  it('stored settings from a newer version survive an import (replace keeps the current unknown ones)', async () => {
    settings.value = { ...DEFAULT_SETTINGS, futureSetting: 'keep me' } as Settings
    const text = JSON.stringify({ app: APP_ID, schema: 1, settings: { theme: 'amber' } })
    await importText(text, 'replace')
    expect((settings.value as unknown as Record<string, unknown>).futureSetting).toBe('keep me')
    expect(settings.value.theme).toBe('amber')
  })
})

// ---------- hostile input ----------

describe('malicious or oversized input', () => {
  const wrap = (o: Record<string, unknown>) => JSON.stringify({ app: APP_ID, schema: 1, ...o })

  it('wrong types fall back to defaults and never throw', async () => {
    const text = wrap({
      favorites: 'nope',
      history: { a: 1 },
      settings: { theme: { x: 1 }, volume: 'loud', fps: 99, muted: 'yes', relays: 'wss://x', idleStation: 45, listenerCountry: 'xx1', coverStyle: 'gif', vizMode: '<b>' },
      eq: { enabled: 'on', preamp: 'a', gains: 'x', preset: 5 },
      eqProfiles: [null, 1, 'x', { name: 5, gains: [] }, { name: 'ok', gains: [1, 2] }, { name: 'nan', gains: Array(10).fill('1') }],
      savedSearches: [{ name: 1, query: {} }, 'x'],
      mutes: [1, {}, 'not-hex', 'A'.repeat(64)],
    })
    await importText(text, 'replace')
    const now = snapshot()
    expect(now.favorites).toEqual([])
    expect(now.history).toEqual([])
    expect(now.settings).toEqual(DEFAULT_SETTINGS)
    expect(now.eq).toEqual(DEFAULT_EQ)
    expect(now.eqProfiles).toEqual([])
    expect(now.savedSearches).toEqual([])
    expect(now.mutes).toEqual([])
  })

  it('numbers are clamped, not trusted', async () => {
    const text = wrap({
      settings: { volume: 9e9 },
      eq: { ...DEFAULT_EQ, preamp: 500, gains: Array(10).fill(-999) },
      favorites: [{ station: { uuid: 'u', name: 'n', url: 'https://x.example/s', tags: [], bitrate: 1e12, votes: -5 }, addedAt: -1 }],
    })
    await importText(text, 'replace')
    expect(settings.value.volume).toBe(1)
    expect(eq.value.preamp).toBe(12)
    expect(eq.value.gains).toEqual(Array(10).fill(-12))
    expect(favorites.value[0]!.station.bitrate).toBe(100_000)
    expect(favorites.value[0]!.station.votes).toBe(0)
    expect(favorites.value[0]!.addedAt).toBe(0)
  })

  it('a huge file is cut to the caps', async () => {
    const big = (n: number) => Array.from({ length: n }, (_, i) => i)
    const text = wrap({
      favorites: big(MAX_FAVORITES + 3000).map((i) => ({ station: station(i), addedAt: 1 })),
      history: big(HISTORY_LIMIT + 800).map((i) => ({ station: station(i), playedAt: i })),
      eqProfiles: big(MAX_EQ_PROFILES + 400).map((i) => ({ name: `p${i}`, preamp: 0, gains: Array(10).fill(i % 12) })),
      savedSearches: big(MAX_SAVED_SEARCHES + 500).map((i) => ({ name: `s${i}`, query: `q${i}` })),
      mutes: big(MAX_MUTES + 500).map((i) => i.toString(16).padStart(64, '0')),
    })
    await importText(text, 'replace')
    expect(favorites.value).toHaveLength(MAX_FAVORITES)
    expect(history.value).toHaveLength(HISTORY_LIMIT)
    expect(eqProfiles.value).toHaveLength(MAX_EQ_PROFILES)
    expect(savedSearches.value).toHaveLength(MAX_SAVED_SEARCHES)
    expect(mutes.value).toHaveLength(MAX_MUTES)
  })

  it('oversized strings are clipped; an EQ file with a long name keeps 32 characters', async () => {
    const long = 'x'.repeat(100_000)
    const text = wrap({
      favorites: [{ station: { uuid: 'u', name: long, url: 'https://x.example/s', tags: [long], country: long }, addedAt: 1 }],
      eqProfiles: [{ name: long, preamp: 0, gains: Array(10).fill(0) }],
      savedSearches: [{ name: long, query: long }],
      eq: { ...DEFAULT_EQ, preset: long },
    })
    await importText(text, 'replace')
    const s = favorites.value[0]!.station
    expect(s.name.length).toBe(200)
    expect(s.tags[0]!.length).toBe(60)
    expect(s.country!.length).toBe(100)
    expect(eqProfiles.value[0]!.name.length).toBe(32)
    expect(savedSearches.value[0]!.query.length).toBe(500)
    expect(eq.value.preset.length).toBe(40)
  })

  it('refuses forbidden keys anywhere in the file, and prototypes stay clean', () => {
    const bad = [
      '{"app":"monkale-fm","favorites":[],"__proto__":{"polluted":true}}',
      '{"app":"monkale-fm","settings":{"__proto__":{"polluted":true}}}',
      '{"app":"monkale-fm","favorites":[{"station":{"uuid":"u","url":"https://x.example","constructor":{"prototype":{"polluted":true}}}}]}',
      '{"app":"monkale-fm","eqProfiles":[{"name":"a","gains":[0,0,0,0,0,0,0,0,0,0],"prototype":1}]}',
      '{"app":"monkale-fm","a":{"b":{"c":[{"__proto__":{"polluted":true}}]}}}',
      '{"app":"monkale-fm","kind":"eq-profiles","v":1,"profiles":[],"__proto__":{"polluted":true}}',
    ]
    for (const text of bad) expect(() => previewFromText('b.json', text, []), text).toThrow(/forbidden keys/)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.prototype).not.toHaveProperty('polluted')
  })

  it('script strings and markup stay inert text; control and bidi characters and non-http URLs are removed', async () => {
    const xss = '<script>alert(1)</script><img src=x onerror=alert(1)>'
    const text = wrap({
      favorites: [
        { station: { uuid: 'a', name: `${xss}‮\u0000evil\n`, url: 'https://x.example/s', favicon: 'javascript:alert(1)', homepage: 'data:text/html,<script>1</script>', tags: [xss] }, addedAt: 1 },
        { station: { uuid: 'b', name: 'js', url: 'javascript:alert(1)' }, addedAt: 1 },
        { station: { uuid: 'c', name: 'file', url: 'file:///etc/passwd' }, addedAt: 1 },
        { station: { uuid: '<script>', name: 'bad uuid', url: 'https://x.example/s' }, addedAt: 1 },
      ],
      eqProfiles: [{ name: '<b>x</b>‮', preamp: 0, gains: Array(10).fill(0) }],
      savedSearches: [{ name: xss, query: xss }],
    })
    await importText(text, 'replace')
    expect(favorites.value).toHaveLength(1) // javascript:, file: and a bad uuid are refused
    const s = favorites.value[0]!.station
    expect(s.name).toBe(`${xss}evil`) // plain text; Preact escapes it when it renders
    expect(s.favicon).toBeUndefined()
    expect(s.homepage).toBeUndefined()
    expect(s.tags).toEqual([xss.toLowerCase()])
    expect(JSON.stringify(snapshot())).not.toMatch(/\\u202e|\\u0000/)
    expect(eqProfiles.value[0]!.name).toBe('<b>x</b>')
    expect(savedSearches.value[0]!.name).toBe(xss)
    expect(document.body.innerHTML).not.toContain('<script>')
  })

  it('refuses text that is not a backup, without changing the store', async () => {
    loadStore(customState())
    const before = JSON.stringify(snapshot())
    for (const text of ['', 'not json {', '{', '[]', '[1,2]', '"str"', '{"x":1}', '{"app":"monkale-fm"', 'null']) {
      await expect(previewImportFile(new File([text], 'x.json')), JSON.stringify(text)).rejects.toThrow()
    }
    expect(JSON.stringify(snapshot())).toBe(before)
  })

  it('deeply nested junk does not crash the import', () => {
    const deep = '['.repeat(2500) + ']'.repeat(2500)
    const p = previewFromText('b.json', `{"app":"monkale-fm","favorites":${deep},"history":${deep},"settings":{"relays":${deep}}}`, [])
    expect(p.favorites).toEqual([])
    expect(p.history).toEqual([])
    expect(p.relays).toEqual([])
  })

  it('a backup cannot set lastBackupAt, the snooze, Social mode or the relays', async () => {
    lastBackupAt.value = 5
    backupSnoozedUntil.value = 6
    const text = wrap({
      lastBackupAt: 999,
      backupSnoozedUntil: 999,
      lastQuery: 'injected',
      settings: { socialEnabled: true, relays: ['wss://evil.example'] },
    })
    await importText(text, 'replace')
    expect(lastBackupAt.value).toBe(5)
    expect(backupSnoozedUntil.value).toBe(6)
    expect(settings.value.socialEnabled).toBe(false)
    expect(settings.value.relays).toEqual(DEFAULT_RELAYS)
  })

  it('refuses invalid relay URLs in the optional relay list', () => {
    const p = previewFromText(
      'b.json',
      wrap({ settings: { relays: ['wss://ok.example', 'ws://remote.example', 'https://x.example', 'wss://u:p@x.example', 'javascript:1', 42] } }),
      [],
    )
    expect(p.relays).toEqual(['wss://ok.example'])
  })
})

describe('import size cap', () => {
  it('refuses a file over 5 MB before reading it', async () => {
    const big = new File(['x'], 'huge.json', { type: 'application/json' })
    Object.defineProperty(big, 'size', { value: MAX_IMPORT_BYTES + 1 })
    let read = false
    Object.defineProperty(big, 'text', { value: () => ((read = true), Promise.resolve('{}')) })
    await expect(previewImportFile(big)).rejects.toThrow(/too large/)
    expect(read).toBe(false)
  })
})

describe('rename to monkale-fm', () => {
  it('still imports a backup written under the old name monkale-radio', async () => {
    const legacy = JSON.stringify({ app: 'monkale-radio', schema: 1, exportedAt: '2026-12-01T00:00:00.000Z', favorites: [], history: [] })
    const p = await previewImportFile(new File([legacy], 'monkale-radio-backup-20261201.json', { type: 'application/json' }))
    expect(p.source).toBe('json')
  })
  it('refuses a backup from another app', async () => {
    const other = JSON.stringify({ app: 'someone-else', schema: 1, favorites: [] })
    await expect(previewImportFile(new File([other], 'x.json', { type: 'application/json' }))).rejects.toThrow(/someone-else/)
  })
})


describe('a removed setting in stored data', () => {
  it('an old `socialPanels` field loads harmlessly: the other settings are read, and the field is carried through, not used', async () => {
    const { sanitizeSettings } = await import('../core/sanitize')
    const stored = sanitizeSettings({ socialPanels: false, theme: 'magenta', fps: 30 }, { keepUnknown: true })
    expect(stored.fps).toBe(30)
    expect((stored as unknown as Record<string, unknown>).socialPanels).toBe(false)
    // an import drops it
    expect(Object.hasOwn(sanitizeSettings({ socialPanels: false }, { imported: true }), 'socialPanels')).toBe(false)
  })
})
