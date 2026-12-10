import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migrate, emptyState, serializeState, snapshot, applyState, initPersistence, newerSchemaOf, NEWER_DATA_TEXT, SCHEMA, STATE_KEY } from './persist'
import { BUILD_COMMIT } from './build'
import { DEFAULT_THEME_ID } from '../themes'
import { backupSnoozedUntil, favorites, lastBackupAt, settings, status } from './store'

describe('migrate', () => {
  it('returns empty state for garbage', () => {
    expect(migrate(null)).toEqual(emptyState())
    expect(migrate('x')).toEqual(emptyState())
  })
  it('keeps valid favorites and fills defaults', () => {
    const s = migrate({ favorites: [{ station: { uuid: 'a', name: 'A', url: 'https://a', tags: [] }, addedAt: 1 }, { nope: 1 }] })
    expect(s.favorites).toHaveLength(1)
    expect(s.settings.theme).toBe(DEFAULT_THEME_ID)
    expect(s.eq.gains).toHaveLength(10)
  })
  it('rejects malformed eq gains', () => {
    expect(migrate({ eq: { gains: [1, 2] } }).eq.gains).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  })
  it('an import silently drops settings keys the app does not have', () => {
    const s = migrate(
      { settings: { theme: 'amber', ensLookups: false, roomFilter: 'ens-only', useModeratorList: false, bogus: 1, socialEnabled: true } },
      { imported: true },
    )
    expect(s.settings.theme).toBe('amber')
    expect(Object.keys(s.settings).sort()).toEqual(Object.keys(emptyState().settings).sort())
    expect(s.settings).not.toHaveProperty('ensLookups')
    expect(s.settings).not.toHaveProperty('bogus')
    expect(s.kept).toBeUndefined()
  })
  it('the Visualizer default is the panel (spec §29), and a stored choice always wins', () => {
    expect(emptyState().settings.vizMode).toBe('panel')
    expect(migrate({}).settings.vizMode).toBe('panel')
    expect(migrate({ settings: { theme: 'amber' } }).settings.vizMode).toBe('panel') // an older save with no mode
    expect(migrate({ settings: { vizMode: 'spectrum' } }).settings.vizMode).toBe('spectrum') // kept
    expect(migrate({ settings: { vizMode: 'goniometer' } }).settings.vizMode).toBe('goniometer')
    expect(migrate({ settings: { vizMode: 'panel' } }).settings.vizMode).toBe('panel')
  })
})

describe('downgrade guard: unknown fields survive a load and a save', () => {
  const stored = {
    schema: 1,
    favorites: [{ station: { uuid: 'a', name: 'A', url: 'https://a.example/s', tags: [] }, addedAt: 1 }],
    settings: { theme: 'amber', futureSetting: { deep: [1, 2] }, futureFlag: true },
    futureTop: { x: 1 },
    persona2: 'abc',
  }
  const roundTrip = (raw: unknown) => {
    applyState(migrate(JSON.parse(JSON.stringify(raw))))
    return JSON.parse(JSON.stringify(serializeState()))
  }
  it('keeps unknown top-level fields and unknown settings', () => {
    const out = roundTrip(stored)
    expect(out.futureTop).toEqual({ x: 1 })
    expect(out.persona2).toBe('abc')
    expect(out.settings.futureSetting).toEqual({ deep: [1, 2] })
    expect(out.settings.futureFlag).toBe(true)
    expect(out.settings.theme).toBe('amber')
    expect(out.favorites).toHaveLength(1)
  })
  it('known settings survive a patch without losing the unknown ones', () => {
    applyState(migrate(stored))
    settings.value = { ...settings.value, theme: 'nord' }
    const out = JSON.parse(JSON.stringify(serializeState()))
    expect(out.settings.theme).toBe('nord')
    expect(out.settings.futureFlag).toBe(true)
  })
  it('writes the app build and the schema', () => {
    const out = roundTrip(stored)
    expect(out.app).toBe(BUILD_COMMIT)
    expect(out.schema).toBe(SCHEMA)
    expect(out).not.toHaveProperty('kept')
  })
  it('known fields win over unknown ones of the same name, and a snapshot carries no `kept`', () => {
    applyState(migrate({ ...stored, kept: 'sneaky' }))
    expect(snapshot()).not.toHaveProperty('kept')
    expect(JSON.parse(JSON.stringify(serializeState())).kept).toBe('sneaky') // an unknown field called "kept" is just kept
  })
  it('never keeps a forbidden key', () => {
    const raw = JSON.parse('{"favorites":[],"__proto__":{"polluted":1},"evil":{"constructor":{"a":1}},"ok":1}')
    const out = roundTrip(raw)
    expect(out.ok).toBe(1)
    expect(out).not.toHaveProperty('evil')
    expect(Object.hasOwn(out, '__proto__')).toBe(false)
  })
  it('a newer schema loads what it understands and keeps the stored schema', () => {
    const newer = { ...stored, schema: 3, eq: { gains: 'new shape' } }
    expect(newerSchemaOf(newer)).toBe(3)
    expect(newerSchemaOf(stored)).toBe(0)
    expect(newerSchemaOf(null)).toBe(0)
    const s = migrate(newer)
    expect(s.favorites).toHaveLength(1)
    expect(s.eq.gains).toHaveLength(10) // the part it cannot read falls back, nothing throws
    const out = roundTrip(newer)
    expect(out.schema).toBe(3)
    expect(out.futureTop).toEqual({ x: 1 })
  })
  it('an import drops unknown fields and cannot set the backup timestamps', () => {
    const s = migrate({ ...stored, lastBackupAt: 5, backupSnoozedUntil: 9 }, { imported: true })
    expect(s.kept).toBeUndefined()
    expect(s.settings).not.toHaveProperty('futureFlag')
    expect(s.lastBackupAt).toBe(0)
    expect(s.backupSnoozedUntil).toBe(0)
    applyState(migrate(stored))
    applyState(s) // an import leaves what the stored copy kept alone
    expect(JSON.parse(JSON.stringify(serializeState())).futureTop).toEqual({ x: 1 })
  })
  it('the backup reminder fields persist and are clamped', () => {
    const s = migrate({ lastBackupAt: 123, backupSnoozedUntil: 'x' })
    expect(s.lastBackupAt).toBe(123)
    expect(s.backupSnoozedUntil).toBe(0)
    expect(emptyState().settings.backupReminder).toBe(true)
    expect(migrate({ settings: { backupReminder: false } }).settings.backupReminder).toBe(false)
  })
})

describe('initPersistence with data from a newer version', () => {
  beforeEach(() => {
    status.value = null
    localStorage.setItem(STATE_KEY, JSON.stringify({ schema: 7, favorites: [], future: 1 }))
  })
  afterEach(() => {
    localStorage.removeItem(STATE_KEY)
    status.value = null
    favorites.value = []
    lastBackupAt.value = 0
    backupSnoozedUntil.value = 0
  })
  it('says so once, in the status line', () => {
    initPersistence()
    expect(status.value?.text).toBe(NEWER_DATA_TEXT)
    expect(NEWER_DATA_TEXT).toBe('data from a newer version · kept as is')
    expect(status.value?.level).toBe('warn')
  })
})
