import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_EQ, eq, eqProfiles } from '../core/store'
import { MAX_EQ_PROFILES, sanitizeEq, sanitizeEqProfile, sanitizeEqProfiles } from '../core/sanitize'
import { emptyState, migrate, snapshot, applyState } from '../core/persist'
import {
  EQ_PRESETS,
  activeProfile,
  applyPreset,
  cyclePreset,
  deleteProfile,
  findProfile,
  isReservedName,
  loadProfile,
  mergeProfiles,
  profileModified,
  renameProfile,
  saveProfile,
  setBandGain,
  setPreamp,
} from './eq'
import { EQ_FILE_KIND, buildEqProfilesFile, eqProfilesFilename, isEqProfilesFile, parseEqProfilesFile } from './eqFile'

const G = (...v: number[]) => [...v, ...Array(10 - v.length).fill(0)]

beforeEach(() => {
  eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
  eqProfiles.value = []
})

describe('EQ profiles: CRUD', () => {
  it('saves the current curve and preamp under a name and remembers it as the active profile', () => {
    setBandGain(0, 5)
    setBandGain(9, -3)
    setPreamp(-2)
    expect(saveProfile('Warm')).toEqual({ name: 'Warm', replaced: false })
    expect(eqProfiles.value).toEqual([{ name: 'Warm', preamp: -2, gains: G(5, 0, 0, 0, 0, 0, 0, 0, 0, -3) }])
    expect(eq.value.profile).toBe('Warm')
    expect(activeProfile()?.name).toBe('Warm')
    expect(profileModified()).toBe(false)
  })

  it('the stored profile is a copy: later edits do not change it', () => {
    saveProfile('A')
    setBandGain(3, 7)
    expect(eqProfiles.value[0]!.gains[3]).toBe(0)
    expect(profileModified()).toBe(true)
    setBandGain(3, 0)
    expect(profileModified()).toBe(false)
  })

  it('saving under an existing name (any case) replaces that profile in place', () => {
    saveProfile('A')
    saveProfile('B')
    setBandGain(1, 4)
    expect(saveProfile('a')).toEqual({ name: 'a', replaced: true })
    expect(eqProfiles.value.map((p) => p.name)).toEqual(['a', 'B'])
    expect(eqProfiles.value[0]!.gains[1]).toBe(4)
  })

  it('cleans the name and rejects an empty one', () => {
    expect(saveProfile('  My ‮eq\u0000  ').name).toBe('My eq')
    expect(() => saveProfile('   ')).toThrow(/name/)
    expect(() => saveProfile('\u0007')).toThrow(/name/)
    expect(saveProfile('x'.repeat(50)).name).toHaveLength(32)
  })

  it('loads a profile: curve, preamp, remembered name; the on/off switch stays', () => {
    eqProfiles.value = [{ name: 'Warm', preamp: 3, gains: G(4, 3, 2) }]
    eq.value = { ...eq.value, enabled: false }
    expect(loadProfile('warm')).toBe(true)
    expect(eq.value).toMatchObject({ enabled: false, preamp: 3, gains: G(4, 3, 2), preset: 'custom', profile: 'Warm' })
    expect(loadProfile('nope')).toBe(false)
  })

  it('loading a profile that equals a built-in curve still names the profile', () => {
    eqProfiles.value = [{ name: 'Mine', preamp: 0, gains: [...EQ_PRESETS.rock!] }]
    loadProfile('Mine')
    expect(eq.value.preset).toBe('rock')
    expect(eq.value.profile).toBe('Mine')
  })

  it('renames, keeps the active name in step, and refuses a taken or reserved name', () => {
    saveProfile('A')
    saveProfile('B')
    expect(renameProfile('A', 'C')).toBe('C')
    expect(eqProfiles.value.map((p) => p.name)).toEqual(['C', 'B'])
    loadProfile('C')
    renameProfile('C', 'D')
    expect(eq.value.profile).toBe('D')
    expect(() => renameProfile('D', 'b')).toThrow(/already exists/)
    expect(() => renameProfile('D', 'rock')).toThrow(/built-in/)
    expect(() => renameProfile('zzz', 'q')).toThrow(/no profile/)
    expect(renameProfile('D', 'd')).toBe('d') // only the case changes
  })

  it('deletes, and forgets the active profile when it was the one deleted', () => {
    saveProfile('A')
    saveProfile('B')
    expect(deleteProfile('B')).toBe(true)
    expect(eqProfiles.value.map((p) => p.name)).toEqual(['A'])
    expect(eq.value.profile).toBeUndefined() // B was the one in use
    loadProfile('A')
    expect(deleteProfile('zzz')).toBe(false)
    deleteProfile('A')
    expect(eqProfiles.value).toEqual([])
    expect(eq.value).not.toHaveProperty('profile')
  })

  it('stops at the profile limit', () => {
    eqProfiles.value = Array.from({ length: MAX_EQ_PROFILES }, (_, i) => ({ name: `p${i}`, preamp: 0, gains: G() }))
    expect(() => saveProfile('one more')).toThrow(/at most/)
    expect(saveProfile('p3').replaced).toBe(true) // replacing is fine
  })
})

describe('EQ built-in presets are immutable', () => {
  it('a profile cannot take a built-in name, and applying then editing never touches the preset table', () => {
    const before = JSON.stringify(EQ_PRESETS)
    for (const n of ['flat', 'Rock', 'custom']) {
      expect(isReservedName(n)).toBe(true)
      expect(() => saveProfile(n)).toThrow(/built-in/)
    }
    applyPreset('bass')
    setBandGain(0, -12)
    setBandGain(5, 9)
    saveProfile('Mine')
    deleteProfile('bass')
    expect(JSON.stringify(EQ_PRESETS)).toBe(before)
    expect(findProfile('bass')).toBeUndefined()
    expect(eqProfiles.value.map((p) => p.name)).toEqual(['Mine'])
  })

  it('applying a built-in preset leaves the active profile', () => {
    saveProfile('Mine')
    applyPreset('jazz')
    expect(eq.value.profile).toBeUndefined()
    expect(eq.value.preset).toBe('jazz')
  })

  it('P walks the built-ins, then the profiles, then wraps', () => {
    eqProfiles.value = [
      { name: 'One', preamp: 1, gains: G(1) },
      { name: 'Two', preamp: 0, gains: G(0, 2) },
    ]
    applyPreset('loudness')
    expect(cyclePreset(1)).toBe('One')
    expect(eq.value).toMatchObject({ profile: 'One', preamp: 1 })
    expect(cyclePreset(1)).toBe('Two')
    expect(cyclePreset(1)).toBe('flat')
    expect(eq.value.profile).toBeUndefined()
    expect(cyclePreset(-1)).toBe('Two')
  })
})

describe('EQ profiles: sanitizer bounds', () => {
  it('clamps gains and preamp to +-12, keeps ten numbers, drops anything else', () => {
    const p = sanitizeEqProfile({ name: 'a', preamp: 99, gains: [50, -50, 0, 1, 2, 3, 4, 5, 6, 7] })!
    expect(p.preamp).toBe(12)
    expect(p.gains.slice(0, 2)).toEqual([12, -12])
    expect(sanitizeEqProfile({ name: 'a', preamp: -99, gains: G() })!.preamp).toBe(-12)
    expect(sanitizeEqProfile({ name: 'a', gains: G() })!.preamp).toBe(0)
    expect(sanitizeEqProfile({ name: 'a', gains: [1, 2] })).toBeNull()
    expect(sanitizeEqProfile({ name: 'a', gains: [...G(), 0] })).toBeNull()
    expect(sanitizeEqProfile({ name: 'a', gains: ['1', ...G().slice(1)] })).toBeNull()
    expect(sanitizeEqProfile({ name: 'a', gains: [NaN, ...G().slice(1)] })).toBeNull()
    expect(sanitizeEqProfile('x')).toBeNull()
    expect(sanitizeEqProfile(null)).toBeNull()
  })

  it('names: at most 32 characters, no control or bidi characters, not empty', () => {
    expect(sanitizeEqProfile({ name: 'x'.repeat(40), gains: G() })!.name).toBe('x'.repeat(32))
    expect(sanitizeEqProfile({ name: 'a‮b\u0000c​d\nz', gains: G() })!.name).toBe('abcd z')
    expect(sanitizeEqProfile({ name: '‮\u0001', gains: G() })).toBeNull()
    expect(sanitizeEqProfile({ name: 5, gains: G() })).toBeNull()
  })

  it('the list: bad entries dropped, names unique ignoring case, capped, not an array gives []', () => {
    const list = sanitizeEqProfiles([
      { name: 'A', gains: G() },
      { name: 'a', gains: G(1) },
      { name: '', gains: G() },
      { name: 'B', gains: [1] },
      { name: 'C', gains: G(2) },
    ])
    expect(list.map((p) => p.name)).toEqual(['A', 'C'])
    expect(sanitizeEqProfiles('x')).toEqual([])
    expect(sanitizeEqProfiles(Array.from({ length: 500 }, (_, i) => ({ name: `n${i}`, gains: G() })))).toHaveLength(MAX_EQ_PROFILES)
  })

  it('the remembered profile name in the EQ state is cleaned and capped', () => {
    expect(sanitizeEq({ profile: 'p'.repeat(50) }, DEFAULT_EQ).profile).toHaveLength(32)
    expect(sanitizeEq({}, DEFAULT_EQ)).not.toHaveProperty('profile')
    expect(sanitizeEq({ profile: 7 }, DEFAULT_EQ)).not.toHaveProperty('profile')
  })
})

describe('EQ profiles: persisted state and migration', () => {
  it('an older state without eqProfiles migrates to []', () => {
    expect(migrate({ favorites: [] }).eqProfiles).toEqual([])
    expect(migrate(null).eqProfiles).toEqual([])
    expect(emptyState().eqProfiles).toEqual([])
    expect(migrate({ eqProfiles: 'nope' }).eqProfiles).toEqual([])
  })

  it('sanitizes stored profiles', () => {
    const s = migrate({ eqProfiles: [{ name: 'ok', preamp: 40, gains: G(30) }, { name: '', gains: G() }] })
    expect(s.eqProfiles).toEqual([{ name: 'ok', preamp: 12, gains: G(12) }])
  })

  it('the active profile survives a reload only while it exists', () => {
    const kept = migrate({ eq: { profile: 'WARM' }, eqProfiles: [{ name: 'Warm', gains: G() }] })
    expect(kept.eq.profile).toBe('Warm')
    const gone = migrate({ eq: { profile: 'Warm' }, eqProfiles: [] })
    expect(gone.eq).not.toHaveProperty('profile')
  })

  it('snapshot and applyState round-trip the profiles and the active name (what a reload restores)', () => {
    setBandGain(2, 6)
    saveProfile('Keep me')
    const json = JSON.parse(JSON.stringify(snapshot()))
    eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
    eqProfiles.value = []
    applyState(migrate(json))
    expect(eqProfiles.value.map((p) => p.name)).toEqual(['Keep me'])
    expect(eq.value.profile).toBe('Keep me')
    expect(eq.value.gains[2]).toBe(6)
  })
})

describe('EQ profiles: merge', () => {
  const a = { name: 'Warm', preamp: 0, gains: G(1) }
  it('adds new names, renames a clash as "name (2)", skips an identical curve', () => {
    const r = mergeProfiles([a], [{ name: 'Warm', preamp: 0, gains: G(2) }, { name: 'warm', preamp: 0, gains: G(3) }, { name: 'Warm', preamp: 0, gains: G(1) }, { name: 'New', preamp: 1, gains: G() }])
    expect(r.merged.map((p) => p.name)).toEqual(['Warm', 'Warm (2)', 'warm (3)', 'New'])
    expect(r).toMatchObject({ added: 3, renamed: 2, duplicates: 1 })
  })
  it('a built-in name is renamed too, and a long name keeps room for the suffix', () => {
    const r = mergeProfiles([], [{ name: 'rock', preamp: 0, gains: G(1) }, { name: 'y'.repeat(32), preamp: 0, gains: G(2) }, { name: 'y'.repeat(32), preamp: 0, gains: G(3) }])
    expect(r.merged.map((p) => p.name)).toEqual(['rock (2)', 'y'.repeat(32), `${'y'.repeat(28)} (2)`])
    expect(r.merged.every((p) => [...p.name].length <= 32)).toBe(true)
  })
  it('does not change its inputs', () => {
    const ex = [a]
    mergeProfiles(ex, [{ name: 'Warm', preamp: 0, gains: G(9) }])
    expect(ex).toEqual([a])
  })
})

describe('EQ profile file', () => {
  it('has the documented shape', () => {
    const f = buildEqProfilesFile([{ name: 'Warm', preamp: 1, gains: G(2) }])
    expect(f).toEqual({ app: 'monkale-fm', kind: 'eq-profiles', v: 1, profiles: [{ name: 'Warm', preamp: 1, gains: G(2) }] })
    expect(EQ_FILE_KIND).toBe('eq-profiles')
    expect(isEqProfilesFile(f)).toBe(true)
    expect(isEqProfilesFile({ app: 'monkale-fm', schema: 1 })).toBe(false)
  })
  it('names the file after the profile, or "profiles" for all', () => {
    expect(eqProfilesFilename({ name: 'Warm Bass!' })).toBe('monkale-fm-eq-warm-bass.json')
    expect(eqProfilesFilename({ name: '***' })).toBe('monkale-fm-eq-profile.json')
    expect(eqProfilesFilename({ name: '../../etc' })).not.toContain('/')
    expect(eqProfilesFilename()).toBe('monkale-fm-eq-profiles.json')
  })
  it('parses and sanitizes, and rejects foreign, versioned or hostile files', () => {
    const ok = parseEqProfilesFile({ app: 'monkale-fm', kind: 'eq-profiles', v: 1, profiles: [{ name: 'a‮', preamp: 30, gains: G(20) }, { name: 'bad', gains: [1] }] })
    expect(ok).toEqual([{ name: 'a', preamp: 12, gains: G(12) }])
    expect(() => parseEqProfilesFile({ kind: 'nope' })).toThrow(/not an EQ/)
    expect(() => parseEqProfilesFile({ app: 'other', kind: 'eq-profiles', v: 1, profiles: [] })).toThrow(/other/)
    expect(() => parseEqProfilesFile({ app: 'monkale-fm', kind: 'eq-profiles', v: 2, profiles: [] })).toThrow(/version/)
    expect(() => parseEqProfilesFile({ app: 'monkale-fm', kind: 'eq-profiles', v: 1, profiles: [] })).toThrow(/no valid/)
    expect(() => parseEqProfilesFile(JSON.parse('{"kind":"eq-profiles","v":1,"profiles":[{"name":"a","gains":[0,0,0,0,0,0,0,0,0,0],"__proto__":{"x":1}}]}'))).toThrow(/forbidden/)
  })
})
