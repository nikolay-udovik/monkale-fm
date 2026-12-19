// Idle → Now playing: while a Station plays and nothing is pressed, moved or touched for N seconds (Settings → Appearance,
// "Show Now playing when idle"; off turns it off), the Now playing sheet opens. Not while a field has focus, a modal is open,
// or Full screen is on. Once it has opened, input afterwards leaves it open: it does not bounce back. Spec §27.
import { computed, effect } from '@preact/signals'
import { activeTab, mode, nowPlaying, setStatus, settings, vizFullscreen } from '../core/store'
import { openNowPlaying } from './actions'
import { isTextTarget, modalOpen } from './keymap'

/** The input events that count as activity. */
export const IDLE_EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const

/** Is something going on that idle must not interrupt? */
export function idleBlocked(): boolean {
  return isTextTarget(document.activeElement) || mode.value !== 'normal' || modalOpen() || vizFullscreen.value
}

/** Should the Station page show now? (Only the state; the clock is the caller's.) */
export function shouldShowStation(): boolean {
  return nowPlaying.value.state === 'playing' && activeTab.value !== 'station' && !idleBlocked()
}

/** The wait in the status line: `30 s`, `2 min`. Pure. */
export function idleWait(sec: number): string {
  return sec % 60 === 0 ? `${sec / 60} min` : `${sec} s`
}

/** Start watching for idleness. Returns a disposer. Call once at boot. */
export function startIdle(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let last = Date.now()
  let delayMs = 0

  const clear = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  const arm = (ms: number) => {
    clear()
    if (delayMs > 0) timer = setTimeout(fire, ms)
  }
  function fire(): void {
    timer = null
    if (delayMs <= 0) return
    const left = last + delayMs - Date.now()
    if (left > 0) return arm(left) // input arrived since this timer was set
    if (shouldShowStation()) {
      openNowPlaying()
      // Say why the page changed by itself, and where to turn it off (user, 2026-12-19).
      setStatus(`no input for ${idleWait(delayMs / 1000)}, so Now playing opened · Settings → Appearance turns this off`, 'info')
      return // no more switching until the next input
    }
    arm(delayMs) // blocked or not playing now: look again after another delay
  }
  const onInput = () => {
    last = Date.now()
    // pointermove floods: the timer is not reset here, `fire` compares against `last` and sleeps the remainder.
    if (!timer && delayMs > 0) arm(delayMs)
  }
  // A computed, so only a change of this one setting (not the volume, or an auto-cycled Visualizer) restarts the wait.
  const idleSec = computed(() => settings.value.idleStation)
  const stop = effect(() => {
    delayMs = idleSec.value * 1000
    last = Date.now()
    arm(delayMs)
  })
  for (const ev of IDLE_EVENTS) window.addEventListener(ev, onInput, { passive: true, capture: true })
  return () => {
    stop()
    clear()
    for (const ev of IDLE_EVENTS) window.removeEventListener(ev, onInput, { capture: true })
  }
}
