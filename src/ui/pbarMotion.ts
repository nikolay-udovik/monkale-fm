// Pure helpers for the player bar's motion: the title marquee, the cell spinner, the elapsed clock, prefers-reduced-motion.
import { signal } from '@preact/signals'
import type { PlayState } from '../core/types'

/** Between the end of the title and its second copy. */
export const MARQUEE_SEP = '  ·  '
/** One cell per step, five steps a second: stepped, no easing. */
export const MARQUEE_STEP_MS = 200
/** Rest at the start of every pass: 10 steps, 2 s. */
export const MARQUEE_PAUSE_STEPS = 10

export function cellCount(s: string): number {
  return [...s].length
}

/** Cells to travel before the second copy sits where the first began. */
export function marqueePeriod(text: string): number {
  return cellCount(text) + cellCount(MARQUEE_SEP)
}

/** How many cells the text is shifted left at `tick`: 0 for the pause, then 1, 2 ... period-1, then back to 0 (the loop is seamless). */
export function marqueeOffset(tick: number, period: number): number {
  if (period <= 0 || tick < 0) return 0
  const pos = tick % (MARQUEE_PAUSE_STEPS + period)
  return pos < MARQUEE_PAUSE_STEPS ? 0 : pos - MARQUEE_PAUSE_STEPS
}

export const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const
export const SPINNER_MS = 100

/** Elapsed playback time that stops while paused. `startedAt` is NowPlaying.startedAt (reset on every (re)start of the stream). */
export class ElapsedClock {
  private start = 0
  private held = 0
  private pausedAt = 0

  sync(startedAt: number | undefined, state: PlayState, now: number): void {
    if ((startedAt ?? 0) !== this.start) {
      this.start = startedAt ?? 0
      this.held = 0
      this.pausedAt = 0
    }
    if (state === 'paused') {
      if (!this.pausedAt) this.pausedAt = now
    } else if (this.pausedAt) {
      this.held += now - this.pausedAt
      this.pausedAt = 0
    }
  }

  /** Milliseconds played, or null before a stream has started. */
  read(now: number): number | null {
    if (!this.start) return null
    return Math.max(0, (this.pausedAt || now) - this.start - this.held)
  }
}

const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
/** The Listener's prefers-reduced-motion setting, live. */
export const reducedMotion = signal<boolean>(!!query?.matches)
query?.addEventListener?.('change', (e) => {
  reducedMotion.value = e.matches
})
