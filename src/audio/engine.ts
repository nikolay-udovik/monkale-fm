// Playback engine: the play ladder, state machine, queue, history, watchdog, volume. Spec §5.
import type { NowPlaying, Queue, Station } from '../core/types'
import { IDLE_NOW_PLAYING, activeTab, history, nowPlaying, queue, setCursor, setStatus, settings, vizFullscreen } from '../core/store'
import { HISTORY_LIMIT } from '../core/persist'
import { log } from '../core/log'
import { isChromium } from '../core/util'
import { isIOS } from '../ui/install'
import { countClick } from '../api'
import { applyEqToGraph } from './eq'
import { elementFor, elements, ensureGraph, getGraph, playback, recomputeAccess, type Graph } from './graph'
import { ATTEMPT_TIMEOUT_MS, CORS_RECHECK_MS, OWN_RETRY_TIMEOUT_MS, buildCandidates, isHlsStation, mediaErrorText, probeCors, tryOpaqueAfterTimeout, type PathKind } from './ladder'
import { alternateFor, findAlternates, forgetAlternate, rememberAlternate } from './alternates'
import { RECORDING_HANDOFF_WARNING, decidePath } from './handoff'
import { hasNoTitles, titleFields, type StreamHeaders } from './icy'
import { signal } from '@preact/signals'
import { startNowPlaying } from './nowplaying'
import { TITLE_STALE_MS, createTitleKeeper } from './titlekeeper'
import { isRecording, stopRecording } from './recorder'
import { clearPlayFailure, markPlayFailure } from './failures'
import { effectiveVolume, normVolume, volumeText } from './volume'
import { RETRY_DELAYS_MS, retryInfo } from './retry'
import { plainAudio } from './plain'
import { shell } from '../core/shell'
import { chooseTls, orderByTls, rememberTls } from './tls'

type Kind = PathKind
type HlsInstance = InstanceType<typeof import('hls.js').default>

const WATCHDOG_MS = 10_000
const STALE_PAUSE_MS = 20_000
const RETRY_RESET_MS = 60_000
/** A stream counts as stuck when its time has not moved for this long, even with no 'waiting' or 'stalled' event. */
const SILENT_STALL_MS = 12_000
const PROGRESS_TICK_MS = 4_000

interface Active {
  el: HTMLAudioElement
  kind: Kind
  hls: HlsInstance | null
}

type AttemptResult =
  | { ok: true; hls: HlsInstance | null }
  | { ok: false; aborted?: boolean; timeout?: boolean; readyState?: number; blocked?: boolean; reason: string }

/** What one Station listing's URLs came to: it played, or why not (`stop`: the play was cancelled or blocked, nothing more to try). */
/** `own`: why the Station's own listed URL failed, when it was tried (a later https guess failing says less: user, 2026-12-19). */
type StreamResult = { ok: true } | { ok: false; stop: boolean; tried: string[]; reasons: string[]; own?: string }

let gen = 0
let ctl: AbortController | null = null
let active: Active | null = null
let retries = 0
let wdTimer: ReturnType<typeof setTimeout> | undefined
let retryResetTimer: ReturnType<typeof setTimeout> | undefined
/** The next reconnect attempt, while it waits its turn. */
let retryTimer: ReturnType<typeof setTimeout> | undefined
/** Watches that the playing stream's time moves (some streams just stop, with no event). */
let progressTimer: ReturnType<typeof setInterval> | undefined
let pausedAt = 0
let selfPause = false
let stopTitles: (() => void) | null = null
let bound = false
/** The plain element plays only because the page was hidden on iOS (so it may switch back to the graph). */
let handedOff = false
/** Id of the path switch (iOS hand-off) in flight, or 0: the old element's pause is not a Listener pause. */
let switching = 0
let switchSeq = 0
let warnedRecording = false
/** Pending CORS recheck after a fallback to the plain element, and its probe request. */
let recheckTimer: ReturnType<typeof setTimeout> | undefined
let probeCtl: AbortController | null = null
/** The element kind last written to the Diagnostics log (a change is worth a line). */
let loggedKind: Kind | null = null

function patchNow(p: Partial<NowPlaying>): void {
  nowPlaying.value = { ...nowPlaying.peek(), ...p }
}

/** Where the title being reported came from (`icy`, `radiojar`, ...) and its picture, for the keeper's callbacks. */
let titleSource = 'icy'
let titleThumb: string | undefined

/** Keeps a known title on screen until a different one arrives (see titlekeeper.ts). */
const titleKeeper = createTitleKeeper({
  current: () => nowPlaying.peek().title,
  set: (fields) => patchNow({ ...fields, thumb: titleThumb }),
  clear: () => patchNow({ ...titleFields(''), thumb: undefined }),
  note: (event, title) => {
    if (event === 'new') log('audio', `title (${titleSource}): ${title}`)
    else if (event === 'empty-kept') log('audio', `${titleSource}: blank title ignored, keeping "${title}"`, 'debug')
    else if (event === 'stale-cleared') log('audio', `${titleSource}: no title for ${TITLE_STALE_MS / 60_000} min, cleared "${title}"`)
  },
})

// ---------- volume ----------

export function applyVolume(): void {
  const s = settings.peek()
  const v = effectiveVolume(s.volume, s.muted)
  const g = getGraph()
  const e = elements()
  if (g) {
    // The CORS element is wired into the graph: its own volume stays at 1, the GainNode does the work.
    g.volume.gain.setTargetAtTime(v, g.ctx.currentTime, 0.02)
    e.cors.volume = 1
  } else {
    e.cors.volume = v
  }
  // The plain element never touches Web Audio. (iOS Safari ignores element.volume: the hardware keys rule there; `muted`
  // works, so mute goes through it.)
  e.opaque.volume = v
  e.opaque.muted = s.muted
}

/**
 * Set the volume (0..1). Any non-zero volume also unmutes. Announces `vol 60%` in the status line unless told not to; quiet,
 * so a phone shows no toast (its volume bar shows the level).
 */
export function setVolume(v: number, announce = true): void {
  const volume = normVolume(v)
  const s = settings.peek()
  settings.value = { ...s, volume, muted: volume > 0 ? false : s.muted }
  applyVolume()
  if (announce) setStatus(volumeText(volume, settings.peek().muted), 'info', { quiet: true })
}

export function toggleMute(): void {
  const s = settings.peek()
  settings.value = { ...s, muted: !s.muted }
  applyVolume()
  setStatus(volumeText(s.volume, !s.muted), 'info', { quiet: true })
}

// ---------- queue ----------

const QUEUE_TAB: Partial<Record<Queue['source'], string>> = { favorites: 'favorites', search: 'search' }

function syncQueue(station: Station): void {
  const q = queue.peek()
  const i = q.list.findIndex((s) => s.uuid === station.uuid)
  if (i >= 0) {
    if (i !== q.index) queue.value = { ...q, index: i }
  } else {
    queue.value = { source: 'other', list: [station], index: 0 }
  }
}

function step(dir: 1 | -1): void {
  const q = queue.peek()
  if (q.list.length === 0) {
    setStatus('Queue is empty', 'info')
    return
  }
  if (q.list.length === 1 && q.index === 0 && nowPlaying.peek().station) {
    setStatus('Only one Station in the queue', 'info')
    return
  }
  const index = q.index < 0 ? 0 : (q.index + dir + q.list.length) % q.list.length
  const station = q.list[index]!
  const tab = QUEUE_TAB[q.source]
  if (tab) setCursor(tab, index)
  void playStation(station, { ...q, index })
}

export function next(): void {
  step(1)
}
export function prev(): void {
  step(-1)
}

// ---------- element plumbing ----------

function resetElement(el: HTMLAudioElement): void {
  try {
    el.pause()
  } catch {
    /* ignore */
  }
  el.removeAttribute('src')
  try {
    el.load()
  } catch {
    /* ignore */
  }
}

function teardown(): void {
  clearTimeout(wdTimer)
  wdTimer = undefined
  clearTimeout(retryTimer)
  retryTimer = undefined
  clearInterval(progressTimer)
  progressTimer = undefined
  clearTimeout(retryResetTimer)
  retryResetTimer = undefined
  ctl?.abort()
  ctl = null
  clearTimeout(recheckTimer)
  recheckTimer = undefined
  probeCtl?.abort()
  probeCtl = null
  stopTitles?.()
  stopTitles = null
  const a = active
  active = null
  handedOff = false
  switching = 0
  playback.kind = null
  selfPause = true
  if (a?.hls) {
    try {
      a.hls.destroy()
    } catch {
      /* ignore */
    }
  }
  const e = elements()
  resetElement(e.cors)
  resetElement(e.opaque)
  selfPause = false
}

function bindEvents(): void {
  if (bound) return
  bound = true
  window.addEventListener('online', retryNow)
  const e = elements()
  for (const el of [e.cors, e.opaque]) {
    el.addEventListener('playing', () => {
      if (active?.el !== el) return
      clearTimeout(wdTimer)
      wdTimer = undefined
      const np = nowPlaying.peek()
      if (np.state === 'reconnecting' || np.state === 'paused' || np.state === 'loading') patchNow({ state: 'playing' })
    })
    el.addEventListener('pause', () => {
      if (active?.el !== el || selfPause || switching !== 0 || nowPlaying.peek().state !== 'playing') return
      // Paused from outside (media key, headset): mirror it.
      pausedAt = Date.now()
      stopTitles?.()
      stopTitles = null
      titleKeeper.cancel()
      patchNow({ state: 'paused' })
    })
    for (const ev of ['waiting', 'stalled'] as const) el.addEventListener(ev, () => startWatchdog(el))
    el.addEventListener('error', () => {
      if (active?.el !== el) return
      reconnect(mediaErrorText(el.error?.code, el.src))
    })
    el.addEventListener('ended', () => {
      if (active?.el === el) reconnect('stream ended')
    })
  }
}

function startWatchdog(el: HTMLAudioElement): void {
  if (active?.el !== el || wdTimer || el.paused) return
  const t0 = el.currentTime
  wdTimer = setTimeout(() => {
    wdTimer = undefined
    if (active?.el !== el || el.paused) return
    if (el.readyState >= 3 && el.currentTime - t0 > 0.3) return // a stray 'stalled' while audio flows
    reconnect('stalled for 10 s')
  }, WATCHDOG_MS)
}

/**
 * The stream dropped: try the Station again, up to RETRY_DELAYS_MS.length times, waiting longer before each attempt (a
 * short network blip is ridden out); give up with an error after the last. The count starts again after a minute of good
 * playback. The player says "retrying… n/5" meanwhile.
 */
function reconnect(reason: string): void {
  const st = nowPlaying.peek().station
  if (!st) return
  clearTimeout(retryTimer)
  retryTimer = undefined
  const of = RETRY_DELAYS_MS.length
  if (retries >= of) {
    log('audio', `giving up after ${of} retries: ${reason}`, 'warn')
    fail(st, reason) // says it dropped and was retried
    return
  }
  const wait = RETRY_DELAYS_MS[retries]!
  retries++
  retryInfo.value = { n: retries, of }
  log('audio', `retrying ${retries}/${of}${wait ? ` in ${wait / 1000} s` : ''}: ${reason}`, 'warn')
  patchNow({ state: 'reconnecting', error: undefined })
  const token = gen
  if (wait === 0) return void begin(st, true)
  retryTimer = setTimeout(() => {
    retryTimer = undefined
    if (token === gen && nowPlaying.peek().state === 'reconnecting') void begin(st, true)
  }, wait)
}

/** Back online while a retry waits its turn: try now. */
function retryNow(): void {
  if (!retryTimer || nowPlaying.peek().state !== 'reconnecting') return
  const st = nowPlaying.peek().station
  clearTimeout(retryTimer)
  retryTimer = undefined
  if (st) {
    log('audio', 'back online: retrying now')
    void begin(st, true)
  }
}

/** While playing, check that the stream's time moves; stuck for SILENT_STALL_MS with no event is a drop too. */
function watchProgress(el: HTMLAudioElement): void {
  clearInterval(progressTimer)
  let last = el.currentTime
  let since = Date.now()
  progressTimer = setInterval(() => {
    if (active?.el !== el || el.paused || nowPlaying.peek().state !== 'playing') {
      last = el.currentTime
      since = Date.now()
      return
    }
    if (el.currentTime !== last) {
      last = el.currentTime
      since = Date.now()
    } else if (Date.now() - since >= SILENT_STALL_MS) {
      clearInterval(progressTimer)
      progressTimer = undefined
      reconnect(`no audio for ${SILENT_STALL_MS / 1000} s`)
    }
  }, PROGRESS_TICK_MS)
}

function fail(station: Station, reason: string): void {
  // An attempt of a reconnect failed: the next one, if any are left, rather than giving up now.
  const retrying = nowPlaying.peek().state === 'reconnecting' && nowPlaying.peek().station?.uuid === station.uuid
  if (retrying && retries < RETRY_DELAYS_MS.length) {
    reconnect(reason)
    return
  }
  if (retrying) reason = `Stream dropped, ${RETRY_DELAYS_MS.length} retries failed: ${reason}`
  retryInfo.value = null
  markPlayFailure(station.uuid, reason)
  teardown()
  titleKeeper.cancel()
  loggedKind = null
  recomputeAccess()
  // The error belongs to this Station: nothing of an earlier title or play stays on screen.
  patchNow({ station, state: 'error', error: reason, title: undefined, artist: undefined, track: undefined, thumb: undefined, startedAt: undefined, playingUrl: undefined })
  setStatus(`${station.name}: ${reason}`, 'error')
}

// ---------- ICY titles ----------

/** What the playing stream says about itself (its ICY headers), for the Station it came from. Null until a stream sends any. */
export const streamInfo = signal<(StreamHeaders & { uuid: string }) | null>(null)

export function refreshTitles(): void {
  stopTitles?.()
  stopTitles = null
  const np = nowPlaying.peek()
  if (!np.station || !np.playingUrl || np.state === 'paused') return
  if (!settings.peek().fetchTitles) {
    if (np.title || np.artist || np.track || np.thumb) patchNow({ title: undefined, artist: undefined, track: undefined, thumb: undefined })
    return
  }
  // A title may only land on the play (token) and Station it was fetched for.
  const token = gen
  const uuid = np.station.uuid
  // ICY first (needs a CORS stream); when it is not available the stream host's own now-playing API is asked.
  stopTitles = startNowPlaying({
    station: np.station,
    urls: [...new Set([np.playingUrl, np.station.url])],
    icy: np.access === 'cors' && !hasNoTitles(uuid),
    onTitle: (t, source, thumb) => {
      if (token !== gen || nowPlaying.peek().station?.uuid !== uuid) return
      titleSource = source
      titleThumb = thumb
      titleKeeper.report(t)
    },
    onHeaders: (h) => {
      if (token !== gen || nowPlaying.peek().station?.uuid !== uuid) return
      streamInfo.value = { ...h, uuid }
    },
  })
}

// ---------- the ladder ----------

async function loadHls(el: HTMLAudioElement, url: string, onFatal: (why: string) => void): Promise<HlsInstance> {
  const mod = await import('hls.js/light')
  const Hls = mod.default
  if (!Hls.isSupported()) throw new Error('HLS is not supported in this browser')
  const hls = new Hls({ lowLatencyMode: false, enableWorker: true })
  hls.on(Hls.Events.ERROR, (_e, data) => {
    if (data.fatal) onFatal(`HLS ${data.type}: ${data.details}`)
  })
  hls.on(Hls.Events.MANIFEST_PARSED, () => {
    el.play().catch(() => {})
  })
  hls.loadSource(url)
  hls.attachMedia(el)
  return hls
}

function attempt(kind: Kind, url: string, hlsStation: boolean, signal: AbortSignal, onLate: (why: string) => void, upgraded = false, timeoutMs = ATTEMPT_TIMEOUT_MS): Promise<AttemptResult> {
  const el = elementFor(kind)
  resetElement(el)
  return new Promise<AttemptResult>((resolve) => {
    let done = false
    let hls: HlsInstance | null = null
    const cleanup = () => {
      clearTimeout(timer)
      el.removeEventListener('playing', onPlaying)
      el.removeEventListener('error', onError)
      signal.removeEventListener('abort', onAbort)
    }
    const finish = (r: AttemptResult) => {
      if (done) return
      done = true
      cleanup()
      if (!r.ok) {
        try {
          hls?.destroy()
        } catch {
          /* ignore */
        }
        hls = null
        selfPause = true
        resetElement(el)
        selfPause = false
      }
      resolve(r.ok ? { ok: true, hls } : r)
    }
    const onPlaying = () => finish({ ok: true, hls })
    const onError = () => finish({ ok: false, reason: mediaErrorText(el.error?.code, url, upgraded) })
    const onAbort = () => finish({ ok: false, aborted: true, reason: 'cancelled' })
    const timer = setTimeout(
      // readyState is read here: finish() resets the element, which zeroes it.
      () => finish({ ok: false, timeout: true, readyState: el.readyState, reason: `no audio within ${timeoutMs / 1000} s` }),
      timeoutMs,
    )
    if (signal.aborted) return onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
    el.addEventListener('playing', onPlaying)
    el.addEventListener('error', onError)

    const play = () =>
      el.play().catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'NotAllowedError') {
          finish({ ok: false, blocked: true, reason: 'browser blocked autoplay: press a key, then play again' })
        }
        // AbortError etc.: the 'error'/'playing' events or the timer decide.
      })

    if (hlsStation && !nativeHls()) {
      loadHls(el, url, (why) => {
        if (done) onLate(why)
        else finish({ ok: false, reason: why })
      })
        .then((h) => {
          if (done) h.destroy()
          else hls = h
        })
        .catch((e) => finish({ ok: false, reason: e instanceof Error ? e.message : String(e) }))
    } else {
      el.src = url
      void play()
    }
  })
}

function nativeHls(): boolean {
  return !!elements().opaque.canPlayType('application/vnd.apple.mpegurl')
}

async function ladder(station: Station, token: number, signal: AbortSignal, reconnecting: boolean): Promise<void> {
  // A listing that played for this Station earlier in the session goes first.
  const known = alternateFor(station.uuid)
  if (known) {
    const r = await tryListing(station, known, token, signal, reconnecting)
    if (token !== gen) return
    if (r.ok) return playingAlternate(station, known)
    if (r.stop) return
    forgetAlternate(station.uuid)
    log('audio', `${station.name}: the listing that worked before (${known.url}) failed, trying the listed stream`, 'warn')
  }
  const first = await tryListing(station, station, token, signal, reconnecting)
  if (token !== gen || first.ok || first.stop) return

  // Every URL of the chosen listing failed: other Radio Browser listings of the same Station may still play.
  setStatus(`${station.name}: its listed stream failed, looking for another listing`, 'info')
  const triedUrls = [station.url, ...first.tried, ...(known ? [known.url] : [])]
  const alts = (
    await findAlternates(station, triedUrls, signal).catch((e) => {
      log('audio', `${station.name}: alternate lookup failed: ${e instanceof Error ? e.message : String(e)}`, 'debug')
      return [] as Station[]
    })
  ).filter((a) => a.uuid !== known?.uuid)
  if (token !== gen) return
  let others = 0
  for (const alt of alts) {
    log('audio', `${station.name}: trying another listing ${alt.name} (${alt.uuid}) ${alt.url}`)
    others++
    const r = await tryListing(station, alt, token, signal, reconnecting)
    if (token !== gen) return
    if (r.ok) {
      rememberAlternate(station.uuid, alt)
      return playingAlternate(station, alt)
    }
    if (r.stop) return
  }
  const n = first.tried.length
  const head = n === 0 ? (first.reasons[0] ?? 'no playable URL') : `Could not play (${n > 1 ? `${n} URLs tried` : '1 URL tried'}): ${first.own ?? first.reasons.at(-1) ?? 'no route'}`
  fail(station, others > 0 ? `${head} · ${others} other listing${others > 1 ? 's' : ''} tried too` : head)
}

/** `host[:port]` of a URL, lower case; '' when it does not parse. */
function hostOf(url: string): string {
  try {
    return new URL(url.trim()).host.toLowerCase()
  } catch {
    return ''
  }
}

/** One listing's ladder: its URLs, each on the CORS element, then the plain one. `owner` is the Station the Listener chose. */
async function tryListing(owner: Station, listing: Station, token: number, signal: AbortSignal, reconnecting: boolean): Promise<StreamResult> {
  const built = buildCandidates(listing.url, shell ? 'http:' : location.protocol) // a Shell has no mixed-content rule: http plays too
  const skipped = built.skipped
  let urls = built.urls
  // A Shell, an http-listed Station: https first when its server offers it (remembered per server; the first time a quick
  // check gets a one-second head start, then the listed http address plays).
  const tlsHost = shell && /^http:/i.test(listing.url.trim()) ? hostOf(listing.url) : ''
  if (tlsHost && urls.some((u) => /^https:/i.test(u))) {
    const pref = await chooseTls(tlsHost, urls.filter((u) => /^https:/i.test(u)), signal)
    if (token !== gen) return { ok: false, stop: true, tried: [], reasons: [] }
    urls = orderByTls(urls, pref)
  }
  if (urls.length === 0) {
    log('audio', `${listing.name}: ${skipped}`, 'warn')
    return { ok: false, stop: false, tried: [], reasons: [skipped ?? 'no playable URL'] }
  }
  const upgraded = /^http:/i.test(listing.url) && urls.every((u) => /^https:/i.test(u))
  const hlsStation = isHlsStation(listing)
  // Safari zeroes Web Audio on HLS (WebKit 180696): play it plain.
  let kinds: Kind[] = ['cors', 'opaque']
  if (hlsStation) kinds = nativeHls() ? (isChromium() ? kinds : ['opaque']) : ['cors']
  if (!ensureGraph()) kinds = kinds.filter((k) => k !== 'cors')
  // iOS, page hidden (phone locked: lock-screen next, reconnect): Web Audio would be silent, so start on the plain element.
  const plainForLock = kinds.includes('cors') && !isRecording() && decidePath({ ...pathInput(), path: 'cors' }) === 'to-plain'
  if (plainForLock) {
    kinds = ['opaque']
    log('audio', 'iOS: page is hidden, starting on the plain audio element')
  }
  applyEqToGraph()
  applyVolume()

  const reasons: string[] = []
  // The listed URL itself is tried first when it can play here (a Shell, an http page): its last failure is the one worth showing.
  let own: string | undefined
  const listed = (() => {
    try {
      return new URL(listing.url.trim()).href
    } catch {
      return ''
    }
  })()
  let corsFailure: string | null = null
  let ownRetried = false
  for (const [ui, url] of urls.entries()) {
    for (let ki = 0; ki < kinds.length; ki++) {
      const kind = kinds[ki]!
      const t0 = performance.now()
      // The listed URL's second try, after it timed out once, waits longer (OWN_RETRY_TIMEOUT_MS).
      const retryingOwn = ownRetried && url === listed
      let r = await attempt(kind, url, hlsStation, signal, (why) => {
        if (token === gen) reconnect(why)
      }, upgraded, retryingOwn ? OWN_RETRY_TIMEOUT_MS : ATTEMPT_TIMEOUT_MS)
      if (!r.ok && r.timeout && url === listed && !ownRetried && token === gen) {
        // A slow server, not a refusal: the Station's own address gets one more, longer try before any guess.
        ownRetried = true
        log('audio', `${kind} attempt timed out for ${url}: one more try, ${OWN_RETRY_TIMEOUT_MS / 1000} s`, 'info')
        r = await attempt(kind, url, hlsStation, signal, (why) => {
          if (token === gen) reconnect(why)
        }, upgraded, OWN_RETRY_TIMEOUT_MS)
      }
      if (token !== gen) return { ok: false, stop: true, tried: urls, reasons }
      const ms = Math.round(performance.now() - t0)
      if (r.ok) {
        log('audio', `${kind} playing ${url}`, 'info', ms)
        // Only an https success is news: http often plays only because the https check was still running (a server that
        // answers https in 1.5 s), and that check remembers its own answer when it comes.
        if (tlsHost && /^https:/i.test(url)) rememberTls(tlsHost, 'https')
        onSuccess(owner, kind, url, r.hls, reconnecting, plainForLock, kind === 'opaque' ? corsFailure : null)
        return { ok: true }
      }
      log('audio', `${kind} attempt failed for ${url}: ${r.reason}`, 'warn', ms)
      if (kind === 'cors') corsFailure = r.reason
      reasons.push(`${new URL(url).host} ${kind}: ${r.reason}`)
      if (url === listed) own = reasons.at(-1)
      if (r.blocked) {
        fail(owner, r.reason)
        return { ok: false, stop: true, tried: urls, reasons }
      }
      // A timeout is usually a network problem (the opaque try would hang too), unless this is the
      // last URL or the element had data: then the opaque element gets its turn.
      if (r.timeout && !tryOpaqueAfterTimeout(ui === urls.length - 1, r.readyState ?? 0)) break
    }
  }
  return { ok: false, stop: false, tried: urls, reasons, own }
}

/** The Listener's Station plays through another listing: say so (the Station itself stays what was chosen, in Favorites, History and presence). */
function playingAlternate(station: Station, alt: Station): void {
  const url = nowPlaying.peek().playingUrl ?? alt.url
  let host = url
  try {
    host = new URL(url).host
  } catch {
    /* keep the raw text */
  }
  log('audio', `${station.name}: listed stream ${station.url} failed, playing another listing ${alt.url} (${alt.name}, ${alt.uuid})`, 'warn')
  setStatus(`${station.name}: its listed stream failed · playing another listing (${host})`, 'warn')
}

/** Resume a suspended AudioContext; when the browser still holds it back, tell the Listener and retry on the next gesture. */
function kickContext(g: Graph): void {
  void g.ctx.resume().catch(() => {})
  setTimeout(() => {
    if (g.ctx.state === 'running' || active?.kind !== 'cors') return
    setStatus('Audio is waiting for a key press or click (browser autoplay rule)', 'warn')
    const kick = () => void g.ctx.resume().catch(() => {})
    window.addEventListener('pointerdown', kick, { once: true })
    window.addEventListener('keydown', kick, { once: true })
  }, 600)
}

/** One Diagnostics line when the element that plays (and with it the Visualizer's access) changes. */
function logPipeline(kind: Kind, corsFailure: string | null): void {
  const ctx = getGraph()?.ctx.state ?? 'no graph'
  if (kind === 'opaque' && corsFailure) {
    log('audio', `pipeline: CORS attempt failed (${corsFailure}), playing on the plain element: no Visualizer, EQ or Recording (AudioContext ${ctx})`, 'warn')
  } else if (kind !== loggedKind) {
    log('audio', `pipeline: ${loggedKind ?? 'none'} -> ${kind === 'cors' ? 'graph (cors)' : 'plain element (opaque)'} (AudioContext ${ctx})`)
  }
  loggedKind = kind
}

function onSuccess(
  station: Station,
  kind: Kind,
  url: string,
  hls: HlsInstance | null,
  reconnecting: boolean,
  plainForLock = false,
  corsFailure: string | null = null,
): void {
  active = { el: elementFor(kind), kind, hls }
  retryInfo.value = null
  watchProgress(active.el)
  handedOff = plainForLock && kind === 'opaque'
  playback.kind = kind
  pausedAt = 0
  clearPlayFailure(station.uuid)
  patchNow({ station, state: 'playing', error: undefined, playingUrl: url, startedAt: Date.now() })
  recomputeAccess()
  logPipeline(kind, corsFailure)
  // The CORS attempt may have failed for a passing reason (a 503, a timeout, a busy server). Look again soon.
  if (kind === 'opaque' && corsFailure && !hls) scheduleCorsRecheck(gen, 0)
  applyEqToGraph()
  clearTimeout(retryResetTimer)
  retryResetTimer = setTimeout(() => (retries = 0), RETRY_RESET_MS)
  if (kind === 'cors') {
    const g = getGraph()
    if (g) kickContext(g)
  }
  if (!reconnecting) {
    // Library → Recent, unless it is off (Settings → Data → Recent Stations)
    if (settings.peek().recentOn) history.value = [{ station, playedAt: Date.now() }, ...history.peek().filter((h) => h.station.uuid !== station.uuid)].slice(
      0,
      HISTORY_LIMIT,
    )
    countClick(station.uuid)
  }
  refreshTitles()
  syncPath() // the page may have been hidden while the ladder ran
}

async function begin(station: Station, reconnecting: boolean): Promise<void> {
  const token = ++gen
  teardown()
  bindEvents()
  const c = new AbortController()
  ctl = c
  if (reconnecting) {
    patchNow({ state: 'reconnecting', error: undefined })
  } else {
    stopRecording()
    titleKeeper.cancel()
    loggedKind = null
    nowPlaying.value = {
      ...IDLE_NOW_PLAYING,
      station,
      state: 'loading',
      recording: false,
    }
  }
  recomputeAccess()
  try {
    await ladder(station, token, c.signal, reconnecting)
  } catch (e) {
    if (token === gen) fail(station, e instanceof Error ? e.message : String(e))
  }
}

export async function playStation(
  station: Station,
  q?: { source: Queue['source']; list: Station[]; index: number },
): Promise<void> {
  retries = 0
  retryInfo.value = null
  if (q) queue.value = { source: q.source, list: q.list, index: q.index }
  else syncQueue(station)
  log('audio', `play ${station.name} (${station.url})`)
  ensureGraph() // inside the user gesture: creates and resumes the AudioContext
  await begin(station, false)
}

// ---------- transport ----------

export function pause(): void {
  const np = nowPlaying.peek()
  if (!active || (np.state !== 'playing' && np.state !== 'reconnecting')) return
  selfPause = true
  active.el.pause()
  selfPause = false
  clearTimeout(wdTimer)
  wdTimer = undefined
  pausedAt = Date.now()
  stopTitles?.()
  stopTitles = null
  titleKeeper.cancel()
  patchNow({ state: 'paused' })
}

export function resume(): void {
  const np = nowPlaying.peek()
  if (np.state === 'paused' && active) {
    ensureGraph()
    if (Date.now() - pausedAt > STALE_PAUSE_MS && np.station) {
      // A paused live stream is stale: rejoin it at the live edge.
      retries = 0
      if (plainAudio.peek() && active.kind === 'opaque' && !active.hls && np.playingUrl) {
        // iPhone, iPad: on the same element, right inside the press. The lock screen's Play allows play() only there; a fresh
        // ladder (it tears the elements down first) started it too late, and Play did nothing after a pause.
        const el = active.el
        el.src = np.playingUrl
        pausedAt = 0
        patchNow({ state: 'loading' }) // the 'playing' event says when it plays
        el.play().catch((e) => {
          log('audio', `resume at the live edge failed: ${String(e)}`, 'warn')
          if (active?.el === el) reconnect('resume failed')
        })
        refreshTitles()
        return
      }
      void begin(np.station, true)
      return
    }
    if (active.kind === 'cors' && decidePath({ ...pathInput(), path: 'cors' }) === 'to-plain') {
      // iOS, locked: start straight on the plain element instead of waking the (silent) graph path first.
      patchNow({ state: 'playing' })
      void switchPath('opaque', 'resume while hidden')
      return
    }
    active.el.play().catch((e) => log('audio', `resume failed: ${String(e)}`, 'warn'))
    patchNow({ state: 'playing' })
    refreshTitles()
    syncPath()
  } else if ((np.state === 'idle' || np.state === 'error') && np.station) {
    void playStation(np.station, queue.peek())
  }
}

export function togglePause(): void {
  const s = nowPlaying.peek().state
  if (s === 'paused' || s === 'idle' || s === 'error') resume()
  else pause()
}

export function stop(): void {
  gen++
  teardown()
  retryInfo.value = null
  titleKeeper.cancel()
  loggedKind = null
  stopRecording()
  retries = 0
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  recomputeAccess()
}

// ---------- CORS recheck after a fallback (spec §5) ----------

function scheduleCorsRecheck(token: number, n: number): void {
  const delay = CORS_RECHECK_MS[n]
  if (delay === undefined) return
  clearTimeout(recheckTimer)
  recheckTimer = setTimeout(() => void recheckCors(token, n), delay)
}

/**
 * The element that plays is the plain one only because the CORS attempt failed, and an element error cannot say why (a 503
 * and a missing CORS header look the same). Ask with a real CORS request: if it answers, move to the graph so the
 * Visualizer, EQ and Recording come back; if not, try again later, a couple of times.
 */
async function recheckCors(token: number, n: number): Promise<void> {
  recheckTimer = undefined
  const from = active
  const np = nowPlaying.peek()
  if (token !== gen || !from || from.kind !== 'opaque' || from.hls || !np.playingUrl) return
  if (np.state === 'paused' || (iosNow() && decidePath({ ...pathInput(), path: 'cors' }) === 'to-plain')) return scheduleCorsRecheck(token, n)
  const c = new AbortController()
  probeCtl = c
  const ok = await probeCors(np.playingUrl, c.signal)
  if (probeCtl === c) probeCtl = null
  if (token !== gen || active !== from) return
  if (!ok) {
    log('audio', `CORS recheck ${n + 1}: the stream still gives the page no audio data`, 'debug')
    return scheduleCorsRecheck(token, n + 1)
  }
  log('audio', 'CORS recheck: the stream allows audio data, moving back to the graph')
  await switchPath('cors', 'CORS recheck')
  if (token === gen && active?.kind === 'opaque') scheduleCorsRecheck(token, n + 1)
}

// ---------- iOS background hand-off (spec §5) ----------

function iosNow(): boolean {
  return typeof navigator !== 'undefined' && isIOS({ ua: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints })
}

/** A Visualizer or the EQ is on screen: the Station page (it holds the EQ drawer) or the full-screen Visualizer. */
export function vizVisibleNow(): boolean {
  return activeTab.peek() === 'station' || vizFullscreen.peek()
}

function pathInput(): Parameters<typeof decidePath>[0] {
  return {
    ios: iosNow(),
    visibility: typeof document !== 'undefined' && document.visibilityState === 'hidden' ? 'hidden' : 'visible',
    vizVisible: vizVisibleNow(),
    recording: isRecording(),
    path: active?.kind ?? null,
    handedOff,
  }
}

/** Plays the element and settles on its first `playing`, an error, or the attempt timeout. */
function startElement(el: HTMLAudioElement): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer)
      el.removeEventListener('playing', onOk)
      el.removeEventListener('error', onBad)
      resolve(ok)
    }
    const onOk = () => done(true)
    const onBad = () => done(false)
    const timer = setTimeout(() => done(false), ATTEMPT_TIMEOUT_MS)
    el.addEventListener('playing', onOk)
    el.addEventListener('error', onBad)
    el.play().catch((e: unknown) => {
      if (e instanceof DOMException && e.name === 'NotAllowedError') done(false)
    })
  })
}

/**
 * Move playback of the same resolved URL to the other element. The new element starts first and the old one is
 * stopped only once the new one plays, so there is no silent gap (an overlap of well under a second instead).
 * Guarded by the play token: a Station change, stop or error while it connects leaves the new play alone.
 */
async function switchPath(to: Kind, why: string): Promise<void> {
  const from = active
  const np = nowPlaying.peek()
  if (!from || from.kind === to || from.hls || switching !== 0 || !np.station || !np.playingUrl) return
  if (to === 'cors' && !ensureGraph()) return
  const token = gen
  const uuid = np.station.uuid
  const stale = () => token !== gen || active !== from || nowPlaying.peek().station?.uuid !== uuid
  const el = elementFor(to)
  const t0 = performance.now()
  const mine = ++switchSeq
  switching = mine
  selfPause = true
  resetElement(el)
  selfPause = false
  el.src = np.playingUrl
  applyVolume()
  const ok = await startElement(el)
  if (switching === mine) switching = 0
  if (stale()) return // a newer play owns the elements now
  if (!ok) {
    log('audio', `${why}: ${to} element did not start, staying on ${from.kind}`, 'warn')
    selfPause = true
    resetElement(el)
    selfPause = false
    return
  }
  selfPause = true
  resetElement(from.el)
  active = { el, kind: to, hls: null }
  if (nowPlaying.peek().state === 'paused') el.pause()
  selfPause = false
  clearTimeout(wdTimer)
  wdTimer = undefined
  playback.kind = to
  handedOff = to === 'opaque'
  loggedKind = to
  recomputeAccess()
  applyEqToGraph()
  applyVolume()
  const g = getGraph()
  if (g && to === 'cors') kickContext(g)
  else if (g) void g.ctx.suspend().catch(() => {}) // nothing runs through the graph: let it rest
  log('audio', `${why}: now playing on the ${to === 'cors' ? 'graph (cors)' : 'plain element (opaque)'}`, 'info', Math.round(performance.now() - t0))
  refreshTitles()
}

/**
 * Re-decide which element should play (visibility or the visible page changed). On iOS only. Called from
 * `visibilitychange`, when a Visualizer or the EQ comes on screen, and after a play starts.
 */
export function syncPath(): void {
  if (!active) return
  if (!isRecording()) warnedRecording = false
  const input = pathInput()
  if (!input.ios) return
  const action = decidePath(input)
  if (action === 'keep-recording') {
    if (!warnedRecording) {
      warnedRecording = true
      setStatus(RECORDING_HANDOFF_WARNING, 'warn')
      log('audio', `iOS: page hidden while recording, ${RECORDING_HANDOFF_WARNING}`, 'warn')
    }
    return
  }
  if (nowPlaying.peek().state !== 'playing') return
  if (action === 'to-plain') {
    log('audio', 'iOS: page hidden, handing playback to the plain audio element')
    void switchPath('opaque', 'iOS hand-off')
  } else if (action === 'to-graph') void switchPath('cors', 'iOS back to the graph')
}
