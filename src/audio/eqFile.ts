// EQ profile files (spec §30): `{ app, kind: 'eq-profiles', v: 1, profiles }`. Build, name, parse and download. The JSON
// backup carries the same profiles as `eqProfiles`; import of both goes through data/.
import { eqProfiles, setStatus } from '../core/store'
import type { EqProfile } from '../core/types'
import { hasForbiddenKeys, sanitizeEqProfiles } from '../core/sanitize'
import { downloadBlob } from '../core/util'
import { log } from '../core/log'

export const EQ_FILE_KIND = 'eq-profiles'
const APP = 'monkale-fm'
/** Earlier app name: its EQ files still import. */
const LEGACY_APPS: readonly string[] = ['monkale-radio']

export interface EqProfilesFile {
  app: typeof APP
  kind: typeof EQ_FILE_KIND
  v: 1
  profiles: EqProfile[]
}

export function buildEqProfilesFile(profiles: readonly EqProfile[]): EqProfilesFile {
  return { app: APP, kind: EQ_FILE_KIND, v: 1, profiles: profiles.map((p) => ({ name: p.name, preamp: p.preamp, gains: [...p.gains] })) }
}

/** `monkale-fm-eq-<name>.json` for one profile, `monkale-fm-eq-profiles.json` for all of them. */
export function eqProfilesFilename(single?: Pick<EqProfile, 'name'>): string {
  if (!single) return `${APP}-eq-profiles.json`
  const slug = single.name.toLowerCase().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|-+$/g, '')
  return `${APP}-eq-${slug || 'profile'}.json`
}

/** True when `raw` claims to be an EQ profile file (checked before the backup rules, which would reject it). */
export function isEqProfilesFile(raw: unknown): boolean {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw) && (raw as Record<string, unknown>).kind === EQ_FILE_KIND
}

/** The sanitized profiles of an EQ profile file. Throws with a reason when the file is not one, or is of another app or version. */
export function parseEqProfilesFile(raw: unknown): EqProfile[] {
  if (!isEqProfilesFile(raw)) throw new Error('not an EQ profile file')
  if (hasForbiddenKeys(raw)) throw new Error('the file contains forbidden keys (__proto__, constructor or prototype)')
  const r = raw as Record<string, unknown>
  if (r.app !== undefined && r.app !== APP && !LEGACY_APPS.includes(String(r.app))) throw new Error(`file is from "${String(r.app)}", not ${APP}`)
  if (r.v !== 1) throw new Error(`unsupported EQ profile file version ${String(r.v)}`)
  const profiles = sanitizeEqProfiles(r.profiles)
  if (!profiles.length) throw new Error('no valid EQ profiles in the file')
  return profiles
}

/** Download one profile (by name) or all of them. Returns the file name; throws when there is nothing to export. */
export function exportEqProfiles(name?: string): string {
  const all = eqProfiles.peek()
  let list = all
  let single: EqProfile | undefined
  if (name?.trim()) {
    single = all.find((p) => p.name.toLowerCase() === name.trim().toLowerCase())
    if (!single) throw new Error(`no profile '${name.trim()}'`)
    list = [single]
  }
  if (!list.length) throw new Error('no EQ profiles to export: "save as" makes one')
  const file = eqProfilesFilename(single)
  downloadBlob(new Blob([JSON.stringify(buildEqProfilesFile(list), null, 2)], { type: 'application/json' }), file)
  const msg = `exported ${list.length} EQ profile${list.length === 1 ? '' : 's'} to ${file}`
  setStatus(msg, 'ok')
  log('data', msg)
  return file
}
