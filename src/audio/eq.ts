// Equaliser state, presets and node wiring. ISO bands per EQ_BANDS, +-12 dB, preamp +-12 dB.
import { EQ_BANDS } from '../core/types'
import type { EqProfile, EqState } from '../core/types'
import { MAX_EQ_PROFILES, eqProfileName } from '../core/sanitize'
import { eq, eqProfiles, nowPlaying } from '../core/store'
import { clamp } from '../core/util'
import { dbToGain, getGraph } from './graph'

export const EQ_RANGE = 12

/** Gains in dB per EQ_BANDS (32 64 125 250 500 1k 2k 4k 8k 16k). */
export const EQ_PRESETS: Record<string, number[]> = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass: [6, 5, 4, 2, 1, 0, 0, 0, 0, 0],
  treble: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  vocal: [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1],
  rock: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5],
  pop: [-1, 1, 3, 4, 3, 1, 0, -1, -1, -1],
  jazz: [3, 2, 1, 2, -2, -2, 0, 1, 2, 3],
  classical: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4],
  electronic: [5, 4, 1, 0, -2, 2, 1, 1, 4, 5],
  loudness: [6, 4, 1, 0, -1, -1, 0, 1, 4, 5],
}

export const EQ_PRESET_NAMES = Object.keys(EQ_PRESETS)
export const CUSTOM_PRESET = 'custom'

const q = (v: number) => clamp(Math.round(Number.isFinite(v) ? v : 0), -EQ_RANGE, EQ_RANGE)

/** Preset whose curve equals `gains`, else 'custom'. */
export function matchPreset(gains: number[]): string {
  for (const [name, g] of Object.entries(EQ_PRESETS)) {
    if (g.length === gains.length && g.every((v, i) => v === gains[i])) return name
  }
  return CUSTOM_PRESET
}

export function setEq(next: EqState): void {
  eq.value = {
    enabled: !!next.enabled,
    preamp: q(next.preamp),
    gains: EQ_BANDS.map((_, i) => q(next.gains[i] ?? 0)),
    preset: next.preset,
    ...(next.profile ? { profile: next.profile } : {}),
  }
}

export function applyPreset(name: string): void {
  const key = name.trim().toLowerCase()
  const g = EQ_PRESETS[key]
  if (!g) return
  const { profile: _profile, ...cur } = eq.value // a built-in preset leaves any custom profile
  setEq({ ...cur, gains: [...g], preset: key })
}

/**
 * Next preset after the current one: the built-ins first, then the custom profiles (wraps; 'custom' goes to the first).
 * Returns the name that was applied (a profile's name without the ★).
 */
export function cyclePreset(dir: 1 | -1 = 1): string {
  const profiles = eqProfiles.peek()
  const names = [...EQ_PRESET_NAMES, ...profiles.map((p) => p.name)]
  const cur = eq.peek()
  const pi = cur.profile ? profiles.findIndex((p) => p.name === cur.profile) : -1
  const i = pi >= 0 ? EQ_PRESET_NAMES.length + pi : EQ_PRESET_NAMES.indexOf(cur.preset)
  const at = i < 0 ? (dir > 0 ? 0 : names.length - 1) : (i + dir + names.length) % names.length
  const next = names[at]!
  if (at >= EQ_PRESET_NAMES.length) loadProfile(next)
  else applyPreset(next)
  return next
}

/** Set one band (0..9) in dB. */
export function setBandGain(index: number, db: number): void {
  const cur = eq.value
  if (index < 0 || index >= EQ_BANDS.length) return
  const gains = cur.gains.slice()
  gains[index] = q(db)
  setEq({ ...cur, gains, preset: matchPreset(gains) })
}

export function setPreamp(db: number): void {
  setEq({ ...eq.value, preamp: q(db) })
}

export function setEqEnabled(on: boolean): void {
  setEq({ ...eq.value, enabled: on })
}

export function toggleEq(): void {
  setEqEnabled(!eq.value.enabled)
}

/** Push the EQ state to the nodes. Flat when disabled or when access is not `cors`. */
export function applyEqToGraph(): void {
  const g = getGraph()
  if (!g) return
  const s = eq.value
  const live = s.enabled && nowPlaying.peek().access === 'cors'
  const t = g.ctx.currentTime
  g.preamp.gain.setTargetAtTime(live ? dbToGain(s.preamp) : 1, t, 0.02)
  g.filters.forEach((f, i) => f.gain.setTargetAtTime(live ? (s.gains[i] ?? 0) : 0, t, 0.02))
}

// ---------- custom profiles (spec §30) ----------

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export function findProfile(name: string): EqProfile | undefined {
  const n = name.trim()
  return eqProfiles.peek().find((p) => sameName(p.name, n))
}

/** True for a built-in preset name or the reserved 'custom': a profile cannot take these names. */
export function isReservedName(name: string): boolean {
  const n = name.trim().toLowerCase()
  return n in EQ_PRESETS || n === CUSTOM_PRESET
}

/** The loaded profile, or undefined when none (or it was deleted). */
export function activeProfile(): EqProfile | undefined {
  const n = eq.value.profile
  return n ? eqProfiles.value.find((p) => p.name === n) : undefined
}

/** True when a profile is loaded but the curve or preamp was changed since. */
export function profileModified(): boolean {
  const p = activeProfile()
  if (!p) return false
  const s = eq.value
  return s.preamp !== q(p.preamp) || p.gains.some((g, i) => q(g) !== s.gains[i])
}

function checkName(raw: string): string {
  const name = eqProfileName(raw)
  if (!name) throw new Error('give the profile a name (1 to 32 characters)')
  if (isReservedName(name)) throw new Error(`'${name}' is a built-in preset name: pick another`)
  return name
}

/** Save the current curve and preamp under `raw`. An existing profile of that name (any case) is replaced. Returns the stored name. */
export function saveProfile(raw: string): { name: string; replaced: boolean } {
  const name = checkName(raw)
  const s = eq.value
  const entry: EqProfile = { name, preamp: s.preamp, gains: [...s.gains] }
  const list = eqProfiles.peek()
  const i = list.findIndex((p) => sameName(p.name, name))
  if (i < 0 && list.length >= MAX_EQ_PROFILES) throw new Error(`at most ${MAX_EQ_PROFILES} profiles: delete one first`)
  eqProfiles.value = i < 0 ? [...list, entry] : list.map((p, j) => (j === i ? entry : p))
  eq.value = { ...eq.peek(), profile: name }
  return { name, replaced: i >= 0 }
}

/** Apply a profile: its curve and preamp. The on/off switch stays as it is. Returns false when there is no such profile. */
export function loadProfile(name: string): boolean {
  const p = findProfile(name)
  if (!p) return false
  setEq({ ...eq.peek(), gains: [...p.gains], preamp: p.preamp, preset: matchPreset(p.gains.map(q)), profile: p.name })
  return true
}

export function renameProfile(from: string, to: string): string {
  const old = findProfile(from)
  if (!old) throw new Error(`no profile '${from}'`)
  const name = checkName(to)
  const clash = eqProfiles.peek().find((p) => sameName(p.name, name) && p !== old)
  if (clash) throw new Error(`a profile named '${clash.name}' already exists`)
  eqProfiles.value = eqProfiles.peek().map((p) => (p === old ? { ...p, name } : p))
  if (eq.peek().profile === old.name) eq.value = { ...eq.peek(), profile: name }
  return name
}

export function deleteProfile(name: string): boolean {
  const old = findProfile(name)
  if (!old) return false
  eqProfiles.value = eqProfiles.peek().filter((p) => p !== old)
  if (eq.peek().profile === old.name) {
    const { profile: _gone, ...rest } = eq.peek()
    eq.value = rest
  }
  return true
}

/**
 * Merge `incoming` profiles into `existing` (pure). Identical curves under the same name (or an earlier `name (2)`) are skipped as duplicates;
 * a different curve whose name is taken (or is a built-in preset name) is renamed `name (2)`, `name (3)`, ….
 */
export function mergeProfiles(
  existing: readonly EqProfile[],
  incoming: readonly EqProfile[],
): { merged: EqProfile[]; added: number; renamed: number; duplicates: number } {
  const out = [...existing]
  const taken = new Set(out.map((p) => p.name.toLowerCase()))
  let added = 0
  let renamed = 0
  let duplicates = 0
  for (const p of incoming) {
    // the same curve under this name, or under an earlier rename of it (`name (2)`), is a duplicate
    const base = p.name.toLowerCase()
    const same = out.find(
      (e) =>
        e.preamp === p.preamp &&
        e.gains.every((g, i) => g === p.gains[i]) &&
        (e.name.toLowerCase() === base || (e.name.toLowerCase().startsWith(`${base} (`) && /^ \(\d+\)$/.test(e.name.slice(p.name.length)))),
    )
    if (same) {
      duplicates++
      continue
    }
    if (out.length >= MAX_EQ_PROFILES) break
    let name = p.name
    if (taken.has(name.toLowerCase()) || isReservedName(name)) {
      for (let n = 2; ; n++) {
        const suffix = ` (${n})`
        const cand = `${[...p.name].slice(0, 32 - suffix.length).join('').trimEnd()}${suffix}`
        if (!taken.has(cand.toLowerCase()) && !isReservedName(cand)) {
          name = cand
          break
        }
      }
      renamed++
    }
    taken.add(name.toLowerCase())
    out.push({ name, preamp: p.preamp, gains: [...p.gains] })
    added++
  }
  return { merged: out, added, renamed, duplicates }
}
