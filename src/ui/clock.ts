// One shared 1 s clock. Nothing ticks while the page is hidden.
import { computed, signal } from '@preact/signals'

export const now = signal(Date.now())
/** Changes once a minute: for relative times. */
export const minute = computed(() => Math.floor(now.value / 60_000))

let timer: ReturnType<typeof setInterval> | undefined

export function startClock(): void {
  if (timer) return
  timer = setInterval(() => {
    if (!document.hidden) now.value = Date.now()
  }, 1000)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) now.value = Date.now()
  })
}
