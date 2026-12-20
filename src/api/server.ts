// Which Radio Browser API server to use: auto (discovery), a mirror picked from the list, or a custom https URL.
// Stored under mr:v1:api-server (core settings are frozen). Pure selection logic lives here; client.ts applies it.
import { signal } from '@preact/signals'
import { readJSON, writeJSON } from '../core/persist'
import { kv } from '../core/storage'

export type ApiServerChoice = { mode: 'auto' } | { mode: 'pick'; host: string } | { mode: 'custom'; host: string }

export const API_SERVER_KEY = 'mr:v1:api-server'
export const AUTO_CHOICE: ApiServerChoice = { mode: 'auto' }

const HOST_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i

/** Mirror hostnames from /json/servers. Plain DNS names only, no port. */
export function isMirrorHost(h: unknown): h is string {
  return typeof h === 'string' && HOST_RE.test(h)
}

/**
 * A custom server URL typed by the Listener. Only https, no credentials. Returns the host (with port) or null.
 * A path, query or hash is ignored: requests always go to `https://<host>/json/...`.
 */
export function parseCustomUrl(input: string): string | null {
  const t = input.trim()
  if (!t) return null
  let u: URL
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null
  if (!/^[a-z0-9.-]+$/i.test(u.hostname) && !/^\[[0-9a-f:]+\]$/i.test(u.hostname)) return null
  return u.host.toLowerCase()
}

/** Validate whatever is in storage. Anything unusable becomes auto. */
export function parseApiServer(raw: unknown): ApiServerChoice {
  const r = raw as { mode?: unknown; host?: unknown } | null
  if (r && r.mode === 'pick' && isMirrorHost(r.host)) return { mode: 'pick', host: r.host.toLowerCase() }
  if (r && r.mode === 'custom' && typeof r.host === 'string') {
    const h = parseCustomUrl(r.host)
    if (h) return { mode: 'custom', host: h }
  }
  return AUTO_CHOICE
}

/**
 * The host order a session uses.
 * auto: discovered mirrors in random order, then the built-in fallbacks.
 * pick: the picked mirror first, then the auto order (so a dead mirror still fails over).
 * custom: that host alone. A Listener who typed their own server never gets silently moved to another one.
 */
/** Mirrors whose votes agree, so the "top voted" list is the same on each. */
export const PREFERRED_HOSTS: readonly string[] = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info']

export function buildHostList(
  choice: ApiServerChoice,
  found: readonly string[],
  fallback: readonly string[],
  shuffle: <T>(a: T[]) => T[] = (a) => a,
): string[] {
  if (choice.mode === 'custom') return [choice.host]
  // The mirrors share the Stations but not the votes: fi1 counts its own (.977 Country tops it with 57k, where de1 and de2
  // agree on MANGORADIO with 834k). So "top voted" changed with the mirror a launch drew (user, 2026-12-20). The ones that
  // agree go first (shuffled between them, to share the load), the rest only when those fail.
  const preferred = shuffle(found.filter((h) => PREFERRED_HOSTS.includes(h)))
  const rest = shuffle(found.filter((h) => !PREFERRED_HOSTS.includes(h)))
  const auto = [...new Set([...preferred, ...rest, ...fallback])]
  if (choice.mode === 'pick') return [...new Set([choice.host, ...auto])]
  return auto
}

/** The values the picker steps through: auto, then every discovered mirror (and the picked one if it is not listed). */
export function pickerValues(found: readonly string[], choice: ApiServerChoice): string[] {
  const hosts = [...found]
  if (choice.mode === 'pick' && !hosts.includes(choice.host)) hosts.push(choice.host)
  return ['auto', ...hosts]
}

/** What the picker shows for a choice: 'auto', the mirror host, or 'custom'. */
export function pickerLabel(choice: ApiServerChoice): string {
  return choice.mode === 'pick' ? choice.host : choice.mode
}

/** Step the picker one value. From a custom server the next step goes to auto. */
export function stepApiChoice(choice: ApiServerChoice, found: readonly string[], dir: 1 | -1): ApiServerChoice {
  const vals = pickerValues(found, choice)
  const cur = choice.mode === 'custom' ? 0 : Math.max(0, vals.indexOf(pickerLabel(choice)))
  const next = vals[(cur + dir + vals.length) % vals.length]!
  return next === 'auto' ? AUTO_CHOICE : { mode: 'pick', host: next }
}

// ---------- signals ----------

export const apiServer = signal<ApiServerChoice>(parseApiServer(readJSON<unknown>(API_SERVER_KEY, null)))
/** Mirrors listed by /json/servers, once discovery has run. */
export const apiServerList = signal<string[]>([])
/** Host and duration of the last successful API request. */
export const apiLastRequest = signal<{ host: string; ms: number } | null>(null)

/** Choose a server. The client picks the change up at once, no reload. */
export function setApiServer(choice: ApiServerChoice): void {
  const c = parseApiServer(choice)
  apiServer.value = c
  if (c.mode === 'auto') kv.removeItem(API_SERVER_KEY)
  else writeJSON(API_SERVER_KEY, c)
}

/** Set a custom server from typed text. Returns false (and changes nothing) when the URL is not acceptable. Empty text goes back to auto. */
export function setCustomApiServer(input: string): boolean {
  if (!input.trim()) return setApiServer(AUTO_CHOICE), true
  const host = parseCustomUrl(input)
  if (!host) return false
  setApiServer({ mode: 'custom', host })
  return true
}
