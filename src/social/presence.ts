// Presence aggregation: one entry per pubkey (newest wins), expired entries dropped, grouped by Station. Pure.
import type { ListenerPresence } from '../core/types'
import type { PresenceEvent } from './transport'
import { PRESENCE_TTL_S } from './nostr-events'
import { FUTURE_SLACK_S } from './moderation'

const MAX_ENTRIES = 2000

/** Playback states that count as listening: the Station is announced (and shown as "you" in Discover → Live). */
export const LISTENING_STATES: ReadonlySet<string> = new Set(['loading', 'playing', 'paused', 'reconnecting'])

/** Keep the newest event per pubkey. On a tie the lowest id wins (NIP-01's rule for replaceable events). True when stored. */
export function applyPresence(map: Map<string, PresenceEvent>, p: PresenceEvent): boolean {
  const cur = map.get(p.pubkey)
  if (cur && (cur.at > p.at || (cur.at === p.at && cur.id <= p.id))) return false
  if (!cur && map.size >= MAX_ENTRIES) return false
  map.set(p.pubkey, p)
  return true
}

/** Showable now: not left, not expired, not stale, not from the future. */
export function isLive(p: PresenceEvent, nowS: number): boolean {
  return !p.left && p.expiresAt > nowS && p.at > nowS - PRESENCE_TTL_S && p.at <= nowS + FUTURE_SLACK_S
}

/** Drop entries that can no longer matter. A "left" entry stays until its `at` is old, so older copies cannot revive it. */
export function pruneExpired(map: Map<string, PresenceEvent>, nowS: number): number {
  let n = 0
  for (const [k, p] of map) {
    const dead = p.left ? p.at <= nowS - PRESENCE_TTL_S : p.expiresAt <= nowS || p.at <= nowS - PRESENCE_TTL_S
    if (dead) {
      map.delete(k)
      n++
    }
  }
  return n
}

export function livePresence(map: ReadonlyMap<string, PresenceEvent>, nowS: number): PresenceEvent[] {
  return [...map.values()].filter((p) => isLive(p, nowS))
}

export interface StationGroup {
  stationUuid: string
  stationName: string
  stationUrl: string
  listeners: ListenerPresence[]
  latest: number
}

/** Stations ranked by Listener count (then most recent, then name). Listeners newest first. */
export function groupByStation(list: readonly ListenerPresence[]): StationGroup[] {
  const groups = new Map<string, StationGroup>()
  for (const p of list) {
    let g = groups.get(p.stationUuid)
    if (!g) {
      g = { stationUuid: p.stationUuid, stationName: p.stationName, stationUrl: p.stationUrl, listeners: [], latest: 0 }
      groups.set(p.stationUuid, g)
    }
    g.listeners.push(p)
    if (p.at >= g.latest) {
      g.latest = p.at
      g.stationName = p.stationName || g.stationName
    }
  }
  const out = [...groups.values()]
  for (const g of out) g.listeners.sort((a, b) => b.at - a.at || a.label.localeCompare(b.label))
  return out.sort(
    (a, b) => b.listeners.length - a.listeners.length || b.latest - a.latest || a.stationName.localeCompare(b.stationName),
  )
}
