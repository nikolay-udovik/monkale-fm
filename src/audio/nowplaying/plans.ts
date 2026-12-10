import type { Adapter, Plan } from './types'
import { radiojar } from './adapters/radiojar'
import { radioco } from './adapters/radioco'
import { zeno } from './adapters/zeno'
import { lautfm } from './adapters/lautfm'
import { azuracast } from './adapters/azuracast'
import { icecast } from './adapters/icecast'

/** Named providers first, then the generic guesses (most specific first). */
export const ADAPTERS: Adapter[] = [radiojar, radioco, zeno, lautfm, azuracast, icecast]

/**
 * The plans for a Station's stream URLs, in the order to try them. Pass every URL the Station is known by (the one that
 * played, the directory's one, a redirect target): the adapters match host and path, so any of them will do. A generic
 * adapter is skipped for a URL a named provider claimed. Plans with the same request URL are kept once.
 */
export function plansFor(urls: readonly string[]): Plan[] {
  const out: Plan[] = []
  const seen = new Set<string>()
  const add = (p: Plan) => {
    if (seen.has(p.url)) return
    seen.add(p.url)
    out.push(p)
  }
  const parsed: URL[] = []
  for (const s of urls) {
    try {
      const u = new URL(s)
      if (u.protocol === 'http:' || u.protocol === 'https:') parsed.push(u)
    } catch {
      /* not a URL */
    }
  }
  const named = new Set<URL>()
  for (const a of ADAPTERS) {
    if (a.generic) continue
    for (const u of parsed) {
      const plans = a.plans(u)
      if (plans.length) named.add(u)
      plans.forEach(add)
    }
  }
  for (const a of ADAPTERS) {
    if (!a.generic) continue
    for (const u of parsed) if (!named.has(u)) a.plans(u).forEach(add)
  }
  return out
}
