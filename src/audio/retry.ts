// Retrying a stream that dropped: how long to wait before each attempt, and which attempt is running (the player shows
// "retrying… 2/5"). The engine keeps the schedule; this holds only what the screen needs.
import { signal } from '@preact/signals'

/** The wait before each reconnect attempt: at once, then longer, so a short network blip (wifi switch) is ridden out. */
export const RETRY_DELAYS_MS: readonly number[] = [0, 2000, 5000, 10_000, 20_000]

/** The reconnect attempt under way (1-based) and how many there are; null while nothing is being retried. */
export const retryInfo = signal<{ n: number; of: number } | null>(null)

/** What the player says while a dropped stream is retried: "retrying… 2/5". */
export function retryLabel(): string {
  const r = retryInfo.value
  return r ? `retrying… ${r.n}/${r.of}` : 'retrying…'
}
