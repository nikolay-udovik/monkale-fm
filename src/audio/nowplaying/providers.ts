// Runs a Station's provider plans: the first one that answers is kept and polled every 20 s (a Zeno feed stays open).
// A plan that does not answer is dropped and remembered for 30 minutes, so a Station is not asked twice and a host
// without the API (most Icecast servers) costs one request. Errors on a working plan back the polling off.
import { log } from '../../core/log'
import { plansFor } from './plans'
import type { NowTrack, Plan } from './types'

export const POLL_MS = 20_000
export const BACKOFF_MAX_MS = 5 * 60_000
export const PLAN_FAIL_TTL_MS = 30 * 60_000
const FETCH_TIMEOUT_MS = 8000
const SSE_FIRST_MS = 10_000
const MAX_BODY = 2_000_000

/** Delay before the next poll after `errors` failures in a row: 20 s, then 40 s, 80 s ... up to 5 minutes. */
export function backoffMs(errors: number): number {
  return errors <= 0 ? POLL_MS : Math.min(BACKOFF_MAX_MS, POLL_MS * 2 ** errors)
}

const failed = new Map<string, number>()

export function planFailed(url: string, now = Date.now()): boolean {
  const until = failed.get(url)
  if (until === undefined) return false
  if (until <= now) {
    failed.delete(url)
    return false
  }
  return true
}

export function rememberFailure(url: string, now = Date.now()): void {
  failed.set(url, now + PLAN_FAIL_TTL_MS)
}

export function forgetFailures(): void {
  failed.clear()
}

/** The part of EventSource that is used (the Zeno feed). */
export interface EventSourceLike {
  addEventListener(type: 'message' | 'error', fn: (e: { data?: unknown }) => void): void
  close(): void
}
export type EventSourceCtor = new (url: string) => EventSourceLike

export interface ProviderOptions {
  station: { name: string }
  /** Every URL the Station is known by (see plansFor). */
  urls: readonly string[]
  onTrack: (track: NowTrack, source: string) => void
  /** For tests and the bun check: a stand-in for the global EventSource. */
  eventSource?: EventSourceCtor
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const t = setTimeout(done, ms)
    signal.addEventListener('abort', done, { once: true })
  })
}

/** One request. Null on any failure: network, CORS, HTTP status, a body that is not this provider's. The timeout covers the body too. */
async function fetchTrack(plan: Plan, signal: AbortSignal): Promise<{ track: NowTrack | null; why: string }> {
  const ctl = new AbortController()
  const abort = () => ctl.abort()
  signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, FETCH_TIMEOUT_MS)
  const gone = new Promise<never>((_, reject) => ctl.signal.addEventListener('abort', () => reject(new Error('timed out or stopped')), { once: true }))
  gone.catch(() => {})
  try {
    const res = await Promise.race([
      fetch(plan.url, { signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }),
      gone,
    ])
    if (!res.ok) return { track: null, why: `HTTP ${res.status}` }
    if (Number(res.headers.get('content-length')) > MAX_BODY) return { track: null, why: 'answer too large' }
    const t = plan.parse(await Promise.race([res.json(), gone]))
    return t ? { track: t, why: '' } : { track: null, why: 'not the expected answer' }
  } catch (e) {
    return { track: null, why: e instanceof Error ? e.message : String(e) }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    ctl.abort() // closes a body that was not read to the end
  }
}

/** Open the feed; resolves true on its first message, false on an error before that or after 10 s. Closes on abort. */
function openFeed(plan: Plan, signal: AbortSignal, onTrack: (t: NowTrack) => void, ES: EventSourceCtor | undefined): Promise<boolean> {
  return new Promise((resolve) => {
    if (!ES || signal.aborted) return resolve(false)
    let es: EventSourceLike
    try {
      es = new ES(plan.url)
    } catch {
      return resolve(false)
    }
    let got = false
    const timer = setTimeout(() => {
      if (!got) {
        es.close()
        resolve(false)
      }
    }, SSE_FIRST_MS)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        es.close()
        resolve(got)
      },
      { once: true },
    )
    es.addEventListener('message', (e) => {
      if (signal.aborted || typeof e.data !== 'string') return
      let t: NowTrack | null = null
      try {
        t = plan.parse(JSON.parse(e.data))
      } catch {
        /* not JSON */
      }
      if (!t) return
      got = true
      clearTimeout(timer)
      onTrack(t)
      resolve(true)
    })
    // After the first message the browser reconnects by itself; before it, an error means the feed is not there.
    es.addEventListener('error', () => {
      if (got || signal.aborted) return
      clearTimeout(timer)
      es.close()
      resolve(false)
    })
  })
}

/** Returns the function that stops everything: the timer, a request in flight, an open feed. */
export function startProviders(opts: ProviderOptions): () => void {
  const ctl = new AbortController()
  const { signal } = ctl
  const name = opts.station.name
  const plans = plansFor(opts.urls).filter((p) => !planFailed(p.url))
  if (plans.length === 0) {
    log('audio', `now-playing: no provider API known for ${name}`, 'debug')
    return () => {}
  }
  const ES = opts.eventSource ?? (typeof EventSource === 'undefined' ? undefined : (EventSource as unknown as EventSourceCtor))
  void (async () => {
    for (const plan of plans) {
      if (signal.aborted) return
      const report = (t: NowTrack) => {
        if (!signal.aborted) opts.onTrack(t, plan.source)
      }
      if (plan.kind === 'sse') {
        const ok = await openFeed(plan, signal, report, ES)
        if (signal.aborted) return
        if (!ok) {
          rememberFailure(plan.url)
          log('audio', `now-playing: ${plan.source} feed did not answer for ${name}`, 'info')
          continue
        }
        log('audio', `now-playing: following the ${plan.source} feed for ${name}`)
        return // the feed stays open until the stop function runs
      }
      const first = await fetchTrack(plan, signal)
      if (signal.aborted) return
      if (!first.track) {
        rememberFailure(plan.url)
        log('audio', `now-playing: ${plan.source} did not answer for ${name} (${first.why})`, 'info')
        continue
      }
      log('audio', `now-playing: polling ${plan.source} for ${name} every ${POLL_MS / 1000} s`)
      report(first.track)
      let errors = 0
      for (;;) {
        await sleep(backoffMs(errors), signal)
        if (signal.aborted) return
        const r = await fetchTrack(plan, signal)
        if (signal.aborted) return
        if (r.track) {
          errors = 0
          report(r.track)
        } else {
          errors++
          log('audio', `now-playing: ${plan.source} poll failed (${r.why}), next try in ${backoffMs(errors) / 1000} s`, errors === 1 ? 'info' : 'debug')
        }
      }
    }
    log('audio', `now-playing: no provider answered for ${name}`, 'info')
  })()
  return () => ctl.abort()
}
