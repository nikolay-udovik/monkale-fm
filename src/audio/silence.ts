// A playing stream whose audio is pure silence: the graph is set up, its AudioContext runs, the Station allows access, yet the
// analyser reads nothing. Mostly a stream that stalled without an event (the engine reconnects it after SILENT_STALL_MS), or a
// Station sending silence. (iPhone and iPad have no graph at all, see plain.ts, so this never fires there; user, 2026-12-28: the
// note blamed Safari on iPhone on a PC.) The Visualizer would stay empty with no word why. Once a second, while such a Station plays, look at the analyser; after SILENT_AFTER_S seconds of
// nothing but silence, say so (the Visualizer shows a note, Diagnostics gets one line). Any sound clears it.
import { signal } from '@preact/signals'
import { nowPlaying } from '../core/store'
import { log } from '../core/log'
import { elements, getGraph } from './graph'

/** Seconds of unbroken digital silence on a playing, accessible stream before it counts as "no audio data". */
export const SILENT_AFTER_S = 6

/** True while the playing Station's audio data is silent although it should be there. */
export const noAudioData = signal(false)

/** While `noAudioData`: true when the stream's time is stuck too (a stall: the engine reconnects it), false when the time moves
 *  but the page gets no sound (a browser that keeps a stream's audio from Web Audio; Safari on a Mac can). */
export const silenceStalled = signal(false)

let buf: Uint8Array<ArrayBuffer> | null = null
let quiet = 0
let station: string | undefined
let lastTime = -1
let stuckTicks = 0

function mediaTime(): number {
  try {
    return elements().cors.currentTime
  } catch {
    return -1
  }
}

function clear(): void {
  quiet = 0
  stuckTicks = 0
  lastTime = -1
  if (noAudioData.peek()) noAudioData.value = false
  if (silenceStalled.peek()) silenceStalled.value = false
}

/** One check. Exported for tests; the app calls it once a second (startSilenceWatch). */
export function silenceTick(): void {
  const g = getGraph()
  const np = nowPlaying.peek()
  if (np.station?.uuid !== station) {
    station = np.station?.uuid
    clear()
  }
  if (!g || np.state !== 'playing' || np.access !== 'cors' || g.ctx.state !== 'running') return clear()
  if (!buf || buf.length !== g.analyser.fftSize) buf = new Uint8Array(g.analyser.fftSize)
  g.analyser.getByteTimeDomainData(buf)
  for (let i = 0; i < buf.length; i++) if (buf[i] !== 128) return clear()
  const t = mediaTime()
  stuckTicks = t === lastTime ? stuckTicks + 1 : 0
  lastTime = t
  // Stuck for most of the silent stretch: a stall, not a browser that withholds the sound.
  const stalled = stuckTicks >= SILENT_AFTER_S - 2
  if (silenceStalled.peek() !== stalled) silenceStalled.value = stalled
  if (++quiet === SILENT_AFTER_S) {
    noAudioData.value = true
    log('audio', `analyser: silence for ${SILENT_AFTER_S} s while playing (AudioContext ${g.ctx.state}): ${stalled ? 'the stream stalled' : 'the stream plays but the browser hands the page no sound'}`, 'warn')
  }
}

let timer: ReturnType<typeof setInterval> | undefined
export function startSilenceWatch(): void {
  if (timer === undefined) timer = setInterval(silenceTick, 1000)
}
