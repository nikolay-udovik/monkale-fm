// Other Radio Browser listings of the same Station, tried when every URL of the listing the Listener chose has failed.
// Radio Browser lists one real Station several times (different uuid, name spelling and stream host); one listing can be
// dead (an expired certificate) while another plays. The matching is pure; only `findAlternates` asks the network.
import type { Station } from '../core/types'
import type { RBSearchParams } from '../api'
import { searchStations } from '../api'
import { STOP_WORDS, normalize, wordsOf } from '../search/fuzzy'

/** Alternates tried after the listed stream failed. */
export const MAX_ALTERNATES = 3
/** Radio Browser lookups per failure (the name terms below, most useful first). */
export const MAX_LOOKUPS = 3
const LOOKUP_LIMIT = 200

/**
 * A name reduced to what identifies the Station: lower-case, no diacritics, Latin letters and digits only (words in other
 * scripts drop out), the words `radio` and `fm` gone, spaces gone. "ECO99FM", "Eco 99fm" and "אקו eco 99fm" all give `eco99`.
 */
export function nameKey(name: string): string {
  const parts: string[] = []
  for (const w of wordsOf(normalize(name))) {
    const latin = w.replace(/[^a-z0-9]+/g, '')
    if (latin && !STOP_WORDS.has(latin)) parts.push(latin)
  }
  return parts.join('').replace(/fm|radio/g, '')
}

/** Do two listing names describe the same Station? Same key, or one key is most of the other (a 5+ letter name plus a short suffix). */
export function sameStationName(a: string, b: string): boolean {
  const ka = nameKey(a)
  const kb = nameKey(b)
  if (ka.length < 3 || kb.length < 3) return false
  if (ka === kb) return true
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka]
  return short.length >= 5 && long.includes(short) && short.length / long.length >= 0.5
}

/** Substring terms for the Radio Browser `name=` filter, which is a substring match: letter runs of the name, then the whole key. */
export function lookupTerms(name: string): string[] {
  const out: string[] = []
  const add = (t: string) => {
    if (t.length >= 3 && !STOP_WORDS.has(t) && !out.includes(t)) out.push(t)
  }
  for (const w of wordsOf(normalize(name))) for (const run of w.match(/[a-z]{3,}/g) ?? []) add(run)
  add(nameKey(name))
  return out.slice(0, MAX_LOOKUPS)
}

function hostPath(url: string): string | null {
  try {
    const u = new URL(url)
    return `${u.host}${u.pathname}`.toLowerCase()
  } catch {
    return null
  }
}

/** `aac+`, `AAC` and `aacp` are one family. */
function codecFamily(codec: string | undefined): string {
  const c = (codec ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  return c.startsWith('aac') ? 'aac' : c
}

/** Codec family equal and bitrate within a factor of two, wherever both Stations say. */
export function similarFormat(a: Station, b: Station): boolean {
  const ca = codecFamily(a.codec)
  const cb = codecFamily(b.codec)
  if (ca && cb && ca !== cb) return false
  if (a.bitrate && b.bitrate) {
    const r = a.bitrate / b.bitrate
    if (r < 0.5 || r > 2) return false
  }
  return true
}

/**
 * The listings worth trying instead of `station`, best first (votes, then clicks), at most `MAX_ALTERNATES`. A listing stays when it
 * is another uuid, in the same country, named alike, last checked ok, an https stream (http is blocked on a secure page), at a host
 * or path none of `triedUrls` has, and in a similar codec and bitrate.
 */
export function pickAlternates(station: Station, candidates: Station[], triedUrls: string[]): Station[] {
  const tried = new Set(triedUrls.map(hostPath).filter((x): x is string => x !== null))
  const seen = new Set<string>()
  const keep: Station[] = []
  for (const c of candidates) {
    if (c.uuid === station.uuid || seen.has(c.uuid)) continue
    seen.add(c.uuid)
    if (c.lastcheckok !== true) continue
    if (!/^https:/i.test(c.url)) continue
    const hp = hostPath(c.url)
    if (!hp || tried.has(hp)) continue
    if (station.countrycode && c.countrycode && station.countrycode !== c.countrycode) continue
    if (!sameStationName(station.name, c.name)) continue
    if (!similarFormat(station, c)) continue
    keep.push(c)
  }
  keep.sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0) || (b.clickcount ?? 0) - (a.clickcount ?? 0))
  return keep.slice(0, MAX_ALTERNATES)
}

/** Ask Radio Browser for the other listings of `station` (same country, similar name) and pick the ones to try. */
export async function findAlternates(
  station: Station,
  triedUrls: string[],
  signal?: AbortSignal,
  search: (p: RBSearchParams, signal?: AbortSignal) => Promise<Station[]> = searchStations,
): Promise<Station[]> {
  const base: RBSearchParams = { order: 'votes', reverse: true, limit: LOOKUP_LIMIT }
  if (station.countrycode) base.countrycode = station.countrycode
  const rows = await Promise.all(lookupTerms(station.name).map((name) => search({ ...base, name }, signal).catch(() => [] as Station[])))
  return pickAlternates(station, rows.flat(), triedUrls)
}

// ---------- session memory ----------

/** Listing the Listener chose (uuid) -> the other listing that played last time. Kept until the page closes. */
const worked = new Map<string, Station>()

export function alternateFor(uuid: string): Station | undefined {
  return worked.get(uuid)
}
export function rememberAlternate(uuid: string, alt: Station): void {
  worked.set(uuid, alt)
}
export function forgetAlternate(uuid: string): void {
  worked.delete(uuid)
}
export function clearAlternates(): void {
  worked.clear()
}
