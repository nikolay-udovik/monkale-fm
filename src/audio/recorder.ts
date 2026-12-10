// Recording: MediaRecorder on the post-volume tap (cors) (cors streams only). Spec §5.
import { nowPlaying, setStatus } from '../core/store'
import { log } from '../core/log'
import { downloadBlob, slug, stamp } from '../core/util'
import { getGraph } from './graph'

/** mime preference order, with the file extension each one gets. */
export const MIME_PREFERENCE: ReadonlyArray<{ mime: string; ext: string }> = [
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
  { mime: 'audio/mp4', ext: 'm4a' },
]

/** First supported mime from the preference list. */
export function pickMime(isSupported: (mime: string) => boolean): { mime: string; ext: string } | null {
  return MIME_PREFERENCE.find((m) => isSupported(m.mime)) ?? null
}

/** `monkale-fm_<station-slug>_<YYYYMMDD-HHMMSS>.<ext>` */
export function recordingFileName(stationName: string, ext: string, at: Date = new Date()): string {
  return `monkale-fm_${slug(stationName)}_${stamp(at)}.${ext}`
}

let recorder: MediaRecorder | null = null

export function isRecording(): boolean {
  return recorder !== null && recorder.state !== 'inactive'
}

function setRecordingFlag(on: boolean): void {
  const np = nowPlaying.peek()
  nowPlaying.value = { ...np, recording: on, recordingStartedAt: on ? Date.now() : undefined }
}

/** Returns false (and sets status) when Recording is unavailable. */
export function startRecording(): boolean {
  if (isRecording()) return true
  const np = nowPlaying.peek()
  if (!np.station || np.state === 'idle' || np.state === 'error' || np.state === 'loading') {
    setStatus('Nothing to record: start a Station first', 'warn')
    return false
  }
  let stream: MediaStream | null = null
  if (np.access === 'cors') stream = getGraph()?.recDest.stream ?? null
  if (!stream) {
    setStatus("This Station's stream does not allow recording", 'warn')
    return false
  }
  if (typeof MediaRecorder === 'undefined') {
    setStatus('Recording is not supported in this browser', 'error')
    return false
  }
  const pick = pickMime((m) => MediaRecorder.isTypeSupported(m))
  let rec: MediaRecorder
  try {
    rec = pick ? new MediaRecorder(stream, { mimeType: pick.mime }) : new MediaRecorder(stream)
  } catch (e) {
    setStatus(`Recording failed to start: ${e instanceof Error ? e.message : String(e)}`, 'error')
    return false
  }
  const ext = pick?.ext ?? 'webm'
  const mime = rec.mimeType || pick?.mime || 'audio/webm'
  const chunks: Blob[] = []
  const name = np.station.name
  rec.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data)
  }
  rec.onerror = () => {
    setStatus('Recording error: stopped', 'error')
    stopRecording()
  }
  rec.onstop = () => {
    if (recorder === rec) {
      recorder = null
      setRecordingFlag(false)
    }
    const blob = new Blob(chunks, { type: mime })
    if (blob.size === 0) {
      setStatus('Recording was empty: nothing saved', 'warn')
      return
    }
    const file = recordingFileName(name, ext)
    downloadBlob(blob, file)
    log('audio', `recording saved: ${file} (${Math.round(blob.size / 1024)} KiB, ${mime})`)
    setStatus(`Recording saved: ${file}`, 'ok')
  }
  recorder = rec
  rec.start(1000)
  setRecordingFlag(true)
  log('audio', `recording started (${mime})`)
  setStatus('Recording started', 'ok')
  return true
}

export function stopRecording(): void {
  const rec = recorder
  if (!rec) return
  recorder = null
  setRecordingFlag(false)
  if (rec.state !== 'inactive') {
    try {
      rec.stop()
    } catch {
      /* already stopped */
    }
  }
}

export function toggleRecording(): void {
  if (isRecording()) stopRecording()
  else startRecording()
}
