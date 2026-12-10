// Which title the Station page shows. A known title stays until a different non-empty one arrives, the Station changes
// or the play stops: an empty StreamTitle (jingle, ad break, between tracks) or a failed poll never clears it.
// Only when the Station has sent nothing but empty titles for TITLE_STALE_MS does the title fall back to "no title".
import { titleFields } from './icy'

export const TITLE_STALE_MS = 10 * 60_000

export interface TitleKeeperOptions {
  /** The raw title on screen now, if any. */
  current: () => string | undefined
  set: (fields: ReturnType<typeof titleFields>) => void
  clear: () => void
  /** Called with what happened, for the Diagnostics log. */
  note?: (event: 'new' | 'same' | 'empty-kept' | 'stale-cleared', title: string) => void
  staleMs?: number
}

export interface TitleKeeper {
  /** A raw StreamTitle arrived (an empty string means the Station sent a blank title). */
  report: (raw: string) => void
  /** Drop the pending fall-back timer (Station change, stop, pause). */
  cancel: () => void
}

export function createTitleKeeper(o: TitleKeeperOptions): TitleKeeper {
  const staleMs = o.staleMs ?? TITLE_STALE_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => {
    clearTimeout(timer)
    timer = undefined
  }
  return {
    cancel,
    report(raw) {
      const t = raw.trim()
      const cur = o.current()
      if (t) {
        cancel()
        if (t === cur) return o.note?.('same', t)
        o.set(titleFields(t))
        return o.note?.('new', t)
      }
      if (!cur) return
      o.note?.('empty-kept', cur)
      if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        const still = o.current()
        if (!still) return
        o.clear()
        o.note?.('stale-cleared', still)
      }, staleMs)
    },
  }
}
