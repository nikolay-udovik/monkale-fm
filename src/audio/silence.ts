// A browser that plays the stream but hands the page no audio data: the graph is set up, its AudioContext runs, the Station
// allows access, yet the analyser reads pure silence (iPhone Safari does this with some live streams). The Visualizer would
// stay empty with no word why. Once a second, while such a Station plays, look at the analyser; after SILENT_AFTER_S seconds of
// nothing but silence, say so (the Visualizer shows a note, Diagnostics gets one line). Any sound clears it.
import { signal } from '@preact/signals'
import { nowPlaying } from '../core/store'
import { log } from '../core/log'
import { getGraph } from './graph'

/** Seconds of unbroken digital silence on a playing, accessible stream before it counts as "no audio data". */
export const SILENT_AFTER_S = 6

/** True while the playing Station's audio data is silent although it should be there. */
export const noAudioData = signal(false)

let buf: Uint8Array<ArrayBuffer> | null = null
let quiet = 0
let station: string | undefined

function clear(): void {
  quiet = 0
  if (noAudioData.peek()) noAudioData.value = false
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
  if (++quiet === SILENT_AFTER_S) {
    noAudioData.value = true
    log('audio', `analyser: no audio data for ${SILENT_AFTER_S} s while playing (AudioContext ${g.ctx.state}): the browser does not hand this stream's audio to the page`, 'warn')
  }
}

let timer: ReturnType<typeof setInterval> | undefined
export function startSilenceWatch(): void {
  if (timer === undefined) timer = setInterval(silenceTick, 1000)
}
