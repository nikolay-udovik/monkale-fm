// Relay selection. Pure.
import { validRelayUrl } from '../core/sanitize'

/** Relays used at once. The rest of the configured list are fallbacks. */
export const ACTIVE_RELAYS = 4

/** Pick up to `n` relays from the list, skipping blocked ones and ones that failed twice. Pure. */
export function pickRelays(all: readonly string[], failures: ReadonlyMap<string, number>, blocked: ReadonlySet<string>, n = ACTIVE_RELAYS): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of all) {
    if (!validRelayUrl(raw)) continue
    const url = raw.trim()
    if (seen.has(url)) continue
    seen.add(url)
    if (blocked.has(url) || (failures.get(url) ?? 0) >= 2) continue
    out.push(url)
    if (out.length >= n) break
  }
  return out
}
