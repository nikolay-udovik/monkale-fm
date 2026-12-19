// task android:test:device. The debug APK (APK env) on the emulator, driven through WebView remote debugging.
// Checks the streaming proxy (Athens Free Radio + a local no-CORS stream), the shell bridge, MediaSession,
// the foreground service and locks, saveFile, back, external links. Writes android/out/test-device.log.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Cdp, PACKAGE, adb, check, ensureEmulator, launch, log, openLog, pidOf, shell, sleep, stopEmulator, summary } from './lib.mjs'
import { TITLE, startStreamServer } from './stream-server.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '../../out')
const apk = process.env.APK
const releaseApk = process.env.RELEASE_APK
if (!apk) throw new Error('APK=<debug apk> is required (task android:test:device sets it)')
openLog(join(out, 'test-device.log'))

const ATHENS = '5f774691-05c7-48d6-89e0-26f39aacb3aa'
const MIRRORS = ['fi1', 'de1', 'de2', 'nl1', 'at1']

async function athensUrl() {
  for (const m of MIRRORS) {
    try {
      const r = await fetch(`https://${m}.api.radio-browser.info/json/stations/byuuid/${ATHENS}`, { signal: AbortSignal.timeout(10000) })
      const j = await r.json()
      if (j[0]?.url_resolved) return j[0].url_resolved
    } catch {
      /* next mirror */
    }
  }
  throw new Error('Radio Browser did not answer')
}

// --- page-side probes (run inside the WebView)

const audioProbe = (url) => `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const a = new Audio()
  a.crossOrigin = 'anonymous'
  a.src = ${JSON.stringify(url)}
  window.__probeAudio = a
  const ctx = new AudioContext()
  window.__probeCtx = ctx
  const src = ctx.createMediaElementSource(a)
  const an = ctx.createAnalyser()
  an.fftSize = 512
  src.connect(an)
  an.connect(ctx.destination)
  window.__probeAn = an
  await ctx.resume()
  let playError = null
  try { await a.play() } catch (e) { playError = String(e) }
  let peak = 0
  const d = new Uint8Array(an.frequencyBinCount)
  const t = new Uint8Array(an.fftSize)
  let timePeak = 0
  for (let i = 0; i < 60; i++) {
    await sleep(250)
    an.getByteFrequencyData(d)
    an.getByteTimeDomainData(t)
    peak = Math.max(peak, ...d)
    timePeak = Math.max(timePeak, ...t.map((v) => Math.abs(v - 128)))
    if (a.currentTime > 1 && peak > 0 && timePeak > 0) break
  }
  return { playError, paused: a.paused, currentTime: a.currentTime, ctx: ctx.state, freqPeak: peak, timePeak, readyState: a.readyState, errorCode: a.error ? a.error.code : null }
})()`

// Recording as the app does it (MediaRecorder on a MediaStream tap of the graph), then saveFile with the bytes as base64.
const recordProbe = (name) => `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const ctx = window.__probeCtx, an = window.__probeAn
  const dest = ctx.createMediaStreamDestination()
  an.connect(dest)
  const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m))
  const rec = new MediaRecorder(dest.stream, mime ? { mimeType: mime } : undefined)
  const parts = []
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data)
  const stopped = new Promise((r) => (rec.onstop = r))
  rec.start(500)
  await sleep(2500)
  rec.stop()
  await stopped
  const blob = new Blob(parts, { type: rec.mimeType })
  const b64 = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1] || ''); f.readAsDataURL(blob) })
  monkaleShell.saveFile(${JSON.stringify(name)}, rec.mimeType, b64)
  return { size: blob.size, mime: rec.mimeType }
})()`

// A long recording's size through the bridge: about an hour of opus at 64 kbps.
const bigSaveProbe = (name, mb) => `(() => {
  const bytes = new Uint8Array(${mb} * 1024 * 1024)
  for (let i = 0; i < bytes.length; i += 4096) bytes[i] = i & 255
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  monkaleShell.saveFile(${JSON.stringify(name)}, 'audio/webm', btoa(s))
  return bytes.length
})()`

const stopProbe = `(() => { const a = window.__probeAudio; if (a) { a.pause(); a.removeAttribute('src'); a.load() } if (window.__probeCtx) window.__probeCtx.close(); return true })()`

const icyProbe = (url) => `(async () => {
  const r = await fetch(${JSON.stringify(url)}, { headers: { 'Icy-MetaData': '1' } })
  const metaint = Number(r.headers.get('icy-metaint'))
  const info = { status: r.status, type: r.headers.get('content-type'), name: r.headers.get('icy-name'), metaint }
  const reader = r.body.getReader()
  let buf = new Uint8Array(0)
  let title = null
  const append = (c) => { const n = new Uint8Array(buf.length + c.length); n.set(buf); n.set(c, buf.length); buf = n }
  // Walk the audio/metadata blocks until one carries a StreamTitle (the first block may be empty).
  let offset = metaint
  for (let guard = 0; guard < 40 && title === null && metaint > 0; guard++) {
    while (buf.length < offset + 1) { const { value, done } = await reader.read(); if (done) break; append(value) }
    const len = buf[offset] * 16
    while (buf.length < offset + 1 + len) { const { value, done } = await reader.read(); if (done) break; append(value) }
    const text = new TextDecoder().decode(buf.subarray(offset + 1, offset + 1 + len))
    const m = /StreamTitle='([^']*)'/.exec(text)
    if (m && m[1]) title = m[1]
    offset += 1 + len + metaint
  }
  await reader.cancel()
  return { ...info, title }
})()`

async function main() {
  const server = await startStreamServer()
  log(`local stream: http://10.0.2.2:${server.port}/live (${server.kind}, no CORS headers)`)
  let cdp
  try {
    await ensureEmulator()

    // Install and start.
    shell(`pm uninstall ${PACKAGE}`, { soft: true })
    log(adb(['install', '-r', apk]))
    log(`apk: ${apk} (${shell(`dumpsys package ${PACKAGE} | grep -E "versionCode|versionName" | head -2`).replace(/\s+/g, ' ')})`)
    await launch()
    cdp = await Cdp.connect()
    const href = await cdp.eval('location.href')
    check('page is served from the bundle on https://fm.monkale.io', href.startsWith('https://fm.monkale.io/'), href)
    const info = await cdp.eval(`({ shell: window.monkaleShell ? { platform: monkaleShell.platform, release: monkaleShell.release, updateHint: monkaleShell.updateHint, saveFile: typeof monkaleShell.saveFile, update: typeof monkaleShell.update, updateUrl: monkaleShell.updateUrl ?? null } : null, mediaSession: typeof navigator.mediaSession, mediaMetadata: typeof MediaMetadata, secure: isSecureContext, title: document.title })`)
    log('page:', info)
    check('window.monkaleShell is defined at document start', info.shell && info.shell.platform === 'android' && /^r\d+$/.test(info.shell.release) && info.shell.updateHint === '' && info.shell.saveFile === 'function' && info.shell.update === 'function')
    check('navigator.mediaSession shim exists', info.mediaSession === 'object' && info.mediaMetadata === 'function')
    check('secure context', info.secure === true)
    const pageDefined = await cdp.eval(`(async () => { const r = await fetch('/index.html'); return r.status + ' ' + (await r.text()).length })()`)
    log('GET /index.html from the page:', pageDefined)

    // --- the proxy, local stream: no CORS headers upstream. A hostname (nip.io resolves to 10.0.2.2), so Chrome's
    // mixed-content rule for IP literals does not apply and the CORS path of the proxy is what is tested.
    const local = `http://10.0.2.2.nip.io:${server.port}/live`
    const localAudio = await cdp.eval(audioProbe(local))
    log('local audio:', localAudio)
    check('local no-CORS stream: a crossOrigin audio element plays', !localAudio.playError && !localAudio.paused && localAudio.currentTime > 0.5 && localAudio.errorCode === null, localAudio)
    check('local no-CORS stream: Web Audio AnalyserNode gets non-zero data', localAudio.freqPeak > 0 && localAudio.timePeak > 0, { freqPeak: localAudio.freqPeak, timePeak: localAudio.timePeak })
    // --- recording: MediaRecorder works in the WebView, and the file lands in Downloads through saveFile
    const recName = `monkale-test-rec-${Date.now()}.webm`
    const recInfo = await cdp.eval(recordProbe(recName))
    await sleep(2500)
    const recSize = Number(shell(`stat -c %s "/sdcard/Download/${recName}"`, { soft: true }) || 0)
    check('recording: MediaRecorder captures the stream and saveFile writes it to Downloads', recInfo.size > 1000 && recSize === recInfo.size, { ...recInfo, saved: recSize })
    const bigName = `monkale-test-big-${Date.now()}.webm`
    const bigBytes = await cdp.eval(bigSaveProbe(bigName, 30))
    await sleep(15000)
    const bigSize = Number(shell(`stat -c %s "/sdcard/Download/${bigName}"`, { soft: true }) || 0)
    check('a 30 MB recording (about an hour) also gets through saveFile', bigSize === bigBytes, { sent: bigBytes, saved: bigSize })
    shell(`rm -f "/sdcard/Download/monkale-test-"*`, { soft: true })
    await cdp.eval(stopProbe)
    const localIcy = await cdp.eval(icyProbe(local))
    log('local icy:', localIcy)
    check('local no-CORS stream: fetch with Icy-MetaData reads the StreamTitle', localIcy.title === TITLE && localIcy.metaint === 16000 && localIcy.name === 'Local Test Stream', localIcy)
    const live = server.seen.filter((s) => s.url.startsWith('/live'))
    check('upstream saw Icy-MetaData: 1 and never a Range or Origin', live.some((s) => s.headers['icy-metadata'] === '1') && live.every((s) => !s.headers.range && !s.headers.origin), live.map((s) => Object.keys(s.headers).join(',')))
    const redirected = await cdp.eval(`(async () => { const r = await fetch('http://10.0.2.2.nip.io:${server.port}/redirect', { method: 'HEAD' }); return { status: r.status, type: r.headers.get('content-type'), url: r.url } })()`)
    check('redirect (302) is followed by the proxy', redirected.status === 200 && redirected.type === 'audio/mpeg', redirected)
    const noCors = await cdp.eval(`(async () => { const r = await fetch('http://10.0.2.2.nip.io:${server.port}/nothing'); return r.status })()`)
    check('a 404 from upstream reaches the page as 404 (not a CORS error)', noCors === 404, noCors)

    // An IP-literal http stream: Chrome blocks <audio> on it from an https page (mixed content, whatever the WebView mode),
    // so the shim routes it through the same-origin /__proxy path.
    const ipUrl = `http://10.0.2.2:${server.port}/live`
    const ipAudio = await cdp.eval(audioProbe(ipUrl) .replace('return {', 'return { srcReadsBack: a.src === ' + JSON.stringify(ipUrl) + ',') )
    log('ip-literal audio:', ipAudio)
    check('IP-literal http stream: plays, el.src reads back the original URL, analyser has data', !ipAudio.playError && !ipAudio.paused && ipAudio.currentTime > 0.5 && ipAudio.srcReadsBack && ipAudio.freqPeak > 0, ipAudio)
    await cdp.eval(stopProbe)

    // --- the proxy, Athens Free Radio (http radiojar AAC, icy-metaint, 302 to a node host)
    const athens = await athensUrl()
    log('athens url:', athens.replace(/tok=.*/, 'tok=...'))
    const athensAudio = await cdp.eval(audioProbe(athens))
    log('athens audio:', athensAudio)
    check('Athens Free Radio: a crossOrigin audio element plays', !athensAudio.playError && !athensAudio.paused && athensAudio.currentTime > 0.5 && athensAudio.errorCode === null, athensAudio)
    check('Athens Free Radio: Web Audio AnalyserNode gets non-zero data', athensAudio.freqPeak > 0 && athensAudio.timePeak > 0, { freqPeak: athensAudio.freqPeak, timePeak: athensAudio.timePeak })

    // --- background playback, with the media session bridge, while the Athens stream plays
    const handlerSetup = await cdp.eval(`(() => {
      window.__calls = []
      for (const a of ['play', 'pause', 'stop', 'nexttrack', 'previoustrack']) navigator.mediaSession.setActionHandler(a, () => window.__calls.push(a))
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'Probe Title', artist: 'Probe Artist', album: 'MonkaleFM', artwork: [{ src: 'https://fm.monkale.io/icons/icon-512.png' }] })
      navigator.mediaSession.playbackState = 'playing'
      return navigator.mediaSession.playbackState
    })()`)
    check('mediaSession shim keeps what the page sets', handlerSetup === 'playing')
    await sleep(2500)
    const session = shell('dumpsys media_session', { soft: true })
    const mine = session.slice(Math.max(0, session.indexOf('MonkaleFM io.monkale.fm/MonkaleFM'))).slice(0, 2500)
    log('media_session (mine):', mine.split('\n').filter((l) => /state=|metadata:|package=/.test(l)).slice(0, 4).map((l) => l.trim()))
    check('native MediaSession is active and PLAYING with the page metadata', /state=PlaybackState \{state=PLAYING\(3\)/.test(mine) && mine.includes('Probe Title') && mine.includes('Probe Artist'))
    const svc = shell(`dumpsys activity services ${PACKAGE}`, { soft: true })
    check('PlaybackService runs in the foreground as mediaPlayback', /isForeground=true/.test(svc) && /types=0x0*2\b/.test(svc), svc.split('\n').filter((l) => /isForeground|foregroundServiceType/.test(l)).map((l) => l.trim()))
    const power = shell('dumpsys power', { soft: true })
    check('partial wake lock monkale:playback held', /PARTIAL_WAKE_LOCK.*monkale:playback/.test(power))
    const wifi = shell('dumpsys wifi', { soft: true })
    check('Wi-Fi lock monkale:playback held', /monkale:playback/.test(wifi), wifi.split('\n').filter((l) => /monkale/.test(l)).map((l) => l.trim()).slice(0, 2))
    const notif = shell('dumpsys notification --noredact', { soft: true })
    check('media notification posted (MonkaleFM, Probe Title)', notif.includes(PACKAGE) && notif.includes('Probe Title'))

    shell('cmd media_session dispatch pause', { soft: true })
    await sleep(1000)
    shell('cmd media_session dispatch play', { soft: true })
    await sleep(1000)
    shell('cmd media_session dispatch next', { soft: true })
    await sleep(800)
    const calls = await cdp.eval('window.__calls')
    check('media buttons reach the page handlers (pause, play, nexttrack)', ['pause', 'play', 'nexttrack'].every((c) => calls.includes(c)), calls)

    // pause: the service leaves the foreground, the notification stays (with a play button), the locks go; play brings it back
    await cdp.eval(`navigator.mediaSession.playbackState = 'paused'; 1`)
    await sleep(1500)
    const pausedSvc = shell(`dumpsys activity services ${PACKAGE}`, { soft: true })
    const pausedSession = shell('dumpsys media_session', { soft: true })
    check('paused: service not in the foreground, session PAUSED, notification kept, locks released',
      !/isForeground=true/.test(pausedSvc) && /state=PlaybackState \{state=PAUSED\(2\)/.test(pausedSession.slice(pausedSession.indexOf('MonkaleFM io.monkale.fm/MonkaleFM'))) &&
        /Probe Title/.test(shell('dumpsys notification --noredact', { soft: true })) && !/PARTIAL_WAKE_LOCK.*monkale:playback/.test(shell('dumpsys power', { soft: true })) && !/WifiLock\{monkale:playback/.test(shell('dumpsys wifi', { soft: true })))
    await cdp.eval(`navigator.mediaSession.playbackState = 'playing'; 1`)
    await sleep(1500)
    check('playing again: back in the foreground with the locks held', /isForeground=true/.test(shell(`dumpsys activity services ${PACKAGE}`, { soft: true })) && /PARTIAL_WAKE_LOCK.*monkale:playback/.test(shell('dumpsys power', { soft: true })))

    const before = await cdp.eval('window.__probeAudio.currentTime')
    shell('input keyevent KEYCODE_HOME')
    await sleep(8000)
    const after = await cdp.eval('({ t: window.__probeAudio.currentTime, paused: window.__probeAudio.paused, hidden: document.hidden })')
    const focus = shell('dumpsys window | grep -m1 mCurrentFocus', { soft: true })
    check('audio keeps playing with the app in the background', after.t > before + 4 && !after.paused, { before, ...after, focus: focus.trim() })
    const audioDump = shell('dumpsys audio', { soft: true })
    check('the system lists a started audio player for the app process', new RegExp(`u/pid:\\d+/${pidOf()} state:started`).test(audioDump), audioDump.split('\n').filter((l) => l.includes(`/${pidOf()} `)).slice(0, 2).map((l) => l.trim().slice(0, 140)))
    await cdp.eval(stopProbe)
    await cdp.eval(`navigator.mediaSession.playbackState = 'none'; navigator.mediaSession.metadata = null; 1`)
    await sleep(1500)
    check('service and notification go away when nothing plays', !/isForeground=true/.test(shell(`dumpsys activity services ${PACKAGE}`, { soft: true })) && !/Probe Title/.test(shell('dumpsys notification --noredact', { soft: true })))
    shell(`am start -n ${PACKAGE}/.MainActivity`)
    await sleep(1000)

    // The ICY title from the real station, read in the page.
    const athensIcy = await cdp.eval(icyProbe(athens))
    log('athens icy:', athensIcy)
    check('Athens Free Radio: fetch with Icy-MetaData reads a StreamTitle', athensIcy.status === 200 && athensIcy.metaint > 0 && !!athensIcy.title, athensIcy)

    // --- saveFile -> Downloads
    const name = `monkale-test-${Date.now()}.txt`
    await cdp.eval(`monkaleShell.saveFile(${JSON.stringify(name)}, 'text/plain', btoa('hello from the page')); 1`)
    await sleep(2000)
    const listing = shell('ls /sdcard/Download', { soft: true })
    const content = shell(`cat "/sdcard/Download/${name}"`, { soft: true })
    check('saveFile writes the file to Downloads', listing.includes(name) && content === 'hello from the page', { listing: listing.split('\n').filter((l) => l.includes('monkale-test')), content })
    shell(`rm -f "/sdcard/Download/monkale-test-"*.txt`, { soft: true })

    // --- chat notifications: the page's Notification (shim.js) shows in Android's notification shade
    const webNotif = await cdp.eval(`({ type: typeof Notification, permission: typeof Notification === 'function' ? Notification.permission : null })`)
    check('the page has a Notification (WebView has none of its own)', webNotif.type === 'function' && ['default', 'granted', 'denied'].includes(webNotif.permission), webNotif)
    shell(`pm grant ${PACKAGE} android.permission.POST_NOTIFICATIONS`, { soft: true })
    const tag = `room:test-${Date.now()}`
    await cdp.eval(`new Notification('Test FM · Station Room', { body: 'hello from the room', tag: ${JSON.stringify(tag)} }); 1`)
    await sleep(1500)
    const shade = shell('dumpsys notification --noredact', { soft: true })
    check('a chat notification shows in the shade', shade.includes(tag) && shade.includes('hello from the room'), { found: shade.includes(tag) })
    await cdp.eval(`(() => { const n = new Notification('x', { tag: ${JSON.stringify(tag)} }); n.close(); return 1 })()`)
    await sleep(1000)
    check('closing it removes it', !shell('dumpsys notification --noredact', { soft: true }).includes(tag))

    // --- back button: history first, then the app goes to the background
    await cdp.eval(`history.pushState({}, '', '#a'); history.pushState({}, '', '#b'); location.hash`)
    shell('input keyevent KEYCODE_BACK')
    await sleep(700)
    const h1 = await cdp.eval('location.hash')
    shell('input keyevent KEYCODE_BACK')
    await sleep(700)
    const h2 = await cdp.eval('location.hash')
    check('back walks the page history', h1 === '#a' && h2 === '', { h1, h2 })
    shell('input keyevent KEYCODE_BACK')
    await sleep(1500)
    const top = shell('dumpsys activity activities | grep -m1 topResumedActivity', { soft: true })
    check('back at the start of history sends the app to the background (task is not finished)', !top.includes(PACKAGE) && pidOf() !== '', top.trim())
    shell(`am start -n ${PACKAGE}/.MainActivity`)
    await sleep(1000)

    // --- external links
    await cdp.eval(`(() => { const a = document.createElement('a'); a.href = 'https://example.com/ext'; a.target = '_blank'; a.textContent = 'x'; document.body.appendChild(a); a.click(); return 1 })()`)
    await sleep(2500)
    const topAfter = shell('dumpsys activity activities | grep -m1 topResumedActivity', { soft: true })
    const stillHere = await cdp.eval('location.href').catch(() => 'unreachable')
    const logcat = shell('logcat -d -s MonkaleShell:*', { soft: true })
    check('an external link leaves the app (browser opens) and the page is not navigated', stillHere.startsWith('https://fm.monkale.io/') && (!topAfter.includes(`${PACKAGE}/`) || /no app for/.test(logcat)), { stillHere, top: topAfter.trim() })
    shell('input keyevent KEYCODE_HOME')
    shell(`am start -n ${PACKAGE}/.MainActivity`)
    await sleep(1000)

    // --- file chooser (imports): <input type=file> opens the system picker; cancelling returns to the page
    shell(`am start -n ${PACKAGE}/.MainActivity`)
    await sleep(1000)
    await cdp.eval(`(() => { const i = document.createElement('input'); i.type = 'file'; document.body.appendChild(i); i.click(); return 1 })()`)
    await sleep(3000)
    const picker = shell('dumpsys activity activities | grep -m1 topResumedActivity', { soft: true })
    check('<input type=file> opens the system file chooser', /documentsui|DocumentsActivity|FilesActivity|picker/i.test(picker), picker.trim())
    shell('input keyevent KEYCODE_BACK')
    await sleep(1500)
    const afterPicker = shell('dumpsys activity activities | grep -m1 topResumedActivity', { soft: true })
    check('cancelling the chooser returns to the app', afterPicker.includes(`${PACKAGE}/`), afterPicker.trim())

    cdp.close()
    cdp = null

    // --- release build smoke
    if (releaseApk) {
      // A different signing key than the debug build installed above: start clean.
      shell(`pm uninstall ${PACKAGE}`, { soft: true })
      log(adb(['install', '-r', releaseApk], { soft: true }))
      await launch()
      await sleep(6000)
      const crashes = shell('logcat -d -b crash', { soft: true })
      const rtop = shell('dumpsys activity activities | grep -m1 topResumedActivity', { soft: true })
      check('release APK (R8, not debuggable) starts and stays up', pidOf() !== '' && rtop.includes(`${PACKAGE}/`) && !crashes.includes(PACKAGE), { top: rtop.trim(), crashes: crashes.slice(0, 200) })
      const dbg = shell(`dumpsys package ${PACKAGE} | grep -m1 -E "pkgFlags"`, { soft: true })
      check('release APK is not debuggable', !/DEBUGGABLE/.test(dbg), dbg.trim())
    }
  } catch (e) {
    check('test run completed without an exception', false, String(e.stack || e))
  } finally {
    if (cdp) cdp.close()
    await server.close()
    const ok = summary()
    shell(`am force-stop ${PACKAGE}`, { soft: true })
    await stopEmulator()
    process.exit(ok ? 0 : 1)
  }
}
main()
