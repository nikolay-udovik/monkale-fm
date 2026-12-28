// Playback engine, EQ (the EqView component fills the Station page's Visualizer area), Recording, ICY titles, Media Session. Owner: audio agent. Spec §5.
import { computed, effect } from '@preact/signals'
import { activeTab, eq, nowPlaying, settings, vizFullscreen } from '../core/store'
import { applyVolume, refreshTitles, syncPath } from './engine'
import { applyEqToGraph } from './eq'
import { ensureGraph, getGraph, type StereoTap } from './graph'
import { startSilenceWatch } from './silence'
import { initMediaSession } from './mediasession'
export { EqView, eqOnKey, eqLabel } from './EqView'
export { EqSheet, eqSheetOpen } from './EqSheet'
export { noAudioData, silenceStalled } from './silence'
export { retryInfo, retryLabel, RETRY_DELAYS_MS } from './retry'
export { plainAudio } from './plain'
export { HTTP_ONLY_TEXT } from './ladder'

export { playStation, togglePause, pause, resume, stop, next, prev, setVolume, toggleMute, streamInfo } from './engine'
export type { StreamHeaders } from './icy'
export { playFailures, failureFor, failureTitle, markPlayFailure, clearPlayFailure, type PlayFailure } from './failures'
export { startRecording, stopRecording, toggleRecording, isRecording } from './recorder'
export { EQ_PRESETS, EQ_PRESET_NAMES, setEq, applyPreset, cyclePreset, setBandGain, setPreamp, setEqEnabled, toggleEq } from './eq'
export { saveProfile, loadProfile, renameProfile, deleteProfile, findProfile, activeProfile, profileModified, mergeProfiles, isReservedName } from './eq'
export { exportEqProfiles, buildEqProfilesFile, eqProfilesFilename, parseEqProfilesFile, isEqProfilesFile, EQ_FILE_KIND, type EqProfilesFile } from './eqFile'

/** Analyser for whatever access is active (the cors graph), else null. */
export function getAnalyser(): AnalyserNode | null {
  const access = nowPlaying.value.access
  if (access === 'cors') return getGraph()?.analyser ?? null
  return null
}

/** Left and right level analysers (small FFT, for true stereo VU) for whatever access is active, else null. */
export function getStereoAnalysers(): StereoTap | null {
  const access = nowPlaying.value.access
  if (access === 'cors') return getGraph()?.stereo ?? null
  return null
}

/** Create or resume the AudioContext. Call from a user gesture (touchend or click on iOS). */
export function unlockAudio(): void {
  const g = getGraph()
  if (!g) {
    ensureGraph()
    return
  }
  if (g.ctx.state === 'suspended') void g.ctx.resume().catch(() => {})
}

/**
 * Touch devices only: resume the AudioContext on the first touch, so later plays (lock-screen next/prev, auto-advance)
 * are not held back by the autoplay rules. Keeps trying until the context runs, then lets go.
 */
export function unlockAudioOnTouch(): void {
  if (typeof window === 'undefined' || !(navigator.maxTouchPoints > 0 || 'ontouchstart' in window)) return
  const events = ['touchend', 'click'] as const
  const off = () => events.forEach((e) => window.removeEventListener(e, kick, true))
  const kick = () => {
    unlockAudio()
    if (getGraph()?.ctx.state === 'running') off()
  }
  events.forEach((e) => window.addEventListener(e, kick, { capture: true, passive: true }))
}

let inited = false

/** Boot hook: wire store effects (volume, eq, media session). Call once. */
export function initAudio(): void {
  startSilenceWatch()
  if (inited) return
  inited = true
  effect(() => {
    void settings.value.volume
    void settings.value.muted
    applyVolume()
  })
  const access = computed(() => nowPlaying.value.access)
  effect(() => {
    void eq.value
    void access.value
    applyEqToGraph()
  })
  // Only the fetchTitles flag: reading `settings.value.fetchTitles` directly would subscribe to every setting,
  // and each volume step would then restart the ICY connection.
  const fetchTitles = computed(() => settings.value.fetchTitles)
  effect(() => {
    void fetchTitles.value
    refreshTitles()
  })
  // iOS: the page going hidden (lock) or a Visualizer/EQ coming on screen can change which element plays.
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', syncPath)
  effect(() => {
    void activeTab.value
    void vizFullscreen.value
    syncPath()
  })
  initMediaSession()
}
