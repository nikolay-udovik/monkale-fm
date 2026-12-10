import { beforeEach, describe, expect, it } from 'vitest'
import type { EqProfile } from '../core/types'
import { emptyState, migrate } from '../core/persist'
import { DEFAULT_EQ, eq, eqProfiles, favorites, history, status } from '../core/store'
import { buildEqProfilesFile } from '../audio/eqFile'
import { buildBackup, previewFromText } from './logic'
import { applyImport, previewImportFile } from './index'

const G = (...v: number[]) => [...v, ...Array(10 - v.length).fill(0)]
const P = (name: string, ...g: number[]): EqProfile => ({ name, preamp: 0, gains: G(...g) })
const file = (profiles: unknown[]) => JSON.stringify({ app: 'monkale-fm', kind: 'eq-profiles', v: 1, profiles })

beforeEach(() => {
  eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
  eqProfiles.value = []
  favorites.value = []
  history.value = []
})

describe('backup includes the EQ profiles', () => {
  it('buildBackup carries eqProfiles, and a preview of the JSON gives them back (round trip)', () => {
    const s = { ...emptyState(), eqProfiles: [P('Warm', 3), P('Bright', 0, 0, 0, 0, 0, 0, 2)] }
    const b = buildBackup(s, null, false, new Date('2026-01-02T03:04:05Z'))
    expect(b.eqProfiles).toEqual(s.eqProfiles)
    const p = previewFromText('b.json', JSON.stringify(b), [])
    expect(p.source).toBe('json')
    expect(p.eqProfiles).toEqual(s.eqProfiles)
    expect(p.eqMerge).toEqual({ added: 2, renamed: 0, duplicates: 0 })
  })

  it('an old backup without profiles imports as none', () => {
    const p = previewFromText('b.json', JSON.stringify({ app: 'monkale-fm', schema: 1, favorites: [] }), [])
    expect(p.eqProfiles).toEqual([])
  })

  it('merge adds the profiles, renaming on a name conflict as "name (2)"', () => {
    eqProfiles.value = [P('Warm', 1)]
    const s = { ...emptyState(), eqProfiles: [P('Warm', 5), P('Other', 2)] }
    const p = previewFromText('b.json', JSON.stringify(buildBackup(s, null, false)), [], eqProfiles.value)
    expect(p.eqMerge).toEqual({ added: 2, renamed: 1, duplicates: 0 })
    applyImport(p, 'merge')
    expect(eqProfiles.value.map((x) => x.name)).toEqual(['Warm', 'Warm (2)', 'Other'])
    expect(eqProfiles.value[0]!.gains[0]).toBe(1) // the existing one is untouched
    expect(eqProfiles.value[1]!.gains[0]).toBe(5)
    expect(status.value?.text).toContain('2 EQ profiles')
    expect(status.value?.text).toContain('1 renamed')
  })

  it('replace swaps the profiles for the backup\'s', () => {
    eqProfiles.value = [P('Old')]
    const s = { ...emptyState(), eqProfiles: [P('New', 4)] }
    const p = previewFromText('b.json', JSON.stringify(buildBackup(s, null, false)), [])
    applyImport(p, 'replace')
    expect(eqProfiles.value).toEqual([P('New', 4)])
  })

  it('the persisted state keeps the profiles through migrate (what an export-import cycle relies on)', () => {
    const s = { ...emptyState(), eqProfiles: [P('Warm', 3)] }
    expect(migrate(JSON.parse(JSON.stringify(s))).eqProfiles).toEqual(s.eqProfiles)
  })
})

describe('EQ profile file import', () => {
  it('is detected by kind, previewed as N EQ profiles and sanitized', () => {
    const text = file([{ name: 'A‮', preamp: 99, gains: G(50) }, { name: 'B', gains: G() }, { name: 'broken', gains: [1] }])
    const p = previewFromText('monkale-fm-eq-profiles.json', text, [])
    expect(p.source).toBe('eq')
    expect(p.eqProfiles).toEqual([{ name: 'A', preamp: 12, gains: G(12) }, P('B')])
    expect(p.eqProfiles).toHaveLength(2) // "2 EQ profiles"
    expect(p.favorites).toEqual([])
    expect(p.eqMerge).toEqual({ added: 2, renamed: 0, duplicates: 0 })
  })

  it('an exported file imports back (round trip)', () => {
    const list = [P('Warm', 3), P('Cold', -3)]
    const p = previewFromText('x.json', JSON.stringify(buildEqProfilesFile(list)), [])
    expect(p.eqProfiles).toEqual(list)
  })

  it('merge renames a taken name as "name (2)", skips an identical profile, and never touches Favorites', () => {
    eqProfiles.value = [P('Warm', 1), P('Same', 2)]
    const p = previewFromText('x.json', file([P('Warm', 9), P('Same', 2), P('Fresh')]), [], eqProfiles.value)
    expect(p.eqMerge).toEqual({ added: 2, renamed: 1, duplicates: 1 })
    applyImport(p, 'merge')
    expect(eqProfiles.value.map((x) => x.name)).toEqual(['Warm', 'Same', 'Warm (2)', 'Fresh'])
    expect(favorites.value).toEqual([])
    // importing the same file again adds nothing (the renamed copy counts as the same profile); and an EQ file only ever merges
    const again = previewFromText('x.json', file([P('Warm', 9), P('Same', 2), P('Fresh')]), [], eqProfiles.value)
    expect(again.eqMerge).toEqual({ added: 0, renamed: 0, duplicates: 3 })
    applyImport(again, 'replace')
    expect(eqProfiles.value.map((x) => x.name)).toEqual(['Warm', 'Same', 'Warm (2)', 'Fresh'])
  })

  it('the picker path (a File) works the same', async () => {
    eqProfiles.value = [P('Warm', 1)]
    const f = new File([file([P('Warm', 4)])], 'monkale-fm-eq-warm.json', { type: 'application/json' })
    const p = await previewImportFile(f)
    expect(p.source).toBe('eq')
    expect(p.eqMerge.renamed).toBe(1)
  })

  it('rejects a foreign app, a newer version, forbidden keys and a file with nothing valid', () => {
    expect(() => previewFromText('x.json', JSON.stringify({ app: 'other', kind: 'eq-profiles', v: 1, profiles: [P('a')] }), [])).toThrow(/other/)
    expect(() => previewFromText('x.json', JSON.stringify({ app: 'monkale-fm', kind: 'eq-profiles', v: 9, profiles: [P('a')] }), [])).toThrow(/version/)
    expect(() => previewFromText('x.json', file([{ name: 'a', gains: [1] }]), [])).toThrow(/no valid/)
    expect(() => previewFromText('x.json', '{"app":"monkale-fm","kind":"eq-profiles","v":1,"profiles":[],"__proto__":{"a":1}}', [])).toThrow()
  })
})
