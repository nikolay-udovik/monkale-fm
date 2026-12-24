// Social mode orchestration: consent, session lifecycle (connect, Presence, Room), derived views, mutes, Join.
// Costs nothing while Social mode is off: no sockets, no timers, only one idle effect.
import { computed, effect, signal, untracked } from '@preact/signals'
import {
  account,
  favorites,
  history,
  listeners,
  mutes,
  nowPlaying,
  queue,
  results,
  roomMessages,
  setStatus,
  settings,
  socialState,
} from '../core/store'
import { readJSON, writeJSON } from '../core/persist'
import { log } from '../core/log'
import type { ListenerPresence, RoomMessage, Station } from '../core/types'
import { stationsByUuid } from '../api'
import { playStation } from '../audio'
import type { PresenceEvent, Signer, SocialTransport, Unsubscribe } from './transport'
import { getSigner } from './account'
import { cleanText } from './labels'
import { myCountry } from './country'
import { askConfirm, consentRequest } from './modals'
import { newPersona } from './account'
import { filterView, isHidden, prepareOutgoing, RoomIngest, SendLimiter, type ViewContext } from './moderation'
import { HEARTBEAT_MS, isPublicStation, roomUrl } from './nostr-events'
import { isFramed, onSharedGateway } from '../core/origin'
import { createNostrTransport } from './nostr'
import { ACTIVE_RELAYS } from './relays'
import { labConfig } from '../core/lab'
import { LISTENING_STATES, applyPresence, isLive, livePresence, pruneExpired } from './presence'

export const CONSENT_KEY = 'mr:v1:social-consent'
const MAX_MESSAGES = 300
const TICK_MS = 15_000
/** Reconnect waits after a failed round: from one tick, doubling, up to 5 minutes. */
const RETRY_MIN_MS = TICK_MS
const RETRY_MAX_MS = 5 * 60_000
const ANNOUNCE_DEBOUNCE_MS = 1200
const REFRESH_MS = 2 * 60_000

// ---------- exported view state ----------

export interface RoomStats {
  /** Messages hidden by mutes or auto-mute. */
  muted: number
  /** Messages dropped by the receive filter (too little PoW, too long, duplicates). */
  dropped: number
}

export const roomStats = signal<RoomStats>({ muted: 0, dropped: 0 })
/** When Presence last arrived or was (re)subscribed (ms since the epoch), 0 before the first time or while Social mode is off. */
export const presenceSyncedAt = signal(0)
/** The Station whose Room is open, or null. */
export const roomStation = signal<{ uuid: string; name: string } | null>(null)

/** The Station whose Room is peeked from Discover → Live, or null. Nothing is published by peeking. */
export const peekStation = signal<{ uuid: string; name: string } | null>(null)
const peekMessages = signal<RoomMessage[]>([])
const peekStats = signal<RoomStats>({ muted: 0, dropped: 0 })

/** The messages of a Station's Room: the playing Room, or the peeked one (the playing Room serves both when they are the same Station). */
export function roomMessagesFor(uuid: string | undefined): readonly RoomMessage[] {
  if (!uuid) return []
  if (roomStation.value?.uuid === uuid) return roomMessages.value
  if (peekStation.value?.uuid === uuid) return peekMessages.value
  return []
}

export function roomStatsFor(uuid: string | undefined): RoomStats {
  if (uuid && roomStation.value?.uuid !== uuid && peekStation.value?.uuid === uuid) return peekStats.value
  return roomStats.value
}

// ---------- unread (peeked Rooms) ----------

/** Per Station: the second up to which its chat counts as read. Set when a Room is first peeked, and while its chat is on screen. */
const chatReadAt = signal<Record<string, number>>({})

/** Messages from others newer than `readAt`. Pure. */
export function unreadCount(msgs: readonly RoomMessage[], readAt: number): number {
  let n = 0
  for (const m of msgs) if (!m.mine && !m.system && m.at > readAt) n++
  return n
}

/** Mark a Station's chat as read now. */
export function markChatRead(uuid: string): void {
  const newest = untracked(() => roomMessagesFor(uuid).reduce((t, m) => Math.max(t, m.at), 0))
  chatReadAt.value = { ...chatReadAt.peek(), [uuid]: Math.max(nowS(), newest) }
}

/** Unread messages in a Station's chat since you last looked at it (0 for a Station never peeked). */
export function chatUnread(uuid: string | undefined): number {
  if (!uuid) return 0
  const at = chatReadAt.value[uuid]
  return at === undefined ? 0 : unreadCount(roomMessagesFor(uuid), at)
}

// ---------- session ----------

interface Session {
  t: SocialTransport
  signer: Signer
  unsubPresence: Unsubscribe | null
  unsubRoom: Unsubscribe | null
  disposers: (() => void)[]
  timers: ReturnType<typeof setInterval>[]
  announced: boolean
  connectedBefore: number
  /** No relay connected: when the next reconnect may start (ms), how long the one after waits, and the try count. */
  retryAt: number
  retryMs: number
  retries: number
  /** A reconnect round is running. */
  reconnecting: boolean
}

let current: Session | null = null
let generation = 0
let chain: Promise<unknown> = Promise.resolve()
const serial = (fn: () => Promise<void>): Promise<void> => {
  const p = chain.then(fn, fn) as Promise<void>
  chain = p
  return p
}

type Arrived = RoomMessage & { seq: number }
/** Monotonic counter assigned on receive: the tie-break for events that share a `created_at` second. */
let arrivalSeq = 0

/** One Room's raw data: what arrived, the receive pipeline and the drop count. */
interface RoomBuf {
  uuid: string
  msgs: Arrived[]
  ids: Set<string>
  ingest: RoomIngest
  dropped: number
  /** Seconds: when this Room was opened. Messages older than that are backlog, never announced as new. */
  since: number
}
const rawPresence = new Map<string, PresenceEvent>()
/** The label of the message being ingested, for the auto-mute log line. */
let ingestLabel = ''
const onAutoMute = () => {
  log('social', `auto-muted ${ingestLabel} for 30 min (flood)`, 'warn')
  scheduleFlush()
}
const ingest = new RoomIngest(onAutoMute)
/** The playing Station's Room. */
const play: RoomBuf = { uuid: '', msgs: [], ids: new Set(), ingest, dropped: 0, since: 0 }
/** The "peek" Room: a Station chosen in Discover → Live. It shares the mutes, the auto-mutes and the receive rules. */
const peek: RoomBuf = { uuid: '', msgs: [], ids: new Set(), ingest: new RoomIngest(onAutoMute, ingest.auto), dropped: 0, since: 0 }
let peekWanted: { uuid: string; name: string } | null = null
let peekUnsub: Unsubscribe | null = null
const limiter = new SendLimiter()
let announceTimer: ReturnType<typeof setTimeout> | undefined
let flushTimer: ReturnType<typeof setTimeout> | undefined

const nowS = () => Math.floor(Date.now() / 1000)
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function viewContext(nowMs = Date.now()): ViewContext {
  return {
    muted: new Set(mutes.peek()),
    autoMuted: (pk) => ingest.auto.isHidden(pk, nowMs),
    self: account.peek()?.pubkey,
  }
}

/** Rebuild `listeners` and `roomMessages` from the raw data: applies mutes and auto-mutes. */
function flushViews(): void {
  const now = nowS()
  const nowMs = Date.now()
  const ctx = viewContext(nowMs)
  const msgs = filterView(play.msgs, ctx)
  roomMessages.value = msgs.shown
  const next: RoomStats = { muted: msgs.muted, dropped: play.dropped }
  const cur = roomStats.peek()
  if (cur.muted !== next.muted || cur.dropped !== next.dropped) roomStats.value = next
  if (peek.uuid) {
    const pm = filterView(peek.msgs, ctx)
    peekMessages.value = pm.shown
    const pn: RoomStats = { muted: pm.muted, dropped: peek.dropped }
    const pc = peekStats.peek()
    if (pc.muted !== pn.muted || pc.dropped !== pn.dropped) peekStats.value = pn
  }

  const live = livePresence(rawPresence, now).map(
    (p): ListenerPresence => ({ pubkey: p.pubkey, label: p.label, stationUuid: p.stationUuid, stationName: p.stationName, stationUrl: p.stationUrl, at: p.at, expiresAt: p.expiresAt, cc: p.cc }),
  )
  listeners.value = filterView(live, ctx).shown
}

function scheduleFlush(): void {
  if (flushTimer || !current) return
  flushTimer = setTimeout(() => {
    flushTimer = undefined
    if (current) flushViews()
  }, 100)
}

function setConn(s: Session): void {
  const st = s.t.status()
  const conn = st.connected === 0 ? 'error' : st.connected < Math.min(2, st.total) ? 'degraded' : 'online'
  const cur = socialState.peek()
  if (cur.conn !== conn || cur.connected !== st.connected || cur.total !== st.total) {
    socialState.value = { conn, connected: st.connected, total: st.total, error: conn === 'error' ? 'no relay reachable' : undefined }
  }
}

// ---------- Presence and Room handlers ----------

function onPresence(p: ListenerPresence): void {
  if (!current) return
  presenceSyncedAt.value = Date.now()
  const e = p as PresenceEvent
  const prev = rawPresence.get(e.pubkey)
  if (!applyPresence(rawPresence, e)) return
  if (isJoin(e, prev, nowS())) addJoin(e)
  scheduleFlush()
}

/** Someone joined (started playing) a Station: for "→ Name joined" and the join notification. */
export interface RoomJoin {
  pubkey: string
  label: string
  station: { uuid: string; name: string }
}
const joinListeners = new Set<(j: RoomJoin) => void>()

/** Subscribe to joins of the playing Station's Room (for notifications). Nothing arrives while Social mode is off. */
export function onRoomJoin(cb: (j: RoomJoin) => void): () => void {
  joinListeners.add(cb)
  return () => void joinListeners.delete(cb)
}

/**
 * A fresh Presence on the playing Station from someone who was not there: not you, not muted, announced after the Room opened
 * (the ones already there when you came are not news), and before it not live on this Station.
 */
function isJoin(e: PresenceEvent, prev: PresenceEvent | undefined, now: number): boolean {
  if (!play.uuid || e.stationUuid !== play.uuid || e.left || !isLive(e, now) || e.at < play.since) return false
  if (e.pubkey === account.peek()?.pubkey || isHidden(e.pubkey, viewContext())) return false
  return !prev || prev.left || prev.stationUuid !== e.stationUuid || !isLive(prev, now)
}

/** Put "→ Name joined" in the playing Room's log and tell the join listeners. */
function addJoin(e: PresenceEvent): void {
  const id = `join:${e.id}`
  if (play.ids.has(id)) return
  play.ids.add(id)
  const at = Math.min(e.at, nowS())
  const entry: Arrived = { id, stationUuid: play.uuid, pubkey: e.pubkey, label: e.label, text: '', at, pow: 0, mine: false, cc: e.cc, system: 'join', seq: ++arrivalSeq }
  let i = play.msgs.length
  while (i > 0 && play.msgs[i - 1].at > entry.at) i--
  play.msgs.splice(i, 0, entry)
  if (play.msgs.length > MAX_MESSAGES) for (const g of play.msgs.splice(0, play.msgs.length - MAX_MESSAGES)) play.ids.delete(g.id)
  const station = roomStation.peek()
  const join: RoomJoin = { pubkey: e.pubkey, label: e.label, station: { uuid: play.uuid, name: station?.name ?? e.stationName ?? '' } }
  for (const cb of [...joinListeners]) {
    try {
      cb(join)
    } catch (err) {
      log('social', `join listener failed: ${String(err)}`, 'warn')
    }
  }
}

/** A new message from someone else in an open Room (playing or peeked), after the receive filter, mutes and the backlog check. */
export interface RoomArrival {
  message: RoomMessage
  station: { uuid: string; name: string }
}
const arrivalListeners = new Set<(a: RoomArrival) => void>()

/** Subscribe to fresh Room messages (for notifications). Nothing arrives while Social mode is off. */
export function onRoomArrival(cb: (a: RoomArrival) => void): () => void {
  arrivalListeners.add(cb)
  return () => void arrivalListeners.delete(cb)
}

function announceArrival(buf: RoomBuf, msg: RoomMessage, verdict: string, nowMs: number): void {
  if (arrivalListeners.size === 0 || verdict !== 'ok' || msg.mine || msg.at < buf.since) return
  if (msg.pubkey === account.peek()?.pubkey || isHidden(msg.pubkey, viewContext(nowMs))) return
  const station = buf === play ? roomStation.peek() : peekStation.peek()
  const arrival: RoomArrival = { message: msg, station: { uuid: buf.uuid, name: station?.name ?? '' } }
  for (const cb of [...arrivalListeners]) {
    try {
      cb(arrival)
    } catch (e) {
      log('social', `arrival listener failed: ${String(e)}`, 'warn')
    }
  }
}

function acceptRoomMessage(buf: RoomBuf, m: RoomMessage): void {
  const s = current
  if (!s || !buf.uuid || m.stationUuid !== buf.uuid || buf.ids.has(m.id)) return
  const nowMs = Date.now()
  ingestLabel = m.label
  const verdict = buf.ingest.check({ text: m.text, pow: m.pow, at: m.at, pubkey: m.pubkey, mine: m.mine }, nowMs)
  buf.ids.add(m.id)
  // Auto-muted messages are kept: the view hides them, so a later trip hides the earlier ones too.
  if (verdict !== 'ok' && verdict !== 'auto-muted') {
    buf.dropped++
    return scheduleFlush()
  }
  const msg: RoomMessage = { ...m, text: cleanText(m.text), at: Math.min(m.at, Math.floor(nowMs / 1000)) }
  // Keep (at, arrival) order: messages of the same second stay in the order they arrived.
  const entry: Arrived = { ...msg, seq: ++arrivalSeq }
  let i = buf.msgs.length
  while (i > 0 && buf.msgs[i - 1].at > entry.at) i--
  buf.msgs.splice(i, 0, entry)
  if (buf.msgs.length > MAX_MESSAGES) {
    const gone = buf.msgs.splice(0, buf.msgs.length - MAX_MESSAGES)
    for (const g of gone) buf.ids.delete(g.id)
  }
  announceArrival(buf, msg, verdict, nowMs)
  scheduleFlush()
}

const onRoomMessage = (m: RoomMessage) => acceptRoomMessage(play, m)
const onPeekMessage = (m: RoomMessage) => acceptRoomMessage(peek, m)

function openRoom(s: Session, uuid: string, name: string): void {
  s.unsubRoom?.()
  s.unsubRoom = null
  play.msgs = []
  play.ids = new Set()
  play.ingest.clear()
  play.dropped = 0
  play.uuid = uuid
  play.since = nowS()
  roomMessages.value = []
  roomStats.value = { muted: 0, dropped: 0 }
  roomStation.value = uuid ? { uuid, name } : null
  if (uuid) {
    try {
      s.unsubRoom = s.t.subscribeRoom(uuid, roomUrl(uuid), onRoomMessage)
    } catch (e) {
      log('social', `room subscribe failed: ${String(e)}`, 'warn')
    }
  }
  syncPeek(s)
}

/**
 * Open or close the peek subscription to match `peekWanted`. When the wanted Station is the playing one, the playing
 * Room serves it and no second subscription is made.
 */
function syncPeek(s: Session | null, keepHistory = false): void {
  const want = peekWanted && isPublicStation(peekWanted.uuid) ? peekWanted : null
  const uuid = s && want && want.uuid !== play.uuid ? want.uuid : ''
  if (uuid && uuid === peek.uuid && peekUnsub && !keepHistory) return
  peekUnsub?.()
  peekUnsub = null
  if (uuid !== peek.uuid || !keepHistory) {
    peek.msgs = []
    peek.ids = new Set()
    peek.ingest.dup.clear()
    peek.dropped = 0
    peekMessages.value = []
    peekStats.value = { muted: 0, dropped: 0 }
    peek.since = nowS()
  }
  peek.uuid = uuid
  if (uuid && chatReadAt.peek()[uuid] === undefined) markChatRead(uuid)
  if (uuid && s) {
    try {
      peekUnsub = s.t.subscribeRoom(uuid, roomUrl(uuid), onPeekMessage)
    } catch (e) {
      log('social', `room peek failed: ${String(e)}`, 'warn')
    }
  }
}

/**
 * Subscribe to a Station's Room without playing it (Discover → Live), or stop with `null`. Alongside the playing
 * Station's Room. Nothing is published: no Presence, and no message unless you post one.
 */
export function peekRoom(stationUuid: string | null, name = ''): void {
  const next = stationUuid && isPublicStation(stationUuid) ? { uuid: stationUuid, name } : null
  if (next?.uuid === peekWanted?.uuid) {
    if (next && next.name !== peekWanted?.name) peekStation.value = peekWanted = next
    return
  }
  peekWanted = next
  peekStation.value = next
  if (next && chatReadAt.peek()[next.uuid] === undefined) markChatRead(next.uuid) // only what arrives from now on is unread
  syncPeek(current)
}

function subscribePresence(s: Session): void {
  s.unsubPresence?.()
  presenceSyncedAt.value = Date.now()
  try {
    s.unsubPresence = s.t.subscribePresence(onPresence)
  } catch (e) {
    log('social', `presence subscribe failed: ${String(e)}`, 'warn')
  }
}

function resubscribe(s: Session): void {
  subscribePresence(s)
  resubscribeRooms(s)
}

function resubscribeRooms(s: Session): void {
  if (play.uuid) openRoomKeepHistory(s)
  if (peek.uuid) syncPeek(s, true)
}

/**
 * Refresh Discover → Live: close the Presence subscription and open it again (it asks the relays for the last 15
 * minutes), on every relay. A relay that is down gets a reconnect first. False while Social mode is off.
 */
export function refreshPresence(): boolean {
  const s = current
  if (!s) return false
  subscribePresence(s)
  const st = s.t.status()
  if (st.connected < st.total) {
    void s.t
      .connect()
      .then(() => current === s && subscribePresence(s))
      .catch(() => {})
      .finally(() => current === s && setConn(s))
  }
  setConn(s)
  flushViews()
  return true
}

/**
 * Reconnect when no relay is connected, at most once per wait; a failed round doubles the wait (RETRY_MIN_MS..RETRY_MAX_MS)
 * and a connected one resets it. `now` skips the wait and forgets the failed relays: the network is back, or the machine woke up.
 */
function reconnect(s: Session, now = false): void {
  if (s.reconnecting || s.t.status().connected > 0) return
  const t = Date.now()
  if (now) {
    s.t.resetFailures?.()
    s.retryMs = RETRY_MIN_MS
  } else if (t < s.retryAt) return
  s.retries++
  s.retryAt = t + s.retryMs
  log('social', `no relay connected: reconnecting (try ${s.retries}${now ? ', back online' : ''})`, 'warn')
  s.reconnecting = true
  void s.t.connect().then(
    () => {
      s.reconnecting = false
      if (current !== s) return
      s.retries = 0
      s.retryMs = RETRY_MIN_MS
      s.retryAt = 0
      setConn(s)
    },
    () => {
      s.reconnecting = false
      if (current !== s) return
      s.retryMs = Math.min(RETRY_MAX_MS, s.retryMs * 2)
      s.retryAt = Date.now() + s.retryMs
      setConn(s)
    },
  )
}

const onBackOnline = () => {
  if (current) reconnect(current, true)
  void refreshPresence()
}
const onVisible = () => {
  if (document.visibilityState !== 'visible') return
  if (current) reconnect(current, true)
  void refreshPresence()
}

/** Re-open the Room subscription without clearing what is already shown (ids dedupe the repeats). */
function openRoomKeepHistory(s: Session): void {
  s.unsubRoom?.()
  try {
    s.unsubRoom = s.t.subscribeRoom(play.uuid, roomUrl(play.uuid), onRoomMessage)
  } catch {
    s.unsubRoom = null
  }
}

// ---------- announcing ----------

function listeningStation(): Station | null {
  const np = nowPlaying.peek()
  return np.station && LISTENING_STATES.has(np.state) ? np.station : null
}

function scheduleAnnounce(immediate = false): void {
  clearTimeout(announceTimer)
  announceTimer = setTimeout(() => void announceNow(), immediate ? 0 : ANNOUNCE_DEBOUNCE_MS)
}

async function announceNow(): Promise<void> {
  const s = current
  if (!s) return
  const listening = listeningStation()
  // Stations without a Radio Browser uuid (imported from M3U, PLS or a link) may be private: never announced.
  const st = listening && isPublicStation(listening.uuid) ? listening : null
  try {
    if (st) {
      await s.t.publishPresence({ stationUuid: st.uuid, stationName: st.name, stationUrl: st.url, cc: myCountry.peek() }, s.signer)
      s.announced = true
    } else if (s.announced) {
      await s.t.publishPresence(null, s.signer)
      s.announced = false
    }
  } catch (e) {
    log('social', `presence not sent: ${String((e as Error)?.message ?? e)}`, 'warn')
  }
}

// ---------- lifecycle ----------

function onPageHide(): void {
  const s = current
  if (s?.announced) void s.t.publishPresence(null, s.signer).catch(() => {})
}

async function startSession(): Promise<void> {
  const gen = ++generation
  const signer = getSigner()
  const relayUrls = () => labConfig?.relays ?? settings.peek().relays
  const t = createNostrTransport(relayUrls)
  const s: Session = {
    t,
    signer,
    unsubPresence: null,
    unsubRoom: null,
    disposers: [],
    timers: [],
    announced: false,
    connectedBefore: 0,
    retryAt: 0,
    retryMs: RETRY_MIN_MS,
    retries: 0,
    reconnecting: false,
  }
  current = s
  socialState.value = { conn: 'connecting', connected: 0, total: Math.min(ACTIVE_RELAYS, relayUrls().length) }
  log('social', `Social mode on as ${account.peek()?.label ?? 'an Account'}`)

  try {
    await t.connect()
  } catch (e) {
    if (gen !== generation) return
    socialState.value = { conn: 'error', connected: 0, total: socialState.peek().total, error: String((e as Error)?.message ?? e) }
    setStatus('Social mode: no relay reachable, retrying', 'warn')
  }
  if (gen !== generation) return
  setConn(s)

  subscribePresence(s)
  syncPeek(s)

  const playingKey = computed(() => {
    const np = nowPlaying.value
    return np.station && LISTENING_STATES.has(np.state) ? np.station.uuid : ''
  })
  const roomKey = computed(() => {
    const uuid = nowPlaying.value.station?.uuid ?? ''
    return isPublicStation(uuid) ? uuid : ''
  })
  s.disposers.push(
    effect(() => {
      void playingKey.value
      untracked(() => scheduleAnnounce())
    }),
    effect(() => {
      const uuid = roomKey.value
      untracked(() => {
        if (uuid !== play.uuid) openRoom(s, uuid, nowPlaying.peek().station?.name ?? '')
      })
    }),
    effect(() => {
      void myCountry.value
      untracked(() => scheduleAnnounce())
    }),
    effect(() => {
      void mutes.value
      void account.value
      untracked(scheduleFlush)
    }),
  )

  s.timers.push(
    setInterval(() => {
      pruneExpired(rawPresence, nowS())
      const st = t.status()
      if (st.connected === 0) reconnect(s)
      else if (s.connectedBefore === 0) resubscribe(s)
      s.connectedBefore = st.connected
      setConn(s)
      flushViews()
    }, TICK_MS),
    setInterval(() => {
      if (listeningStation()) scheduleAnnounce(true)
      resubscribeRooms(s)
    }, HEARTBEAT_MS),
    // Presence is asked for again every 2 minutes (a hidden tab waits for `visibilitychange`).
    setInterval(() => {
      if (document.visibilityState !== 'hidden') refreshPresence()
    }, REFRESH_MS),
  )
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('online', onBackOnline)
  document.addEventListener('visibilitychange', onVisible)
  s.connectedBefore = t.status().connected
  flushViews()
}

async function stopSession(): Promise<void> {
  const s = current
  if (!s) return
  current = null
  generation++
  clearTimeout(announceTimer)
  announceTimer = undefined
  clearTimeout(flushTimer)
  flushTimer = undefined
  window.removeEventListener('pagehide', onPageHide)
  window.removeEventListener('online', onBackOnline)
  document.removeEventListener('visibilitychange', onVisible)
  for (const d of s.disposers) d()
  for (const t of s.timers) clearInterval(t)
  s.unsubPresence?.()
  s.unsubRoom?.()
  peekUnsub?.()
  peekUnsub = null
  if (s.announced) {
    try {
      await Promise.race([s.t.publishPresence(null, s.signer), sleep(1500)])
    } catch {
      /* best effort: the Presence expires in 15 minutes anyway */
    }
  }
  s.t.disconnect()
  rawPresence.clear()
  play.msgs = []
  play.ids = new Set()
  ingest.clear()
  play.uuid = ''
  play.dropped = 0
  peek.msgs = []
  peek.ids = new Set()
  peek.dropped = 0
  peek.uuid = ''
  roomStation.value = null
  roomStats.value = { muted: 0, dropped: 0 }
  peekStats.value = { muted: 0, dropped: 0 }
  peekMessages.value = []
  chatReadAt.value = {}
  listeners.value = []
  presenceSyncedAt.value = 0
  roomMessages.value = []
  socialState.value = { conn: 'off', connected: 0, total: 0 }
  log('social', 'Social mode off')
}

function restartSession(): Promise<void> {
  return serial(async () => {
    await stopSession()
    if (settings.peek().socialEnabled) await startSession()
  })
}

let inited = false

/** Boot hook: when Social mode is on, keep Presence and the Room in sync with playback. */
export function initSocial(): void {
  if (inited) return
  inited = true
  let key = ''
  effect(() => {
    const s = settings.value
    let next = s.socialEnabled ? `on|${s.relays.join(',')}` : 'off'
    // Nothing connects without a stored consent, however the setting got turned on (an import, a copied state).
    // On a shared gateway path or inside a frame it never connects at all.
    const blocked = s.socialEnabled && socialBlockedReason() !== null
    const unconsented = s.socialEnabled && !blocked && !hasConsent()
    if (blocked || unconsented) {
      next = 'off'
      untracked(() => {
        settings.value = { ...settings.peek(), socialEnabled: false }
        log('social', blocked ? 'Social mode switched off: not available here' : 'Social mode switched off: no stored consent', 'warn')
        if (unconsented) setStatus('Social mode was on without your consent: switched off. Turn it on again to read what is shared', 'warn')
      })
    }
    untracked(() => {
      if (next === key) return
      key = next
      void (next === 'off' ? serial(stopSession) : restartSession())
    })
  })
  effect(() => {
    const a = account.value
    untracked(() => {
      if (!current || !a) return
      if (a.pubkey !== current.signer.pubkey) return void restartSession()
      // A new name (same key): the session signs with the new one from now on, and says so at once, so the others see it
      // without waiting for the next Presence refresh (the session had kept the name it started with).
      if ((a.nick ?? '') !== (current.signer.nick ?? '')) {
        current.signer = getSigner()
        if (current.announced) scheduleAnnounce(true)
      }
    })
  })
}

// ---------- consent ----------

interface Consent {
  v: 1
  at: number
}

/** True once the Listener has accepted the consent dialog on this browser. */
export function hasConsent(): boolean {
  const c = readJSON<Consent | null>(CONSENT_KEY, null)
  return !!c && typeof c === 'object' && typeof c.at === 'number' && c.at > 0
}

/** Stores the Listener's consent (the consent dialog's "Turn on", or the welcome page's Social mode toggle plus "I agree"). */
export function recordConsent(): void {
  writeJSON(CONSENT_KEY, { v: 1, at: Date.now() } satisfies Consent)
}

/** Why Social mode cannot be turned on here, or null when it can. */
export function socialBlockedReason(): string | null {
  if (onSharedGateway()) return 'Social mode is off on a shared gateway path: other sites on it could read your Account key. Open the subdomain link instead'
  if (isFramed()) return 'Social mode is off inside a frame. Open MonkaleFM in its own tab'
  return null
}

let pendingConsent: Promise<boolean> | null = null

function askConsent(): Promise<boolean> {
  pendingConsent ??= new Promise<boolean>((resolve) => {
    consentRequest.value = {
      resolve: (ok) => {
        consentRequest.value = null
        pendingConsent = null
        resolve(ok)
      },
    }
  })
  return pendingConsent
}

/** Asks for consent the first time it is turned on. */
export async function setSocialEnabled(on: boolean): Promise<void> {
  if (!on) {
    if (settings.peek().socialEnabled) settings.value = { ...settings.peek(), socialEnabled: false }
    return
  }
  if (settings.peek().socialEnabled) return
  const blocked = socialBlockedReason()
  if (blocked) {
    setStatus(blocked, 'warn')
    return
  }
  const next = settings.peek()
  if (!hasConsent()) {
    if (!(await askConsent())) {
      setStatus('Social mode stays off', 'info')
      return
    }
    recordConsent()
  }
  settings.value = { ...next, socialEnabled: true }
}

// ---------- sending, muting, Join ----------

/**
 * Send a message to a Station Room (proof of work first, 1 message per 2 s): the playing Station's, or `uuid` when it
 * is the peeked one.
 */
export async function sendRoomMessage(text: string, uuid?: string): Promise<boolean> {
  const s = current
  const target = uuid ?? play.uuid
  // Only the Room of the Station you are listening to takes your messages: a peeked Room (Discover's Live chat) is read-only.
  const np = nowPlaying.peek()
  const joined = !!target && target === play.uuid && np.station?.uuid === target && LISTENING_STATES.has(np.state)
  if (!s || !joined) {
    setStatus(target && target === peek.uuid ? 'join this Station to write in its Room' : 'play a Station to open its Room', 'warn')
    return false
  }
  const out = prepareOutgoing(text)
  if (!out.ok) {
    setStatus(out.error, 'warn')
    return false
  }
  const wait = limiter.waitMs(Date.now())
  if (wait > 0) {
    setStatus(`slow down: wait ${(wait / 1000).toFixed(1)} s`, 'warn')
    return false
  }
  limiter.mark(Date.now())
  try {
    await s.t.publishRoom(target, '', out.text, myCountry.peek())
    return true
  } catch (e) {
    setStatus(`message not sent: ${String((e as Error)?.message ?? e)}`, 'error')
    return false
  }
}

/** Hide a pubkey's messages and Presence. Persisted in `mutes`. */
export function mutePubkey(pubkey: string): void {
  if (!/^[0-9a-f]{64}$/.test(pubkey) || pubkey === account.peek()?.pubkey) return
  if (!mutes.peek().includes(pubkey)) mutes.value = [...mutes.peek(), pubkey]
}

export function unmutePubkey(pubkey: string): void {
  if (mutes.peek().includes(pubkey)) mutes.value = mutes.peek().filter((m) => m !== pubkey)
}

function cachedStation(uuid: string): Station | undefined {
  const np = nowPlaying.peek().station
  if (np?.uuid === uuid) return np
  return (
    results.peek().find((s) => s.uuid === uuid) ??
    favorites.peek().find((f) => f.station.uuid === uuid)?.station ??
    history.peek().find((h) => h.station.uuid === uuid)?.station ??
    queue.peek().list.find((s) => s.uuid === uuid)
  )
}

/** Join: tune to a Station by uuid (fetched from Radio Browser when not cached). */
export async function joinStation(uuid: string, name = ''): Promise<boolean> {
  try {
    let st = cachedStation(uuid)
    if (!st) {
      setStatus(`finding ${name || 'Station'}…`, 'info')
      st = (await stationsByUuid([uuid]))[0]
    }
    if (!st) {
      setStatus(`${name || 'that Station'} is no longer listed in Radio Browser`, 'warn')
      return false
    }
    await playStation(st, { source: 'social', list: [st], index: 0 })
    return true
  } catch (e) {
    setStatus(`could not Join: ${String((e as Error)?.message ?? e)}`, 'error')
    return false
  }
}

/** "New Persona": confirm, then replace the Account key. Nothing is published, so nothing links the old Persona to the new one. */
export async function requestNewPersona(): Promise<boolean> {
  if (onSharedGateway()) {
    setStatus('There is no Account on a shared gateway path: open the subdomain link', 'warn')
    return false
  }
  const ok = await askConfirm({
    title: 'Start over as a new Persona?',
    body: [
      'Your old name and avatar are gone for good, unless you exported the Account key.',
      'A fresh key is made here. Nothing is published that links the old Persona to the new one. What the old Persona already said stays public under its old name.',
    ],
    yes: 'New Persona',
  })
  if (!ok) return false
  if (!newPersona()) return false
  setStatus(`you are now ${account.peek()?.label ?? 'a new Persona'}`, 'ok')
  log('social', 'new Persona')
  return true
}
