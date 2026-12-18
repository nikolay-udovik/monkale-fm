// Now-playing titles. Order of attempts for a playing Station: the ICY title in the stream; when that is not available
// (CORS or preflight failure, no metadata, error) the streaming host's public now-playing API (radiojar, Icecast,
// AzuraCast, Radio.co, Zeno.fm, laut.fm). Both feed the same title keeper. Call only while `settings.fetchTitles` is on.
import { startIcyTitles, type StreamHeaders } from '../icy'
import { startProviders, type EventSourceCtor } from './providers'

export { plansFor, ADAPTERS } from './plans'
export { POLL_MS, BACKOFF_MAX_MS, PLAN_FAIL_TTL_MS, backoffMs, forgetFailures } from './providers'
export type { NowTrack, Plan, Adapter } from './types'

export interface NowPlayingOptions {
  station: { uuid: string; name: string }
  /** The URL that played (after the https ladder) and the Station's own URL: every one that may match an adapter. */
  urls: readonly string[]
  /** The ICY connection may be tried (CORS access, and not already known to carry no metadata). */
  icy: boolean
  /** `source` is `icy`, `radiojar`, `icecast`, ... `thumb` is a picture URL when the provider sent one. */
  onTitle: (raw: string, source: string, thumb?: string) => void
  /** The stream's ICY headers (only when the ICY connection is used). */
  onHeaders?: (h: StreamHeaders) => void
  /** Tests and the bun check only. */
  eventSource?: EventSourceCtor
}

/** Returns the function that stops all of it (Station change, stop, pause). */
export function startNowPlaying(o: NowPlayingOptions): () => void {
  let stopIcy: (() => void) | null = null
  let stopProviders: (() => void) | null = null
  let stopped = false
  const providers = () => {
    if (stopped || stopProviders) return
    stopProviders = startProviders({
      station: o.station,
      urls: o.urls,
      eventSource: o.eventSource,
      onTrack: (t, source) => o.onTitle(t.raw, source, t.thumb),
    })
  }
  if (o.icy) {
    stopIcy = startIcyTitles({ station: o.station, url: o.urls[0]!, onTitle: (t) => o.onTitle(t, 'icy'), onHeaders: o.onHeaders, onUnavailable: providers })
  } else {
    providers()
  }
  return () => {
    stopped = true
    stopIcy?.()
    stopProviders?.()
  }
}
