// Web Audio graph, the two persistent <audio> elements, and the shared playback state.
// Spec §5: MediaElementSource -> preamp -> 10 biquads -> analyser -> volume -> destination (+ recording tap).
import { EQ_BANDS } from '../core/types'
import type { AudioAccess } from '../core/types'
import { nowPlaying } from '../core/store'
import { log } from '../core/log'
import { plainAudio } from './plain'

export interface Graph {
  ctx: AudioContext
  preamp: GainNode
  filters: BiquadFilterNode[]
  analyser: AnalyserNode
  /** Left and right level analysers (ChannelSplitter after the EQ), small FFT: time-domain reads only. */
  stereo: StereoTap
  volume: GainNode
  /** Post-volume tap for Recording. */
  recDest: MediaStreamAudioDestinationNode
}

/** Two small analysers, one per channel. */
export type StereoTap = [left: AnalyserNode, right: AnalyserNode]

/** Per-channel level window: 1024 samples is about 21 ms at 48 kHz, enough for a steady RMS and cheap to copy. */
export const STEREO_FFT = 1024

/**
 * Split `from` into left and right level analysers. A mono source is upmixed to both channels first
 * (explicit 2-channel "speakers" mix), so L and R read the same instead of R reading silence.
 */
export function createStereoTap(ctx: BaseAudioContext, from: AudioNode): { tap: StereoTap; nodes: AudioNode[] } {
  const mix = ctx.createGain()
  mix.channelCount = 2
  mix.channelCountMode = 'explicit'
  mix.channelInterpretation = 'speakers'
  const split = ctx.createChannelSplitter(2)
  const l = ctx.createAnalyser()
  const r = ctx.createAnalyser()
  for (const a of [l, r]) {
    a.fftSize = STEREO_FFT
    a.smoothingTimeConstant = 0
  }
  from.connect(mix)
  mix.connect(split)
  split.connect(l, 0)
  split.connect(r, 1)
  return { tap: [l, r], nodes: [mix, split, l, r] }
}

export interface Elements {
  /** crossOrigin="anonymous", wired into the graph. */
  cors: HTMLAudioElement
  /** Plain element, never touches Web Audio. */
  opaque: HTMLAudioElement
}

/** Which element currently plays, or null. */
export const playback: { kind: 'cors' | 'opaque' | null } = { kind: null }

let els: Elements | null = null
let graph: Graph | null = null
let graphFailed = false

export function elements(): Elements {
  if (els) return els
  const cors = document.createElement('audio')
  cors.crossOrigin = 'anonymous'
  cors.preload = 'none'
  const opaque = document.createElement('audio')
  opaque.preload = 'none'
  els = { cors, opaque }
  return els
}

export function elementFor(kind: 'cors' | 'opaque'): HTMLAudioElement {
  return elements()[kind]
}

/** Create (once) and return the graph. Call from a user gesture; resumes a suspended context. */
export function ensureGraph(): Graph | null {
  if (plainAudio.peek()) return null // iPhone, iPad: no Web Audio at all (see plain.ts)
  if (graph) {
    if (graph.ctx.state === 'suspended') void graph.ctx.resume().catch(() => {})
    return graph
  }
  if (graphFailed) return null
  try {
    const Ctor: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctor({ latencyHint: 'playback' })
    const src = ctx.createMediaElementSource(elements().cors)
    const preamp = ctx.createGain()
    const filters = EQ_BANDS.map((f, i) => {
      const b = ctx.createBiquadFilter()
      b.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking'
      b.frequency.value = f
      b.Q.value = 1.1
      b.gain.value = 0
      return b
    })
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 4096
    analyser.smoothingTimeConstant = 0.3 // light: the Visualizer does its own attack/release
    const volume = ctx.createGain()
    const recDest = ctx.createMediaStreamDestination()
    let node: AudioNode = src
    for (const n of [preamp, ...filters, analyser, volume]) {
      node.connect(n)
      node = n
    }
    volume.connect(ctx.destination)
    volume.connect(recDest)
    const { tap: stereo } = createStereoTap(ctx, analyser)
    graph = { ctx, preamp, filters, analyser, stereo, volume, recDest }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    log('audio', `audio graph ready (${ctx.sampleRate} Hz, state ${ctx.state})`)
    ctx.addEventListener('statechange', () => log('audio', `AudioContext ${ctx.state}`, ctx.state === 'closed' ? 'warn' : 'info'))
    return graph
  } catch (e) {
    graphFailed = true
    log('audio', `Web Audio unavailable: ${String(e)}`, 'error')
    return null
  }
}

export function getGraph(): Graph | null {
  return graph
}

/** Derive nowPlaying.access from what is playing. */
export function recomputeAccess(): void {
  let a: AudioAccess = 'none'
  if (playback.kind === 'cors') a = 'cors'
  else if (playback.kind === 'opaque') a = 'opaque'
  const np = nowPlaying.peek()
  if (np.access !== a) nowPlaying.value = { ...np, access: a }
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20)
}
