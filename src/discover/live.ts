// Pure helpers for the Discover Live view (spec §20): who plays what right now, from Presence.
import type { FavoriteEntry, HistoryEntry, ListenerPresence, Station } from '../core/types'
import { groupByStation, type StationGroup } from '../social/presence'
import { PRESENCE_TTL_S } from '../social/nostr-events'

/** A Station group in Live. `mine` is the group of the Station we play: it is pinned first and holds our own entry. */
export type LiveGroup = StationGroup & { mine?: true }

/** Us, from local state (the Persona, the shared country, what plays), so Live shows us before the relays echo our Presence. */
export interface LiveSelf {
  pubkey: string
  label: string
  cc?: string | null
  /** The announced Station we play, or null when nothing plays (or it is private and never announced). */
  station: { uuid: string; name: string; url: string } | null
}

/**
 * Stations Listeners play now, mutes applied, most Listeners first, then most recent, then name (`groupByStation` does
 * the ordering). Our own relay copies are dropped. With `me` playing, our local entry joins the others on that Station
 * and its group is pinned first, marked `mine`; with `self` alone, we are left out.
 */
export function liveGroups(list: readonly ListenerPresence[], muted: ReadonlySet<string>, self?: string, me?: LiveSelf | null, nowS = Math.floor(Date.now() / 1000)): LiveGroup[] {
  const own = me?.pubkey ?? self
  const seen = new Set<string>()
  const keep: ListenerPresence[] = []
  for (const l of list) {
    if (muted.has(l.pubkey) || l.pubkey === own || !l.stationUuid) continue
    const k = `${l.pubkey}\n${l.stationUuid}`
    if (seen.has(k)) continue // one entry per Listener per Station
    seen.add(k)
    keep.push(l)
  }
  const st = me?.station
  if (me && st) {
    keep.push({ pubkey: me.pubkey, label: me.label, stationUuid: st.uuid, stationName: st.name, stationUrl: st.url, at: nowS, expiresAt: nowS + PRESENCE_TTL_S, cc: me.cc ?? undefined })
  }
  const groups: LiveGroup[] = groupByStation(keep)
  if (!me || !st) return groups
  const i = groups.findIndex((g) => g.stationUuid === st.uuid)
  if (i < 0) return groups
  const mine: LiveGroup = { ...groups[i]!, mine: true }
  mine.listeners = [...mine.listeners].sort((a, b) => Number(b.pubkey === me.pubkey) - Number(a.pubkey === me.pubkey))
  return [mine, ...groups.filter((_, j) => j !== i)]
}

/**
 * The line of the Live list for us when we are not in a group: only while the Station we play is private (so it is not
 * announced). Nothing playing gets no line (user, 2026-12-12: it read as noise). Null when we are in a group.
 */
export function liveSelfNote(me: LiveSelf | null, privateStation: boolean): string | null {
  if (!me || me.station) return null
  return privateStation ? 'you · playing a private Station · it is not announced' : null
}

/** `only you here right now · share this Station` for a group that holds nobody else. */
export const ALONE_NOTE = 'only you here right now · share this Station'

/** Every Station the app already holds in full, by uuid. */
export function knownStations(
  favs: readonly FavoriteEntry[],
  hist: readonly HistoryEntry[],
  res: readonly Station[],
  playing: Station | null,
  extra: readonly Station[] = [],
): Map<string, Station> {
  const m = new Map<string, Station>()
  if (playing) m.set(playing.uuid, playing)
  for (const s of res) if (!m.has(s.uuid)) m.set(s.uuid, s)
  for (const s of extra) if (!m.has(s.uuid)) m.set(s.uuid, s)
  for (const h of hist) if (!m.has(h.station.uuid)) m.set(h.station.uuid, h.station)
  for (const f of favs) if (!m.has(f.station.uuid)) m.set(f.station.uuid, f.station)
  return m
}

/** A playable Station from a group. A Station held in full keeps its country, bitrate and coordinates. */
export function liveStation(g: LiveGroup, known: ReadonlyMap<string, Station>): Station {
  return known.get(g.stationUuid) ?? { uuid: g.stationUuid, name: g.stationName, url: g.stationUrl, tags: [] }
}

/** The tab badge: `◉ Live 3`, or `◉ Live · off` while Social mode is off. */
export function liveBadge(socialOn: boolean, n: number): string {
  return socialOn ? `◉ Live ${n}` : '◉ Live · off'
}

/** Uuids of live Stations we hold no details for (to fetch their coordinates), capped. */
export function missingUuids(groups: readonly LiveGroup[], known: ReadonlyMap<string, Station>, asked: ReadonlySet<string>, cap = 40): string[] {
  const out: string[] = []
  for (const g of groups) {
    if (out.length >= cap) break
    if (!known.has(g.stationUuid) && !asked.has(g.stationUuid)) out.push(g.stationUuid)
  }
  return out
}

/** `updated 12 s ago · relays 4/6`: when Presence last arrived (ms since the epoch, 0 = not yet) and the relays connected. */
export function updatedText(syncedAt: number, nowMs: number, connected: number, total: number): string {
  const s = Math.max(0, Math.floor((nowMs - syncedAt) / 1000))
  const ago = syncedAt <= 0 ? 'not yet' : s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`
  return `updated ${ago} · relays ${connected}/${total}`
}

/**
 * A Station's listeners, most active first (user, 2026-12-27: a wide row names them "by the most active user online"): you,
 * then whoever wrote most among the Room's recent messages (`msgs`, the ones loaded), then the most recently announced. Pure.
 */
export function byActivity(listeners: readonly ListenerPresence[], msgs: readonly { pubkey: string; system?: string }[], self?: string): ListenerPresence[] {
  const said = new Map<string, number>()
  for (const m of msgs) if (!m.system) said.set(m.pubkey, (said.get(m.pubkey) ?? 0) + 1)
  return [...listeners].sort((a, b) => {
    if (a.pubkey === self) return -1
    if (b.pubkey === self) return 1
    return (said.get(b.pubkey) ?? 0) - (said.get(a.pubkey) ?? 0) || b.at - a.at
  })
}
