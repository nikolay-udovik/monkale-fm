// The transport seam: Nostr today (nostr.ts), Waku possible later. Nothing outside nostr.ts knows about kinds or tags.
import type { ListenerPresence, RoomMessage } from '../core/types'

export type Unsubscribe = () => void

export interface PresencePayload {
  stationUuid: string
  stationName: string
  /** The Station's stream URL. Not published: Join goes through the uuid. */
  stationUrl: string
  /** The Listener's shared country (ISO alpha-2), published as a `cc` tag when set. */
  cc?: string | null
}

/** What signs events: the active Account's key. Never leaves the page. */
export interface Signer {
  sk: Uint8Array
  pubkey: string
  nick?: string
}

export interface TransportStatus {
  connected: number
  total: number
}

/** Presence as the transport reports it: a `ListenerPresence` plus what aggregation needs. */
export interface PresenceEvent extends ListenerPresence {
  id: string
  /** The Listener stopped or left: an empty status. */
  left: boolean
}

export interface SocialTransport {
  connect(): Promise<void>
  disconnect(): void
  /** Forget which relays failed, so the next connect tries the whole list again (back online, woken from sleep). */
  resetFailures?(): void
  /** Announce the Station, or `null` to leave. Signs with `signer`, default the active Account. */
  publishPresence(p: PresencePayload | null, signer?: Signer): Promise<void>
  subscribePresence(cb: (p: ListenerPresence) => void): Unsubscribe
  publishRoom(stationUuid: string, stationUrl: string, text: string, cc?: string | null): Promise<void>
  subscribeRoom(stationUuid: string, stationUrl: string, cb: (m: RoomMessage) => void): Unsubscribe

  /** Relays connected now, out of those configured. */
  status(): TransportStatus
}
