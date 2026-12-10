// Local QA lab: a small in-memory Nostr relay (NIP-01, NIP-11, NIP-40, replaceable/ephemeral kinds) on ws://127.0.0.1:7777.
// Run: bun scripts/lab-relay.ts   (env: LAB_RELAY_PORT, LAB_RELAY_LOG)
// Never publishes anywhere. State is lost when the process stops.
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { verifyEvent, type Event } from 'nostr-tools/pure'

export interface Filter {
  ids?: string[]
  authors?: string[]
  kinds?: number[]
  since?: number
  until?: number
  limit?: number
  [tag: `#${string}`]: string[] | undefined
}

// ---------- pure helpers (unit tested) ----------

const prefixMatch = (list: string[], value: string) => list.some((p) => value.startsWith(p))

/** NIP-01 filter match. `ids` and `authors` accept prefixes; `#x` filters match any listed tag value. */
export function matchFilter(f: Filter, ev: Event): boolean {
  if (f.ids && !prefixMatch(f.ids, ev.id)) return false
  if (f.authors && !prefixMatch(f.authors, ev.pubkey)) return false
  if (f.kinds && !f.kinds.includes(ev.kind)) return false
  if (f.since !== undefined && ev.created_at < f.since) return false
  if (f.until !== undefined && ev.created_at > f.until) return false
  for (const key of Object.keys(f)) {
    if (key[0] !== '#' || key.length < 2) continue
    const want = f[key as `#${string}`]
    if (!Array.isArray(want)) continue
    const name = key.slice(1)
    if (!ev.tags.some((t) => t[0] === name && t[1] !== undefined && want.includes(t[1]))) return false
  }
  return true
}

export const matchFilters = (fs: Filter[], ev: Event): boolean => fs.some((f) => matchFilter(f, ev))

export const isReplaceable = (k: number) => k === 0 || k === 3 || (k >= 10000 && k < 20000)
export const isEphemeral = (k: number) => k >= 20000 && k < 30000
export const isParameterized = (k: number) => k >= 30000 && k < 40000

/** Storage slot for replaceable kinds, or null for regular and ephemeral kinds. */
export function replaceKey(ev: Event): string | null {
  if (isReplaceable(ev.kind)) return `${ev.kind}:${ev.pubkey}`
  if (isParameterized(ev.kind)) return `${ev.kind}:${ev.pubkey}:${ev.tags.find((t) => t[0] === 'd')?.[1] ?? ''}`
  return null
}

/** NIP-01: the newer event wins; on a tie the lowest id wins. */
export const supersedes = (a: Event, b: Event): boolean => a.created_at > b.created_at || (a.created_at === b.created_at && a.id < b.id)

/** NIP-40 `expiration` tag, unix seconds, or null. */
export function expiresAt(ev: Event): number | null {
  const v = ev.tags.find((t) => t[0] === 'expiration')?.[1]
  const n = v === undefined ? NaN : Number(v)
  return Number.isFinite(n) ? n : null
}
export const isExpired = (ev: Event, nowS: number): boolean => {
  const e = expiresAt(ev)
  return e !== null && e <= nowS
}

/** Newest first, ties by id. Applies each filter's own `limit`, then merges and de-duplicates. */
export function query(events: Iterable<Event>, filters: Filter[], nowS: number): Event[] {
  const all = [...events].filter((e) => !isExpired(e, nowS))
  const out = new Map<string, Event>()
  for (const f of filters) {
    const hits = all.filter((e) => matchFilter(f, e)).sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
    for (const e of f.limit !== undefined && f.limit >= 0 ? hits.slice(0, f.limit) : hits) out.set(e.id, e)
  }
  return [...out.values()].sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
}

export type StoreResult = { ok: true; message: string; store: boolean } | { ok: false; message: string }

/** In-memory event store with replaceable and parameterised-replaceable slots. */
export class EventStore {
  private byId = new Map<string, Event>()
  private slots = new Map<string, string>()

  all(): Event[] {
    return [...this.byId.values()]
  }
  get size(): number {
    return this.byId.size
  }

  /** Validates dedupe, expiry and replacement. Signature is checked by the caller. */
  add(ev: Event, nowS: number): StoreResult {
    if (isExpired(ev, nowS)) return { ok: false, message: 'invalid: event expired' }
    if (isEphemeral(ev.kind)) return { ok: true, message: '', store: false }
    if (this.byId.has(ev.id)) return { ok: true, message: 'duplicate: already have this event', store: false }
    const key = replaceKey(ev)
    if (key) {
      const oldId = this.slots.get(key)
      const old = oldId ? this.byId.get(oldId) : undefined
      if (old) {
        if (!supersedes(ev, old)) return { ok: true, message: 'duplicate: a newer version is stored', store: false }
        this.byId.delete(old.id)
      }
      this.slots.set(key, ev.id)
    }
    this.byId.set(ev.id, ev)
    return { ok: true, message: '', store: true }
  }

  query(filters: Filter[], nowS: number): Event[] {
    return query(this.byId.values(), filters, nowS)
  }

  sweep(nowS: number): number {
    let n = 0
    for (const e of [...this.byId.values()]) {
      if (!isExpired(e, nowS)) continue
      this.byId.delete(e.id)
      const key = replaceKey(e)
      if (key && this.slots.get(key) === e.id) this.slots.delete(key)
      n++
    }
    return n
  }
}

const isFilter = (f: unknown): f is Filter => !!f && typeof f === 'object' && !Array.isArray(f)

// ---------- server ----------

export const RELAY_INFO = {
  name: 'monkale lab relay',
  description: 'Local in-memory relay for the monkale-fm QA lab. Not for production.',
  supported_nips: [1, 11, 40],
  software: 'monkale-lab-relay',
  version: '0.1.0',
  limitation: { max_message_length: 262144, max_subscriptions: 50, auth_required: false, payment_required: false },
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'accept, content-type',
  'access-control-allow-methods': 'GET, OPTIONS',
}

interface Sock {
  send(data: string): unknown
  data: { id: number; subs: Map<string, Filter[]> }
}

declare const Bun: { serve(opts: unknown): { port: number; upgrade(req: Request, o: unknown): boolean } }

export function startRelay(port = Number(process.env.LAB_RELAY_PORT ?? 7777), logFile = process.env.LAB_RELAY_LOG ?? '.lab/relay.log') {
  mkdirSync(dirname(logFile), { recursive: true })
  const log = (line: string) => {
    const s = `${new Date().toISOString()} ${line}\n`
    appendFileSync(logFile, s)
  }
  const store = new EventStore()
  const socks = new Set<Sock>()
  let nextId = 1
  const nowS = () => Math.floor(Date.now() / 1000)
  const send = (ws: Sock, msg: unknown[]) => ws.send(JSON.stringify(msg))
  const short = (s: string) => s.slice(0, 8)
  setInterval(() => {
    const n = store.sweep(nowS())
    if (n) log(`SWEEP dropped ${n} expired`)
  }, 15_000).unref?.()

  const onEvent = (ws: Sock, raw: unknown) => {
    const ev = raw as Event
    if (!ev || typeof ev !== 'object' || typeof ev.id !== 'string') return send(ws, ['OK', '', false, 'invalid: malformed event'])
    let valid = false
    try {
      valid = Array.isArray(ev.tags) && typeof ev.content === 'string' && verifyEvent(ev)
    } catch {
      valid = false
    }
    if (!valid) {
      log(`EVENT #${ws.data.id} ${short(ev.id)} kind=${ev.kind} REJECT bad signature`)
      return send(ws, ['OK', ev.id, false, 'invalid: bad event id or signature'])
    }
    const res = store.add(ev, nowS())
    if (!res.ok) {
      log(`EVENT #${ws.data.id} ${short(ev.id)} kind=${ev.kind} REJECT ${res.message}`)
      return send(ws, ['OK', ev.id, false, res.message])
    }
    const eph = isEphemeral(ev.kind)
    log(`EVENT #${ws.data.id} ${short(ev.id)} kind=${ev.kind} pub=${short(ev.pubkey)} tags=${JSON.stringify(ev.tags).slice(0, 120)} ${eph ? 'EPHEMERAL' : res.store ? 'STORED' : res.message}`)
    send(ws, ['OK', ev.id, true, res.message])
    if (res.store || eph) {
      for (const s of socks) for (const [sid, fs] of s.data.subs) if (matchFilters(fs, ev)) send(s, ['EVENT', sid, ev])
    }
  }

  const onReq = (ws: Sock, sid: unknown, filters: unknown[]) => {
    if (typeof sid !== 'string' || !sid || sid.length > 64) return send(ws, ['NOTICE', 'error: bad subscription id'])
    if (!filters.every(isFilter)) return send(ws, ['CLOSED', sid, 'invalid: bad filter'])
    if (!ws.data.subs.has(sid) && ws.data.subs.size >= RELAY_INFO.limitation.max_subscriptions) return send(ws, ['CLOSED', sid, 'rate-limited: too many subscriptions'])
    ws.data.subs.set(sid, filters)
    const hits = store.query(filters, nowS())
    log(`REQ #${ws.data.id} ${sid} filters=${JSON.stringify(filters).slice(0, 200)} -> ${hits.length}`)
    for (const e of hits) send(ws, ['EVENT', sid, e])
    send(ws, ['EOSE', sid])
  }

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port,
    fetch(req: Request, srv: { upgrade(r: Request, o: unknown): boolean }) {
      if (req.headers.get('upgrade')?.toLowerCase() === 'websocket') {
        if (srv.upgrade(req, { data: { id: nextId++, subs: new Map() } })) return undefined
        return new Response('upgrade failed', { status: 400 })
      }
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
      const accept = req.headers.get('accept') ?? ''
      const url = new URL(req.url)
      if (accept.includes('application/nostr+json')) {
        return new Response(JSON.stringify(RELAY_INFO), { headers: { ...CORS, 'content-type': 'application/nostr+json' } })
      }
      if (url.pathname === '/_events') return Response.json(store.all(), { headers: CORS })
      return new Response(`monkale lab relay: ${store.size} events, ${socks.size} connections\n`, { headers: { ...CORS, 'content-type': 'text/plain' } })
    },
    websocket: {
      maxPayloadLength: RELAY_INFO.limitation.max_message_length,
      open(ws: Sock) {
        socks.add(ws)
        log(`CONNECT #${ws.data.id}`)
      },
      message(ws: Sock, data: string | Uint8Array) {
        let msg: unknown
        try {
          msg = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
        } catch {
          return send(ws, ['NOTICE', 'error: invalid JSON'])
        }
        if (!Array.isArray(msg) || typeof msg[0] !== 'string') return send(ws, ['NOTICE', 'error: expected a JSON array'])
        switch (msg[0]) {
          case 'EVENT':
            return onEvent(ws, msg[1])
          case 'REQ':
            return onReq(ws, msg[1], msg.slice(2))
          case 'CLOSE':
            if (typeof msg[1] === 'string') ws.data.subs.delete(msg[1])
            return
          default:
            return send(ws, ['NOTICE', `error: unknown message type ${String(msg[0]).slice(0, 20)}`])
        }
      },
      close(ws: Sock) {
        socks.delete(ws)
        log(`CLOSE #${ws.data.id}`)
      },
    },
  })
  log(`LISTEN ws://127.0.0.1:${server.port}`)
  console.log(`lab relay on ws://127.0.0.1:${server.port} (log: ${logFile})`)
  return server
}

if (typeof Bun !== 'undefined' && (import.meta as { main?: boolean }).main) startRelay()
