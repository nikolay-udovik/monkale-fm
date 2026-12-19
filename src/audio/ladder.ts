// Pure helpers for the play ladder (spec §5): URL candidates and error wording. No DOM, no store.

export interface Candidates {
  /** URLs to try, in order. Empty when the Station cannot be played from this page. */
  urls: string[]
  /** Why `urls` is empty (shown to the Listener). */
  skipped?: string
}

export const ATTEMPT_TIMEOUT_MS = 7000
/**
 * A Station's own listed URL that timed out gets one more try with this long (user, 2026-12-19: RMC Running's one server
 * sometimes takes 4 s just to accept the connection, so a 7 s try failed and the https guess after it never plays).
 */
export const OWN_RETRY_TIMEOUT_MS = 12_000

/** Shown when a Station offers only http and the page is https (the upgrade to https found nothing). */
export const HTTP_ONLY_TEXT = 'this Station only offers http, which browsers block on a secure page'
/** Shown when an https stream was refused. The browser does not say why (certificate, format, CORS), hence the "or". */
export const HTTPS_REFUSED_TEXT = "the Station's server refused the stream, or its certificate is invalid"

/** Which of the two persistent elements plays: the CORS one (Web Audio graph) or the plain one. */
export type PathKind = 'cors' | 'opaque'

export function isIpLiteral(host: string): boolean {
  return /^\[.*\]$/.test(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
}

/**
 * Candidate stream URLs for a page served over `pageProtocol` ('https:' or 'http:').
 * https page + http URL: https on the same host and port, then https on port 443.
 * http page: the URL as given first, then the https variants.
 * IP-literal http hosts are skipped on https pages (browsers block or hang on them).
 */
export function buildCandidates(rawUrl: string, pageProtocol: string): Candidates {
  let u: URL
  try {
    u = new URL(rawUrl.trim())
  } catch {
    return { urls: [], skipped: 'invalid stream URL' }
  }
  if (u.protocol === 'https:') return { urls: [u.href] }
  if (u.protocol !== 'http:') return { urls: [], skipped: `unsupported URL scheme ${u.protocol}` }

  const httpsPage = pageProtocol === 'https:'
  const ip = isIpLiteral(u.hostname)
  if (ip && httpsPage) return { urls: [], skipped: HTTP_ONLY_TEXT }

  const out: string[] = []
  if (!httpsPage) out.push(u.href)
  if (!ip) {
    const same = new URL(u.href)
    same.protocol = 'https:'
    out.push(same.href)
    if (same.port !== '') {
      const std = new URL(same.href)
      std.port = ''
      out.push(std.href)
    }
  }
  return { urls: [...new Set(out)] }
}

/** HLS by flag or `.m3u8` path. */
export function isHlsStation(s: { url: string; hls?: boolean }): boolean {
  if (s.hls) return true
  try {
    return /\.m3u8$/i.test(new URL(s.url).pathname)
  } catch {
    return /\.m3u8(\?|$)/i.test(s.url)
  }
}

/**
 * Human wording for an HTMLMediaElement error code. `url` is the stream that was tried, `upgraded` is true when it is an https
 * version made from an http-only Station: a refusal then means the Station has nothing the secure page may play.
 */
export function mediaErrorText(code: number | undefined, url?: string, upgraded = false): string {
  switch (code) {
    case 1:
      return 'aborted'
    case 2:
      return 'network error'
    case 3:
      return 'could not decode the audio'
    case 4:
      if (upgraded) return HTTP_ONLY_TEXT
      if (url && /^http:/i.test(url)) return 'the server refused the stream, or the format is not supported'
      return HTTPS_REFUSED_TEXT
    default:
      return 'playback error'
  }
}

/**
 * After a CORS-attempt timeout: still try the opaque element? Yes when this is the last URL
 * candidate (nothing else to try) or the element had received data (readyState >= HAVE_CURRENT_DATA),
 * which points at CORS rather than the network.
 */
export function tryOpaqueAfterTimeout(isLastUrl: boolean, readyState: number): boolean {
  return isLastUrl || readyState >= 2
}

/** Delays of the CORS rechecks after the plain element took over from a failed CORS attempt. */
export const CORS_RECHECK_MS = [4000, 20_000]

/**
 * Does the stream answer a real CORS request? Reads only the headers, then drops the connection. A reply that is not
 * `ok` (a 503, even one with CORS headers) counts as "not yet": it says nothing about CORS.
 */
export async function probeCors(url: string, signal: AbortSignal, fetchFn: typeof fetch = fetch, timeoutMs = 6000): Promise<boolean> {
  const c = new AbortController()
  const onAbort = () => c.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => c.abort(), timeoutMs)
  try {
    const res = await fetchFn(url, { mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: c.signal })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
    c.abort() // the body of a live stream never ends
  }
}
