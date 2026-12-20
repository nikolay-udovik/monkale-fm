// The apps (desktop, Android) play an http-listed Station over https when its server offers it (user, 2026-12-20: 47 of 60
// popular http-listed servers answer https too). The first time, a quick check races the start: https gets a one-second head
// start, and the server's answer is remembered, so later plays start straight with what worked. A browser page never gets
// here: an https page has no http to fall back to.
import { readJSON, writeJSON } from '../core/persist'
import { log } from '../core/log'

export const TLS_KEY = 'mr:v1:tls'
/** How long the first play waits for the https check before it starts on http (the check goes on in the background). */
export const HTTPS_HEAD_START_MS = 1000
/** The background check gives up after this long. */
export const HTTPS_CHECK_MS = 8000
/** Remembered answers expire: a server may add (or drop) https. */
export const TLS_KEEP_MS = 30 * 86_400_000
const MAX_HOSTS = 500

export type TlsPref = 'https' | 'http'
type Memory = Record<string, { p: TlsPref; at: number }>

let memory: Memory | null = null
const load = (): Memory => {
  if (memory) return memory
  const raw = readJSON<unknown>(TLS_KEY, {})
  memory = {}
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [h, v] of Object.entries(raw as Record<string, unknown>)) {
      const e = v as { p?: unknown; at?: unknown } | null
      if (/^[a-z0-9.-]{1,253}(:\d{1,5})?$/i.test(h) && (e?.p === 'https' || e?.p === 'http') && typeof e.at === 'number') memory[h] = { p: e.p, at: e.at }
    }
  }
  return memory
}

/** What worked for this server last time, if it is still fresh. */
export function tlsPref(host: string, now = Date.now()): TlsPref | null {
  const e = load()[host.toLowerCase()]
  return e && now - e.at < TLS_KEEP_MS ? e.p : null
}

export function rememberTls(host: string, p: TlsPref, now = Date.now()): void {
  const m = load()
  const h = host.toLowerCase()
  if (m[h]?.p === p && now - m[h]!.at < 86_400_000) return
  m[h] = { p, at: now }
  const keys = Object.keys(m)
  if (keys.length > MAX_HOSTS) for (const k of keys.sort((a, b) => m[a]!.at - m[b]!.at).slice(0, keys.length - MAX_HOSTS)) delete m[k]
  writeJSON(TLS_KEY, m)
}

/** Forget everything (tests, erase everything). */
export function resetTls(): void {
  memory = {}
  writeJSON(TLS_KEY, {})
}

/** The candidates with the https ones first (`https`) or the listed http one first (`http`). Pure. */
export function orderByTls(urls: readonly string[], p: TlsPref): string[] {
  const https = urls.filter((u) => /^https:/i.test(u))
  const http = urls.filter((u) => !/^https:/i.test(u))
  return p === 'https' ? [...https, ...http] : [...http, ...https]
}

/** Does any of these https addresses answer a GET with a success? Only the headers are read; the stream is dropped at once. */
async function answers(urls: readonly string[], signal: AbortSignal): Promise<boolean> {
  const one = async (u: string): Promise<boolean> => {
    const ac = new AbortController()
    const stop = () => ac.abort()
    signal.addEventListener('abort', stop)
    try {
      const res = await fetch(u, { cache: 'no-store', credentials: 'omit', signal: ac.signal })
      return res.ok
    } catch {
      return false
    } finally {
      ac.abort()
      signal.removeEventListener('abort', stop)
    }
  }
  const all = urls.map(one)
  return new Promise((resolve) => {
    let left = all.length
    if (left === 0) resolve(false)
    for (const p of all)
      void p.then((ok) => {
        if (ok) resolve(true)
        else if (--left === 0) resolve(false)
      })
  })
}

/**
 * Which to try first for `host`: what worked before, else the quick check. The check gets HTTPS_HEAD_START_MS: an answer
 * by then decides; still pending, http goes first now and the answer, when it comes, is remembered for next time.
 */
export async function chooseTls(host: string, httpsUrls: readonly string[], signal: AbortSignal): Promise<TlsPref> {
  const known = tlsPref(host)
  if (known) return known
  if (httpsUrls.length === 0) return 'http'
  const ac = new AbortController()
  const stop = () => ac.abort()
  signal.addEventListener('abort', stop)
  const timer = setTimeout(stop, HTTPS_CHECK_MS)
  const check = answers(httpsUrls, ac.signal).then((ok) => {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    if (!signal.aborted) {
      rememberTls(host, ok ? 'https' : 'http')
      log('audio', `${host}: https ${ok ? 'answers' : 'does not answer'}`, 'info')
    }
    return ok
  })
  const head = new Promise<'pending'>((r) => setTimeout(() => r('pending'), HTTPS_HEAD_START_MS))
  const first = await Promise.race([check, head])
  return first === true ? 'https' : 'http'
}
