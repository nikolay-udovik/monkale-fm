// Shared helpers for the emulator tests: adb (always the emulator, never another device), the emulator's life,
// Chrome DevTools Protocol into the app's WebView, a log, and a tiny assert.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, openSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const SERIAL = 'emulator-5554'
export const PACKAGE = 'io.monkale.fm'
const SDK = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), 'Android/Sdk')
export const ADB = join(SDK, 'platform-tools/adb')
const EMULATOR = join(SDK, 'emulator/emulator')
const AVD = process.env.AVD || 'Pixel_7_API_35'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// --- log

let logFile = null
export function openLog(path) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${new Date().toISOString()} ${path}\n`)
  logFile = path
}
export function log(...parts) {
  const line = parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')
  console.log(line)
  if (logFile) appendFileSync(logFile, line + '\n')
}

const results = []
/** Records a check; never throws, so one failure does not hide the others. */
export function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok })
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`)
  return !!ok
}
export function summary() {
  const failed = results.filter((r) => !r.ok)
  log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? '; FAILED: ' + failed.map((f) => f.name).join(', ') : ''}`)
  return failed.length === 0
}

// --- adb

/** Runs `adb -s emulator-5554 ...`. Returns stdout (trimmed). Throws on a non-zero exit unless `soft`. */
export function adb(args, { soft = false, input } = {}) {
  try {
    return execFileSync(ADB, ['-s', SERIAL, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], input, maxBuffer: 64 << 20 }).trim()
  } catch (e) {
    if (soft) return `${e.stdout ?? ''}${e.stderr ?? ''}`.trim()
    throw e
  }
}
export const shell = (cmd, opts) => adb(['shell', cmd], opts)

function devices() {
  return execFileSync(ADB, ['devices'], { encoding: 'utf8' }).split('\n').slice(1).filter(Boolean)
}

// --- the emulator

let startedByUs = null

/** Boots Pixel_7_API_35 headless unless emulator-5554 is already up. Only an emulator started here is stopped later. */
export async function ensureEmulator() {
  if (devices().some((l) => l.startsWith(SERIAL))) {
    log(`emulator: using the one already running (${SERIAL})`)
  } else {
    log(`emulator: starting ${AVD} headless`)
    const out = openSync(join(dirname(logFile ?? '/tmp/x'), 'emulator.log'), 'w')
    // ulimit -c 0: an emulator crash would otherwise leave a multi-GB core file in the working directory.
    // angle_indirect: swiftshader_indirect and guest crash the emulator on this machine (SIGSEGV in the renderer).
    startedByUs = spawn(
      'sh',
      ['-c', `ulimit -c 0; exec "${EMULATOR}" -avd "${AVD}" -port 5554 -no-window -no-snapshot-save -no-boot-anim -no-audio -no-metrics -gpu angle_indirect`],
      { stdio: ['ignore', out, out], detached: true },
    )
    startedByUs.unref()
    for (let i = 0; i < 120 && !devices().some((l) => l.startsWith(SERIAL)); i++) await sleep(2000)
  }
  for (let i = 0; i < 150; i++) {
    if (shell('getprop sys.boot_completed', { soft: true }).trim() === '1') break
    await sleep(2000)
  }
  if (shell('getprop sys.boot_completed', { soft: true }).trim() !== '1') throw new Error('the emulator did not finish booting')
  await sleep(3000)
  shell('input keyevent KEYCODE_WAKEUP', { soft: true })
  shell('wm dismiss-keyguard', { soft: true })
  shell('settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0', { soft: true })
  // Never make sound on the host: -no-audio plus the media volume at 0.
  shell('cmd media_session volume --stream 3 --set 0', { soft: true })
  log(`emulator: ready (API ${shell('getprop ro.build.version.sdk')}, WebView ${shell('dumpsys webviewupdate | grep -m1 "Current WebView package"', { soft: true })})`)
}

/** Stops the emulator, only if this run started it. */
export async function stopEmulator() {
  if (!startedByUs) return
  adb(['emu', 'kill'], { soft: true })
  for (let i = 0; i < 30 && devices().some((l) => l.startsWith(SERIAL)); i++) await sleep(1000)
  try {
    process.kill(-startedByUs.pid, 'SIGTERM')
  } catch {
    /* already gone */
  }
  log('emulator: stopped')
}

// --- the app

export const pidOf = () => shell(`pidof ${PACKAGE}`, { soft: true }).split(/\s+/)[0] || ''

export async function launch() {
  shell(`am force-stop ${PACKAGE}`, { soft: true })
  shell('logcat -c', { soft: true })
  shell(`am start -W -n ${PACKAGE}/.MainActivity`)
  for (let i = 0; i < 40 && !pidOf(); i++) await sleep(500)
}

// --- Chrome DevTools Protocol

export class Cdp {
  static async connect({ port = 9333, match = 'fm.monkale.io', timeoutMs = 30000 } = {}) {
    const deadline = Date.now() + timeoutMs
    let lastErr = null
    while (Date.now() < deadline) {
      try {
        const pid = pidOf()
        if (!pid) throw new Error('app not running')
        const sockets = shell('cat /proc/net/unix', { soft: true })
        const name = (sockets.match(new RegExp(`webview_devtools_remote_${pid}`)) || [])[0]
        if (!name) throw new Error('no devtools socket yet')
        adb(['forward', `tcp:${port}`, `localabstract:${name}`])
        const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
        const page = pages.find((p) => p.type === 'page' && p.url.includes(match))
        if (!page) throw new Error(`no page matching ${match}: ${pages.map((p) => p.url).join(', ')}`)
        const cdp = new Cdp(page.webSocketDebuggerUrl)
        await cdp.open()
        for (let i = 0; i < 60; i++) {
          const st = await cdp.eval(`location.href.startsWith('https://') && document.readyState`).catch(() => '')
          if (st === 'complete') break
          await sleep(500)
        }
        return cdp
      } catch (e) {
        lastErr = e
        await sleep(500)
      }
    }
    throw new Error(`CDP connect failed: ${lastErr?.message}`)
  }

  constructor(url) {
    this.url = url
    this.id = 0
    this.pending = new Map()
  }

  open() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.url)
      this.ws.onopen = () => resolve()
      this.ws.onerror = (e) => reject(new Error('websocket error'))
      this.ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data)
        const p = this.pending.get(m.id)
        if (p) {
          this.pending.delete(m.id)
          if (m.error) p.reject(new Error(m.error.message))
          else p.resolve(m.result)
        }
      }
    })
  }

  send(method, params = {}) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  /** Evaluates an expression (a promise is awaited) in the page, as if the user had tapped (autoplay allowed). Returns the JSON value. */
  async eval(expression, { timeoutMs = 60000 } = {}) {
    // A reload (service worker, first load) can destroy the context mid-call: retry then.
    for (let attempt = 0; ; attempt++) {
      try {
        const run = this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
        const r = await Promise.race([run, sleep(timeoutMs).then(() => { throw new Error(`eval timed out: ${expression.slice(0, 80)}`) })])
        if (r.exceptionDetails) throw new Error(`page threw: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
        return r.result.value
      } catch (e) {
        if (attempt < 4 && /context was destroyed|Cannot find context|navigated/i.test(String(e.message))) {
          await sleep(1000)
          continue
        }
        throw e
      }
    }
  }

  close() {
    try {
      this.ws.close()
    } catch {
      /* closed */
    }
  }
}

// --- UI automation (the system dialogs)

/** Dumps the UI and returns the nodes as {text, id, desc, cx, cy, clickable}. */
export function uiNodes() {
  shell('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1', { soft: true })
  const xml = shell('cat /sdcard/ui.xml', { soft: true })
  const nodes = []
  for (const m of xml.matchAll(/<node [^>]*>/g)) {
    const a = (k) => (m[0].match(new RegExp(`\\b${k}="([^"]*)"`)) || [])[1] ?? ''
    const b = a('bounds').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/)
    if (!b) continue
    nodes.push({ text: a('text'), id: a('resource-id'), desc: a('content-desc'), clickable: a('clickable') === 'true', cx: (+b[1] + +b[3]) / 2, cy: (+b[2] + +b[4]) / 2 })
  }
  return nodes
}

/** Taps the first node whose text matches (case-insensitive). Returns the text tapped, or null. */
export function tapText(pattern) {
  const n = uiNodes().find((x) => pattern.test(x.text) && x.clickable)
  if (!n) return null
  shell(`input tap ${Math.round(n.cx)} ${Math.round(n.cy)}`)
  return n.text
}
