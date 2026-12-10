// Stations that did not play here, with the reason. Drives the ⚠ in Station rows. Kept 24 h in localStorage.
import { signal } from '@preact/signals'
import { readJSON, writeJSON } from '../core/persist'

export interface PlayFailure {
  reason: string
  /** Date.now() of the failure. */
  at: number
}

export const FAILURES_KEY = 'mr:v1:play-failures'
export const FAILURE_TTL_MS = 24 * 60 * 60 * 1000
const MAX_ENTRIES = 500

/** Drop entries older than the TTL and anything malformed. */
export function pruneFailures(raw: unknown, now = Date.now()): Record<string, PlayFailure> {
  const out: Record<string, PlayFailure> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [uuid, v] of Object.entries(raw as Record<string, unknown>)) {
    const f = v as Partial<PlayFailure> | null
    if (f && typeof f.reason === 'string' && typeof f.at === 'number' && now - f.at < FAILURE_TTL_MS && f.at <= now + 60_000) out[uuid] = { reason: f.reason, at: f.at }
  }
  return out
}

export const playFailures = signal<Record<string, PlayFailure>>(pruneFailures(readJSON<unknown>(FAILURES_KEY, null)))

/** The failure to show for a Station, or undefined once it is older than 24 h. */
export function failureFor(uuid: string, failures: Record<string, PlayFailure> = playFailures.value, now = Date.now()): PlayFailure | undefined {
  const f = failures[uuid]
  return f && now - f.at < FAILURE_TTL_MS ? f : undefined
}

/** The ⚠ tooltip. */
export function failureTitle(f: PlayFailure): string {
  return `didn't play here last time: ${f.reason} · try again`
}

function save(v: Record<string, PlayFailure>): void {
  playFailures.value = v
  writeJSON(FAILURES_KEY, v)
}

export function markPlayFailure(uuid: string, reason: string, now = Date.now()): void {
  const cur = pruneFailures(playFailures.peek(), now)
  cur[uuid] = { reason, at: now }
  const keys = Object.keys(cur)
  if (keys.length > MAX_ENTRIES) {
    keys.sort((a, b) => cur[a]!.at - cur[b]!.at)
    for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) delete cur[k]
  }
  save(cur)
}

export function clearPlayFailure(uuid: string): void {
  if (!(uuid in playFailures.peek())) return
  const cur = { ...playFailures.peek() }
  delete cur[uuid]
  save(cur)
}
