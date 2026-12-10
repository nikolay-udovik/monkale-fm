// Nostr event building and parsing. Pure. Everything Nostr-specific about the wire format lives here and in nostr.ts.
// Design: research/22-nostr-transport.md §8.1.
import { getPow } from 'nostr-tools/nip13'
import type { Event, EventTemplate } from 'nostr-tools/pure'
import type { PresencePayload, PresenceEvent } from './transport'
import { clipChars, cleanText, personaLabel } from './labels'
import { HEX64, MAX_RAW_CONTENT, MIN_POW_PRESENCE, FUTURE_SLACK_S } from './moderation'
import { ISO_COUNTRIES, validCc } from './country'

export const KIND_PRESENCE = 30315
export const KIND_ROOM = 1111

/** Nostr `t` tag of this app. Kept from the old name (monkale-radio) on purpose: it is the wire id, and changing it would hide
 *  Presence and Rooms between Releases. The brand is monkale-fm. */
export const APP_TAG = 'monkale-radio'
export const PRESENCE_TTL_S = 900
export const LEAVE_TTL_S = 60
export const ROOM_TTL_S = 30 * 86400
export const HEARTBEAT_MS = 5 * 60_000
/** Presence announcing an expiry further out than this is ignored. */
export const MAX_PRESENCE_TTL_S = 3600

const RB_HISTORY = 'https://www.radio-browser.info/history/'
const UUID_LIKE = /^[0-9a-f-]{8,64}$/i

/** The NIP-73 external id of a Station Room: the Station's Radio Browser URL. */
export function roomUrl(stationUuid: string): string {
  return RB_HISTORY + stationUuid
}

export function uuidFromRoomUrl(url: string): string | null {
  if (!url.startsWith(RB_HISTORY)) return null
  const id = url.slice(RB_HISTORY.length)
  return UUID_LIKE.test(id) ? id.toLowerCase() : null
}

const tagValue = (tags: string[][], name: string): string | undefined => tags.find((t) => t[0] === name)?.[1]

/**
 * `["cc","DE"]` when the Listener shares an ISO 3166-1 alpha-2 code, else nothing. The pirate flag shown for an unknown
 * country is a display rule only: it never travels, receivers show it for any Listener without a valid `cc`.
 */
function ccTag(cc: string | null | undefined): string[][] {
  const v = validCc(cc)
  return v && ISO_COUNTRIES.includes(v) ? [['cc', v]] : []
}

/** The shared country of an event: two uppercase letters, anything else is ignored. */
export function parseCc(tags: string[][]): string | undefined {
  return validCc(tagValue(tags, 'cc')) ?? undefined
}

/** The PoW target an event commits to in its `nonce` tag; 0 when none. */
export function committedTarget(ev: Pick<Event, 'tags'>): number {
  const n = ev.tags.find((t) => t[0] === 'nonce')
  const v = n ? Number.parseInt(n[2] ?? '', 10) : 0
  return Number.isFinite(v) && v > 0 ? v : 0
}

/** Proof of work an event actually proves: leading zero bits, capped by the committed target. */
export function effectivePow(ev: Pick<Event, 'id' | 'tags'>): number {
  return Math.min(getPow(ev.id), committedTarget(ev))
}

function nickTag(nick: string | undefined): string[][] {
  const n = nick ? cleanText(nick) : ''
  return n ? [['nick', clipChars(n, 24)]] : []
}

// ---------- Presence (NIP-38 kind 30315, d=music) ----------

/** Only Radio Browser Stations (their uuid) are announced or get a Room. A Station imported from M3U, PLS or a link, whose id is `url:<hash>`, may be private: its name would go public. */
export function isPublicStation(uuid: string): boolean {
  return UUID_LIKE.test(uuid)
}

/** `p === null` builds the "left" status: same `d`, empty content, expiry in 60 s. */
export function presenceTemplate(p: Pick<PresencePayload, 'stationUuid' | 'stationName'> | null, nick: string | undefined, nowS: number, cc?: string | null): EventTemplate {
  const tags: string[][] = [['d', 'music']]
  if (p) tags.push(['r', roomUrl(p.stationUuid)])
  tags.push(['t', APP_TAG], ...nickTag(nick), ...(p ? ccTag(cc) : []), ['expiration', String(nowS + (p ? PRESENCE_TTL_S : LEAVE_TTL_S))])
  return { kind: KIND_PRESENCE, created_at: nowS, content: p ? clipChars(cleanText(p.stationName), 120) : '', tags }
}

export function parsePresence(ev: Event, nowS: number): PresenceEvent | null {
  if (ev.kind !== KIND_PRESENCE) return null
  if (tagValue(ev.tags, 'd') !== 'music') return null
  if (!ev.tags.some((t) => t[0] === 't' && t[1] === APP_TAG)) return null
  if (!HEX64.test(ev.pubkey)) return null
  if (ev.created_at > nowS + FUTURE_SLACK_S) return null
  const exp = Number.parseInt(tagValue(ev.tags, 'expiration') ?? '', 10)
  if (!Number.isFinite(exp) || exp > nowS + MAX_PRESENCE_TTL_S) return null
  if (effectivePow(ev) < MIN_POW_PRESENCE) return null
  if (ev.content.length > MAX_RAW_CONTENT) return null

  const left = ev.content === ''
  const url = tagValue(ev.tags, 'r') ?? ''
  const uuid = uuidFromRoomUrl(url)
  if (!left && !uuid) return null
  return {
    id: ev.id,
    pubkey: ev.pubkey,
    label: personaLabel(ev.pubkey, tagValue(ev.tags, 'nick')),
    stationUuid: left ? '' : (uuid as string),
    stationName: clipChars(cleanText(ev.content), 120),
    stationUrl: left ? '' : url,
    at: ev.created_at,
    expiresAt: exp,
    left,
    ...(left ? {} : { cc: parseCc(ev.tags) }),
  }
}

// ---------- Room messages (NIP-22 kind 1111 scoped by a NIP-73 `I` tag) ----------

export function roomTemplate(stationUuid: string, text: string, nick: string | undefined, nowS: number, cc?: string | null): EventTemplate {
  const url = roomUrl(stationUuid)
  return {
    kind: KIND_ROOM,
    created_at: nowS,
    content: text,
    tags: [['I', url], ['K', 'web'], ['i', url], ['k', 'web'], ...nickTag(nick), ...ccTag(cc), ['expiration', String(nowS + ROOM_TTL_S)]],
  }
}

export interface ParsedRoom {
  id: string
  pubkey: string
  text: string
  at: number
  /** Effective proof of work. */
  pow: number
  nick?: string
  cc?: string
}

/** A well-formed top-level Room message for this Station. Filtering by PoW and length is moderation's job. */
export function parseRoom(ev: Event, stationUuid: string, nowS: number): ParsedRoom | null {
  if (ev.kind !== KIND_ROOM) return null
  if (!HEX64.test(ev.pubkey)) return null
  if (tagValue(ev.tags, 'I') !== roomUrl(stationUuid)) return null
  if (tagValue(ev.tags, 'K') !== 'web') return null
  // A reply to another comment carries an `e` tag; Rooms show top-level messages only.
  if (ev.tags.some((t) => t[0] === 'e')) return null
  const exp = Number.parseInt(tagValue(ev.tags, 'expiration') ?? '', 10)
  if (Number.isFinite(exp) && exp <= nowS) return null
  return {
    id: ev.id,
    pubkey: ev.pubkey,
    text: ev.content,
    at: ev.created_at,
    pow: effectivePow(ev),
    nick: tagValue(ev.tags, 'nick'),
    cc: parseCc(ev.tags),
  }
}
