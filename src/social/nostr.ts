// The Nostr implementation of SocialTransport. All Nostr specifics (relays, kinds, tags, PoW, signatures) stay here
// and in nostr-events.ts. Design: research/22-nostr-transport.md.
import { SimplePool } from 'nostr-tools/pool'
import { finalizeEvent, verifyEvent, type Event, type EventTemplate } from 'nostr-tools/pure'
import { normalizeURL } from 'nostr-tools/utils'
import { minePow } from 'nostr-tools/nip13'
import { log } from '../core/log'
import type { ListenerPresence, RoomMessage } from '../core/types'
import type { PresencePayload, Signer, SocialTransport, TransportStatus, Unsubscribe } from './transport'
import { getSigner } from './account'
import { personaLabel } from './labels'
import { MIN_POW_PRESENCE, POW_SEND } from './moderation'
import {
  APP_TAG,
  KIND_PRESENCE,
  KIND_ROOM,
  PRESENCE_TTL_S,
  parsePresence,
  parseRoom,
  presenceTemplate,
  roomTemplate,
  roomUrl,
} from './nostr-events'
import { minePowAsync } from './pow'
import { pickRelays } from './relays'

const CONNECT_TIMEOUT_MS = 8000
const PUBLISH_WAIT_MS = 10_000
const ROOM_HISTORY = 100

const REFUSED = /^(blocked|restricted|pow|auth-required|payment-required)/i

const nowS = () => Math.floor(Date.now() / 1000)

export class NostrTransport implements SocialTransport {
  private pool: SimplePool | null = null
  private failures = new Map<string, number>()
  private blocked = new Set<string>()

  constructor(private readonly relayList: () => string[]) {}

  private active(): string[] {
    return pickRelays(this.relayList(), this.failures, this.blocked)
  }

  private requirePool(): SimplePool {
    if (!this.pool) throw new Error('not connected')
    return this.pool
  }

  async connect(): Promise<void> {
    if (!this.pool) {
      const pool = new SimplePool({ enablePing: true, enableReconnect: true })
      pool.maxWaitForConnection = CONNECT_TIMEOUT_MS
      pool.onRelayConnectionFailure = (url) => this.noteFailure(url)
      pool.onRelayConnectionSuccess = (url) => this.failures.delete(url)
      this.pool = pool
    }
    const pool = this.pool
    // Every relay struck out (a sleep or a network drop fails them all at once): start over with the whole list. Without
    // this the list stays empty and nothing is ever tried again ("relays 0/0").
    if (this.active().length === 0 && this.failures.size > 0) {
      log('social', 'every relay failed before: trying the whole list again', 'warn')
      this.failures.clear()
    }
    for (let round = 0; round < 2; round++) {
      const urls = this.active()
      const res = await Promise.allSettled(urls.map((u) => pool.ensureRelay(u, { connectionTimeout: CONNECT_TIMEOUT_MS })))
      let failed = 0
      res.forEach((r, i) => {
        if (r.status === 'rejected') {
          failed++
          this.noteFailure(urls[i])
          log('social', `relay ${urls[i]} unreachable`, 'warn')
        } else this.failures.delete(urls[i])
      })
      if (failed === 0) break
    }
    const st = this.status()
    log('social', `connected to ${st.connected}/${st.total} relays`, st.connected ? 'info' : 'error')
    if (st.connected === 0) throw new Error('no relay reachable')
  }

  disconnect(): void {
    this.pool?.destroy()
    this.pool = null
  }

  resetFailures(): void {
    this.failures.clear()
  }

  status(): TransportStatus {
    const urls = this.active()
    const map = this.pool?.listConnectionStatus()
    let connected = 0
    for (const u of urls) if (map?.get(normalizeURL(u))) connected++
    return { connected, total: urls.length }
  }

  private noteFailure(url: string): void {
    this.failures.set(url, (this.failures.get(url) ?? 0) + 1)
  }

  /** Resolves once two relays accepted the event (or all answered). Throws when none did. */
  private async publishEvent(ev: Event): Promise<void> {
    const pool = this.requirePool()
    const relays = this.active()
    const attempts = pool.publish(relays, ev, { maxWait: PUBLISH_WAIT_MS })
    let ok = 0
    let done = 0
    await new Promise<void>((resolve) => {
      if (attempts.length === 0) return resolve()
      attempts.forEach((p, i) => {
        p.then(() => {
          ok++
          if (ok >= 2) resolve()
        })
          .catch((e) => {
            const msg = String((e as Error)?.message ?? e)
            if (REFUSED.test(msg)) {
              this.blocked.add(relays[i])
              log('social', `relay ${relays[i]} refused: ${msg.slice(0, 80)}`, 'warn')
            }
          })
          .finally(() => {
            if (++done === attempts.length) resolve()
          })
      })
    })
    if (ok === 0) throw new Error('no relay accepted the event')
  }

  private async sign(tpl: EventTemplate, signer: Signer, bits: number, worker: boolean): Promise<Event> {
    const unsigned = { ...tpl, pubkey: signer.pubkey }
    const mined = worker ? await minePowAsync(unsigned, bits) : minePow({ ...unsigned, tags: [...unsigned.tags] }, bits)
    return finalizeEvent({ kind: tpl.kind, content: tpl.content, tags: mined.tags, created_at: mined.created_at }, signer.sk)
  }

  async publishPresence(p: PresencePayload | null, signer: Signer = getSigner()): Promise<void> {
    const tpl = presenceTemplate(p, signer.nick, nowS(), p?.cc)
    // 8 bits is about 256 hashes: cheap enough for the main thread, and it also works while the page unloads.
    await this.publishEvent(await this.sign(tpl, signer, MIN_POW_PRESENCE, false))
  }

  subscribePresence(cb: (p: ListenerPresence) => void): Unsubscribe {
    const pool = this.requirePool()
    const sub = pool.subscribeMany(this.active(), { kinds: [KIND_PRESENCE], '#t': [APP_TAG], since: nowS() - PRESENCE_TTL_S }, {
      onevent: (ev) => {
        if (!verifyEvent(ev)) return
        const p = parsePresence(ev, nowS())
        if (p) cb(p)
      },
    })
    return () => sub.close()
  }

  async publishRoom(stationUuid: string, _stationUrl: string, text: string, cc?: string | null): Promise<void> {
    const signer = getSigner()
    const tpl = roomTemplate(stationUuid, text, signer.nick, nowS(), cc)
    await this.publishEvent(await this.sign(tpl, signer, POW_SEND, true))
  }

  subscribeRoom(stationUuid: string, _stationUrl: string, cb: (m: RoomMessage) => void): Unsubscribe {
    const pool = this.requirePool()
    const self = getSigner().pubkey
    const sub = pool.subscribeMany(this.active(), { kinds: [KIND_ROOM], '#I': [roomUrl(stationUuid)], limit: ROOM_HISTORY }, {
      onevent: (ev) => {
        if (!verifyEvent(ev)) return
        const m = parseRoom(ev, stationUuid, nowS())
        if (!m) return
        cb({
          id: m.id,
          stationUuid,
          pubkey: m.pubkey,
          label: personaLabel(m.pubkey, m.nick),
          text: m.text,
          at: m.at,
          pow: m.pow,
          mine: m.pubkey === self,
          cc: m.cc,
        })
      },
    })
    return () => sub.close()
  }
}

export function createNostrTransport(relays: () => string[]): SocialTransport {
  return new NostrTransport(relays)
}
