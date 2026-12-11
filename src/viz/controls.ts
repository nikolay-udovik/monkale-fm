// Visualizer mode stepping and auto-cycle. `v`/`V`/`c` and `:viz` land here. They move the session mode only; `setVizDefault`
// (the ★ action, `D`, `:viz default`) is the one thing that saves a mode.
import { computed, effect } from '@preact/signals'
import { log } from '../core/log'
import { setStatus, settings } from '../core/store'
import type { VizMode } from '../core/types'
import { VIZ_IDS, hasViz } from './modes'

export const AUTO_CYCLE_MS = 20_000

/** Mode `steps` away from `cur`, wrapping. Pure. */
export function stepMode(cur: VizMode, dir: 1 | -1): VizMode {
  const i = VIZ_IDS.indexOf(cur)
  const n = VIZ_IDS.length
  return VIZ_IDS[(((i < 0 ? 0 : i) + dir) % n + n) % n]
}

function setMode(m: VizMode): void {
  if (settings.peek().vizMode === m) return
  settings.value = { ...settings.peek(), vizMode: m }
}

let timer: ReturnType<typeof setInterval> | undefined

function startTimer(): void {
  clearInterval(timer)
  timer = undefined
  if (!settings.peek().vizAutoCycle) return
  timer = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return
    setMode(stepMode(settings.peek().vizMode, 1))
  }, AUTO_CYCLE_MS)
}

/** Step the session mode (settings.vizMode, never saved) forward/backward. A manual step restarts the auto-cycle countdown. */
export function cycleViz(dir: 1 | -1): void {
  const next = stepMode(settings.peek().vizMode, dir)
  setMode(next)
  // Status line only: the mode is on screen already, so a phone shows no toast over it.
  setStatus(`visualizer: ${next}`, 'info', { quiet: true })
  log('viz', `mode ${next}`, 'debug')
  startTimer()
}

/** Save `id` (the mode on screen when omitted) as the Visualizer the Station page and full screen open with, and show it. Nothing else saves a mode. */
export function setVizDefault(id: string = settings.peek().vizMode): void {
  if (!hasViz(id)) return
  settings.value = { ...settings.peek(), vizDefault: id, vizMode: id }
  setStatus(`${id} is now your default Visualizer`, 'ok')
  log('viz', `default ${id}`, 'debug')
}

export function toggleAutoCycle(): void {
  const on = !settings.peek().vizAutoCycle
  settings.value = { ...settings.peek(), vizAutoCycle: on }
  setStatus(`auto-cycle ${on ? `on (every ${AUTO_CYCLE_MS / 1000}s)` : 'off'}`)
  log('viz', `auto-cycle ${on ? 'on' : 'off'}`, 'debug')
}

// Follows the setting however it changes (key, `:viz`, imported state).
const autoOn = computed(() => settings.value.vizAutoCycle)
effect(() => {
  void autoOn.value
  startTimer()
})
