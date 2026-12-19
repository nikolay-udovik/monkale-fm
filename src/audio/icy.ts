// ICY (Shoutcast/Icecast) in-band titles. Spec §5. The parser is pure and byte-level.
import type { Station } from '../core/types'
import { log } from '../core/log'
import { cleanStreamTitle, fetchWithTimeout, parseArtistTitle } from '../core/util'
import { safeHttpUrl, textField } from '../core/sanitize'

const MARKER = new TextEncoder().encode("StreamTitle='")
/** Give up scanning for the first title block after this many bytes. */
export const SCAN_LIMIT = 256 * 1024
const MIN_METAINT = 64
const MAX_METAINT = 1 << 20

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** Pull the StreamTitle value out of one metadata block (NUL padding allowed). */
export function parseMetadataBlock(block: Uint8Array): string | null {
  let end = block.length
  while (end > 0 && block[end - 1] === 0) end--
  const text = decode(block.subarray(0, end))
  const start = text.indexOf("StreamTitle='")
  if (start < 0) return null
  const rest = text.slice(start + 13)
  const m = /^([\s\S]*?)';(?=\s*(?:\w+='|$))/.exec(rest)
  if (m) return m[1]!.trim()
  return rest.replace(/';?\s*$/, '').trim()
}

function indexOfMarker(buf: Uint8Array, from: number): number {
  const first = MARKER[0]!
  outer: for (let i = Math.max(0, from); i <= buf.length - MARKER.length; i++) {
    if (buf[i] !== first) continue
    for (let j = 1; j < MARKER.length; j++) if (buf[i + j] !== MARKER[j]) continue outer
    return i
  }
  return -1
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

/**
 * Streaming parser for an ICY response body.
 * With `metaint` known: skip `metaint` audio bytes, read a length byte (x16), read that many metadata bytes, repeat.
 * Without it: scan for `StreamTitle='`; the byte before it is the length byte of the first block, and its
 * offset is the interval. Chunks may split anywhere.
 */
export class IcyParser {
  metaint: number
  /** True once scanning gave up without finding any title block. */
  failed = false
  private audioLeft = 0
  private metaLeft = -1 // -1: next byte is the length byte
  private meta: Uint8Array = new Uint8Array(0)
  private scanBuf: Uint8Array = new Uint8Array(0)
  private scanFrom = 0

  constructor(metaint = 0) {
    this.metaint = metaint > 0 ? metaint : 0
    this.audioLeft = this.metaint
  }

  /** Feed a chunk; returns the StreamTitle values completed by it (an empty string means "no title"). */
  push(chunk: Uint8Array): string[] {
    const out: string[] = []
    if (this.metaint <= 0) {
      if (this.failed) return out
      this.scanBuf = concat(this.scanBuf, chunk)
      const rest = this.scan(out)
      if (rest) this.pushStructured(rest, out)
      return out
    }
    this.pushStructured(chunk, out)
    return out
  }

  /** Returns leftover bytes (after the first block) once the interval is learned. */
  private scan(out: string[]): Uint8Array | null {
    const buf = this.scanBuf
    let from = this.scanFrom
    for (;;) {
      const p = indexOfMarker(buf, from)
      if (p < 0) {
        this.scanFrom = Math.max(0, buf.length - MARKER.length)
        if (buf.length > SCAN_LIMIT) {
          this.failed = true
          this.scanBuf = new Uint8Array(0)
        }
        return null
      }
      const len = p >= 1 ? buf[p - 1]! * 16 : 0
      const interval = p - 1
      if (len < MARKER.length || interval < MIN_METAINT || interval > MAX_METAINT) {
        from = p + 1 // marker inside audio data or a bogus position
        continue
      }
      const blockEnd = p + len
      if (buf.length < blockEnd) {
        this.scanFrom = p - 1 // wait for the rest of the block
        return null
      }
      const title = parseMetadataBlock(buf.subarray(p, blockEnd))
      if (title !== null) out.push(title)
      this.metaint = interval
      this.audioLeft = interval
      this.metaLeft = -1
      const rest = buf.subarray(blockEnd)
      this.scanBuf = new Uint8Array(0)
      return rest
    }
  }

  private pushStructured(chunk: Uint8Array, out: string[]): void {
    let i = 0
    while (i < chunk.length) {
      if (this.audioLeft > 0) {
        const n = Math.min(this.audioLeft, chunk.length - i)
        this.audioLeft -= n
        i += n
      } else if (this.metaLeft < 0) {
        this.metaLeft = chunk[i++]! * 16
        this.meta = new Uint8Array(0)
        if (this.metaLeft === 0) {
          this.metaLeft = -1
          this.audioLeft = this.metaint
        }
      } else {
        const n = Math.min(this.metaLeft, chunk.length - i)
        this.meta = concat(this.meta, chunk.subarray(i, i + n))
        this.metaLeft -= n
        i += n
        if (this.metaLeft === 0) {
          const title = parseMetadataBlock(this.meta)
          if (title !== null) out.push(title)
          this.metaLeft = -1
          this.audioLeft = this.metaint
        }
      }
    }
  }
}

/** nowPlaying fields for a raw title. Unsplittable titles go to `track`. */
export function titleFields(raw: string): { title?: string; artist?: string; track?: string } {
  const t = cleanStreamTitle(raw)
  if (!t) return { title: undefined, artist: undefined, track: undefined }
  const p = parseArtistTitle(t)
  return p ? { title: t, artist: p.artist, track: p.track } : { title: t, artist: undefined, track: t }
}

// ---------- stream headers ----------

/** What the stream says about itself in its ICY headers (icy-name, icy-genre, icy-description, icy-url, the audio info). */
export interface StreamHeaders {
  name?: string
  genre?: string
  description?: string
  url?: string
  /** kbps */
  bitrate?: number
  /** Hz */
  sampleRate?: number
  channels?: number
}

/**
 * The ICY headers of a stream response, cleaned (untrusted text: control and bidi characters dropped, length capped), or
 * null when it sent none. A browser sees them only when the server exposes them (CORS); the native apps always do. Pure.
 */
export function streamHeaders(h: Pick<Headers, 'get'>): StreamHeaders | null {
  const text = (k: string, max = 200) => textField(h.get(k) ?? undefined, max)
  const int = (v: string | undefined, lo: number, hi: number) => {
    const n = v == null ? NaN : parseInt(v, 10)
    return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined
  }
  // `ice-audio-info: ice-samplerate=44100;ice-bitrate=128;ice-channels=2` (Icecast), also sent as icy-audio-info.
  const info = new Map<string, string>()
  for (const part of (h.get('ice-audio-info') ?? h.get('icy-audio-info') ?? '').slice(0, 300).split(';')) {
    const [k, v] = part.split('=')
    if (k && v) info.set(k.trim().toLowerCase().replace(/^ic[ey]-/, ''), v.trim())
  }
  const out: StreamHeaders = {}
  const name = text('icy-name')
  if (name) out.name = name
  const genre = text('icy-genre', 100)
  if (genre) out.genre = genre
  const description = text('icy-description', 300)
  if (description) out.description = description
  const url = safeHttpUrl(h.get('icy-url') ?? undefined)
  if (url) out.url = url
  const br = int(h.get('icy-br')?.split(',')[0] ?? info.get('bitrate'), 1, 10_000)
  if (br) out.bitrate = br
  const sr = int(h.get('icy-sr') ?? info.get('samplerate'), 1000, 400_000)
  if (sr) out.sampleRate = sr
  const ch = int(info.get('channels'), 1, 8)
  if (ch) out.channels = ch
  return Object.keys(out).length ? out : null
}

// ---------- fetch loop ----------

const noTitles = new Set<string>()

export function hasNoTitles(uuid: string): boolean {
  return noTitles.has(uuid)
}

export interface IcyOptions {
  station: Pick<Station, 'uuid' | 'name'>
  url: string
  onTitle: (title: string) => void
  /** The stream's ICY headers, once per connection that sent any. */
  onHeaders?: (h: StreamHeaders) => void
  /** The Station has no ICY titles for this browser (blocked, no metadata, error): the caller may try another source. */
  onUnavailable?: () => void
}

/** After a connection that had delivered a title drops, wait this long before reconnecting. */
export const ICY_RETRY_MS = 10_000
/** Reconnects in a row without a new title before the loop gives up (it does not mark the Station `noTitles`). */
export const ICY_MAX_RETRIES = 3

/**
 * Opens the second connection with `Icy-MetaData: 1`. Returns a function that aborts it.
 * A Station that answers but has no metadata (HTTP error, no block found, a stream with none) is remembered as `noTitles`.
 * A connection that fails before any title (a slow server, a timeout: user, 2026-12-19, RMC Running) or that delivered titles
 * and then dropped is not: it reconnects a few times, so a slow or flaky server does not end the titles for the session.
 */
export function startIcyTitles(opts: IcyOptions): () => void {
  const ctl = new AbortController()
  const { uuid } = opts.station
  let retry: ReturnType<typeof setTimeout> | undefined
  const unavailable = (why: string) => {
    if (ctl.signal.aborted) return
    noTitles.add(uuid)
    log('audio', `ICY titles unavailable for ${opts.station.name}: ${why}`, 'info')
    ctl.abort()
    opts.onUnavailable?.()
  }
  /** `end`: the loop is finished (aborted, or the Station has no titles); otherwise the connection had worked and dropped. */
  const connect = async (): Promise<{ got: boolean; end: boolean }> => {
    let got = false
    try {
      const res = await fetchWithTimeout(opts.url, {
        headers: { 'Icy-MetaData': '1' },
        signal: ctl.signal,
        timeoutMs: 12_000,
        cache: 'no-store',
        credentials: 'omit',
      })
      if (!res.ok || !res.body) {
        unavailable(`HTTP ${res.status}`)
        return { got, end: true }
      }
      const sh = streamHeaders(res.headers)
      if (sh) opts.onHeaders?.(sh)
      const metaint = parseInt(res.headers.get('icy-metaint') ?? '', 10)
      const parser = new IcyParser(Number.isFinite(metaint) ? metaint : 0)
      log('audio', `ICY: connected, metaint ${parser.metaint || 'unknown (scanning)'}`)
      const reader = res.body.getReader()
      // fetchWithTimeout stops relaying the abort once the headers are in: close the body ourselves.
      const onAbort = () => void reader.cancel().catch(() => {})
      ctl.signal.addEventListener('abort', onAbort, { once: true })
      let last: string | null = null
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          for (const t of parser.push(value)) {
            if (ctl.signal.aborted) return { got, end: true } // stopped (another Station started): nothing more may be reported
            got = true
            if (t !== last) {
              last = t
              opts.onTitle(t)
            }
          }
          if (parser.failed) {
            unavailable('no metadata block found')
            return { got, end: true }
          }
        }
      } finally {
        ctl.signal.removeEventListener('abort', onAbort)
      }
      if (!got) {
        unavailable('stream ended without metadata')
        return { got, end: true }
      }
      return { got, end: false }
    } catch (e) {
      if (ctl.signal.aborted) return { got, end: true }
      // Refused at once (CORS, blocked): no titles here, the now-playing APIs take over. A timeout is a slow server and says
      // nothing about its titles: try again (the loop gives up after a few).
      const timedOut = e instanceof DOMException && e.name === 'TimeoutError'
      if (!got && !timedOut) {
        unavailable(e instanceof Error ? e.message : String(e))
        return { got, end: true }
      }
      log('audio', `ICY: connection ${got ? 'dropped' : 'timed out'} (${e instanceof Error ? e.message : String(e)})`, 'info')
      return { got, end: false }
    }
  }
  void (async () => {
    let failures = 0
    for (;;) {
      const r = await connect()
      if (r.end || ctl.signal.aborted) return
      failures = r.got ? 1 : failures + 1
      if (failures > ICY_MAX_RETRIES) {
        log('audio', `ICY: connection kept dropping for ${opts.station.name}, titles stay as they are`, 'info')
        return
      }
      log('audio', `ICY: connection closed, reconnecting in ${ICY_RETRY_MS / 1000} s`, 'info')
      await new Promise<void>((resolve) => {
        retry = setTimeout(resolve, ICY_RETRY_MS)
        ctl.signal.addEventListener('abort', () => resolve(), { once: true })
      })
      clearTimeout(retry)
      if (ctl.signal.aborted) return
    }
  })()
  return () => {
    clearTimeout(retry)
    ctl.abort()
  }
}
