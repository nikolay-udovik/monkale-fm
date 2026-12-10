// Moderation: pure and tested. Spec §11, the layered defence.
//  1. cost to send (one NIP-13 level, 16 bits, for every message; 1 message / 2 s, 280 characters)
//  2. receive filter (min PoW, length, duplicates)
//  3. auto-mute (flood or repeats: hidden locally for 30 minutes)
//  4. manual mutes (the `mutes` signal)
// A shared moderator list is deliberately not built (owner decision). It would slot in as one more
// reason in `isHidden` below, fed by a set of pubkeys.
import { charLength, cleanText } from './labels'

export const MAX_TEXT = 280
/** Raw content longer than this is dropped before any other work. */
export const MAX_RAW_CONTENT = 2000
export const MIN_POW_ROOM = 12
export const MIN_POW_PRESENCE = 8
/** Proof of work every chat message is mined to. */
export const POW_SEND = 16
export const DUP_WINDOW_S = 600
export const FLOOD_MESSAGES = 6
export const FLOOD_WINDOW_S = 60
export const IDENTICAL_MESSAGES = 3
export const AUTO_MUTE_S = 30 * 60
export const SEND_INTERVAL_MS = 2000
export const FUTURE_SLACK_S = 60

// ---------- send side ----------

export type OutgoingResult = { ok: true; text: string } | { ok: false; error: string }

/** Clean and check a message before mining and sending it. */
export function prepareOutgoing(raw: string): OutgoingResult {
  const text = cleanText(raw)
  if (!text) return { ok: false, error: 'nothing to send' }
  const n = charLength(text)
  if (n > MAX_TEXT) return { ok: false, error: `message too long (${n}/${MAX_TEXT})` }
  // Receivers drop raw content over MAX_RAW_CONTENT: a run of long emoji sequences must not get past that.
  if (text.length > MAX_RAW_CONTENT) return { ok: false, error: 'message too long' }
  return { ok: true, text }
}

/** At most one message per 2 s. */
export class SendLimiter {
  private last = -Infinity
  constructor(private readonly intervalMs = SEND_INTERVAL_MS) {}
  /** 0 when sending is allowed, else the ms to wait. */
  waitMs(nowMs: number): number {
    return Math.max(0, this.last + this.intervalMs - nowMs)
  }
  mark(nowMs: number): void {
    this.last = nowMs
  }
}

// ---------- receive filter ----------

export type DropReason = 'empty' | 'long' | 'pow' | 'future'

export interface IncomingFacts {
  text: string
  /** Effective proof of work: min(actual leading zero bits, committed target). */
  pow: number
  /** Seconds since epoch (the sender's `created_at`). */
  at: number
}

/** Receive filter: why a message must be dropped, or null. */
export function checkReceive(m: IncomingFacts, nowS: number, minPow = MIN_POW_ROOM): DropReason | null {
  if (m.text.length > MAX_RAW_CONTENT) return 'long'
  const text = cleanText(m.text)
  if (!text) return 'empty'
  if (charLength(text) > MAX_TEXT) return 'long'
  if (m.pow < minPow) return 'pow'
  if (m.at > nowS + FUTURE_SLACK_S) return 'future'
  return null
}

// ---------- duplicates and auto-mute ----------

/** Exact repeats (same pubkey, same text) inside the duplicate window. */
export class DupFilter {
  private seen = new Map<string, number>()
  /** True when this is a repeat. Records the message otherwise. */
  isDuplicate(pubkey: string, text: string, nowMs: number): boolean {
    this.sweep(nowMs)
    const key = `${pubkey}:${text}`
    const at = this.seen.get(key)
    if (at !== undefined && nowMs - at < DUP_WINDOW_S * 1000) return true
    this.seen.set(key, nowMs)
    return false
  }
  private sweep(nowMs: number): void {
    if (this.seen.size < 500) return
    for (const [k, at] of this.seen) if (nowMs - at >= DUP_WINDOW_S * 1000) this.seen.delete(k)
  }
  clear(): void {
    this.seen.clear()
  }
}

/** A pubkey that floods (more than 6 in 60 s) or repeats (3 identical) is hidden for 30 minutes. */
export class AutoMuter {
  private times = new Map<string, number[]>()
  private repeats = new Map<string, Map<string, number[]>>()
  private until = new Map<string, number>()

  /** Count one received message (call for duplicates too). True when this message caused a new hide. */
  record(pubkey: string, text: string, nowMs: number): boolean {
    const wasHidden = this.isHidden(pubkey, nowMs)
    const recent = (this.times.get(pubkey) ?? []).filter((t) => nowMs - t < FLOOD_WINDOW_S * 1000)
    recent.push(nowMs)
    this.times.set(pubkey, recent)

    const byText = this.repeats.get(pubkey) ?? new Map<string, number[]>()
    const same = (byText.get(text) ?? []).filter((t) => nowMs - t < DUP_WINDOW_S * 1000)
    same.push(nowMs)
    byText.set(text, same)
    this.repeats.set(pubkey, byText)

    if (recent.length > FLOOD_MESSAGES || same.length >= IDENTICAL_MESSAGES) {
      this.until.set(pubkey, nowMs + AUTO_MUTE_S * 1000)
      this.times.delete(pubkey)
      this.repeats.delete(pubkey)
      return !wasHidden
    }
    return false
  }

  isHidden(pubkey: string, nowMs: number): boolean {
    const u = this.until.get(pubkey)
    if (u === undefined) return false
    if (u <= nowMs) {
      this.until.delete(pubkey)
      return false
    }
    return true
  }

  hiddenKeys(nowMs: number): string[] {
    return [...this.until.keys()].filter((k) => this.isHidden(k, nowMs))
  }

  clear(): void {
    this.times.clear()
    this.repeats.clear()
    this.until.clear()
  }
}

export const HEX64 = /^[0-9a-f]{64}$/

// ---------- view-time hiding ----------

export interface ViewContext {
  /** Manual mutes. */
  muted: ReadonlySet<string>
  /** Own pubkey: never hidden. */
  self?: string
  /** Pubkeys under an active auto-mute: all their messages and Presence are hidden, past and future. */
  autoMuted?: (pubkey: string) => boolean
}

export function isHidden(pubkey: string, ctx: ViewContext): boolean {
  if (pubkey === ctx.self) return false
  return ctx.muted.has(pubkey) || !!ctx.autoMuted?.(pubkey)
}

export interface ViewResult<T> {
  shown: T[]
  /** Hidden by a manual mute or an auto-mute. */
  muted: number
}

/** Apply mutes and auto-mutes to a list. */
export function filterView<T extends { pubkey: string }>(items: readonly T[], ctx: ViewContext): ViewResult<T> {
  const shown: T[] = []
  let muted = 0
  for (const it of items) {
    if (isHidden(it.pubkey, ctx)) muted++
    else shown.push(it)
  }
  return { shown, muted }
}

// ---------- one ingest pipeline for Room messages ----------

export type IngestVerdict = 'ok' | DropReason | 'duplicate' | 'auto-muted'

/** Stateful receive pipeline: receive filter, flood and repeat counting, duplicate drop. */
export class RoomIngest {
  readonly dup = new DupFilter()

  /** `onMute` runs once per pubkey when it newly trips the flood or repeat rule. `auto` can be shared between Rooms. */
  constructor(
    private readonly onMute?: (pubkey: string) => void,
    readonly auto: AutoMuter = new AutoMuter(),
  ) {}

  check(m: IncomingFacts & { pubkey: string; mine: boolean }, nowMs: number): IngestVerdict {
    const bad = checkReceive(m, Math.floor(nowMs / 1000))
    if (bad) return bad
    if (m.mine) return 'ok'
    const text = cleanText(m.text)
    // Windows run on the sender's timestamp (never later than now), so a Room's stored history, which arrives in
    // one burst, is not mistaken for a flood.
    const t = Math.min(nowMs, m.at * 1000)
    if (this.auto.isHidden(m.pubkey, t)) {
      this.auto.record(m.pubkey, text, t)
      return 'auto-muted'
    }
    if (this.auto.record(m.pubkey, text, t)) {
      this.onMute?.(m.pubkey)
      return 'auto-muted'
    }
    if (this.dup.isDuplicate(m.pubkey, text, t)) return 'duplicate'
    return 'ok'
  }

  clear(): void {
    this.dup.clear()
    this.auto.clear()
  }
}
