// MonkaleFM desktop Shell: serves the web build from app://monkale with web security off (no CORS, no mixed-content blocking),
// so every Station plays and its title, EQ and Visualizer work (like the radiosh client).
const { app, BrowserWindow, Menu, ipcMain, protocol, session, shell, screen } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const ORIGIN = 'app://monkale'
const ICON = path.join(__dirname, 'build', 'icon.png')
// Test hooks (task desktop:test): another web folder, another data folder, a hidden muted window that quits on DONE.
const TEST = process.env.MONKALE_TEST === '1'
const WEB_DIR = path.resolve(process.env.MONKALE_WEB_DIR || path.join(__dirname, 'web'))
const meta = require('./package.json')
const RELEASE = process.env.MONKALE_RELEASE || meta.monkaleRelease || 'dev'

app.setName('MonkaleFM')
if (process.env.MONKALE_USER_DATA) app.setPath('userData', path.resolve(process.env.MONKALE_USER_DATA))
if (process.platform === 'linux') app.commandLine.appendSwitch('ozone-platform-hint', 'auto')

// A custom secure origin: Chromium restricts mixed content only for `https` pages, so http streams load from here.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
])

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm', '.map': 'application/json',
}

/** The file for an app:// request, or null when it leaves WEB_DIR or the host is not ours (path traversal refused). */
function resolveRequest(rawUrl) {
  let u
  try { u = new URL(rawUrl) } catch { return null }
  if (u.host !== 'monkale') return null
  let rel
  try { rel = decodeURIComponent(u.pathname) } catch { return null }
  if (rel.includes('\0') || rel.includes('\\')) return null
  if (rel.endsWith('/')) rel += 'index.html'
  const file = path.resolve(WEB_DIR, '.' + rel)
  return file.startsWith(WEB_DIR + path.sep) ? file : null
}

async function serve(req) {
  const file = resolveRequest(req.url)
  if (!file) return new Response('forbidden', { status: 403 })
  try {
    const body = await fs.promises.readFile(file)
    return new Response(body, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } })
  } catch {
    return new Response('not found', { status: 404 })
  }
}

/** Open CORS headers on the app's own media and fetch answers too (webSecurity is off; this kept for the media element's crossOrigin reads). */
function liftCors(ses) {
  ses.webRequest.onHeadersReceived((d, cb) => {
    if (d.initiatorOrigin !== ORIGIN || (d.resourceType !== 'media' && d.resourceType !== 'xhr')) return cb({})
    const h = {}
    for (const [k, v] of Object.entries(d.responseHeaders ?? {})) if (!/^access-control-/i.test(k)) h[k] = v
    h['Access-Control-Allow-Origin'] = ['*']
    h['Access-Control-Allow-Headers'] = ['*']
    h['Access-Control-Allow-Methods'] = ['GET, HEAD, OPTIONS']
    h['Access-Control-Expose-Headers'] = ['*']
    const r = { responseHeaders: h }
    if (d.method === 'OPTIONS') r.statusLine = 'HTTP/1.1 204 No Content' // servers often answer preflights with 4xx
    cb(r)
  })
}

// Remembered window size (and place), in userData.
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json')
function loadState() {
  const def = { width: 1100, height: 760 }
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    if (!(s.width >= 360 && s.height >= 300)) return def
    const out = { width: s.width, height: s.height, maximized: !!s.maximized }
    // Restore the place only when it still lies on a connected screen.
    if (Number.isFinite(s.x) && Number.isFinite(s.y) &&
      screen.getAllDisplays().some((d) => {
        const b = d.workArea
        return s.x < b.x + b.width - 40 && s.x + s.width > b.x + 40 && s.y >= b.y - 10 && s.y < b.y + b.height - 40
      })) { out.x = s.x; out.y = s.y }
    return out
  } catch { return def }
}
function trackState(win) {
  let timer = null
  const save = () => {
    clearTimeout(timer)
    timer = null
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
    const b = win.isMaximized() ? win.getNormalBounds() : win.getBounds()
    try { fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() })) } catch { /* best effort */ }
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(save, 400) }
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, later)
  win.on('close', save)
}

const isExternal = (url) => /^(https?|mailto):/i.test(url)

/**
 * Windows shows a notification only for an app it knows: the app's ID, and a Start menu shortcut that carries it. The portable
 * .exe has no installer, so it adds that shortcut itself (pointing at the .exe, which also puts MonkaleFM in the Start menu).
 */
function windowsNotifications() {
  if (process.platform !== 'win32') return
  const id = 'io.monkale.fm'
  app.setAppUserModelId(id)
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath
  const link = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'MonkaleFM.lnk')
  try {
    const fs = require('node:fs')
    shell.writeShortcutLink(link, fs.existsSync(link) ? 'update' : 'create', { target: exe, appUserModelId: id, description: 'MonkaleFM' })
  } catch (e) {
    console.warn(`notifications: no Start menu shortcut: ${e}`)
  }
}

let win = null
function createWindow() {
  const st = loadState()
  win = new BrowserWindow({
    title: 'MonkaleFM',
    icon: ICON,
    width: st.width, height: st.height, x: st.x, y: st.y,
    minWidth: 360, minHeight: 300,
    backgroundColor: '#0d0208',
    show: !TEST,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: [`--monkale-release=${RELEASE}`, ...(process.env.MONKALE_UPDATE_URL ? [`--monkale-update-url=${process.env.MONKALE_UPDATE_URL}`] : [])],
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // No CORS and no mixed-content blocking in the app (user, 2026-12-20): the page is our own code from app://monkale, and
      // Stations are any server on the web. Without it, a title fetch sends an OPTIONS preflight first, and a server that
      // hangs up on it (PowerFM's Icecast) gave no titles. Node stays off, the renderer sandboxed and isolated.
      webSecurity: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  })
  win.setMenuBarVisibility(false)
  if (st.maximized) win.maximize()
  trackState(win)
  win.on('page-title-updated', (e) => e.preventDefault()) // the title stays MonkaleFM

  // Links leave for the system browser; the window never navigates away from the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternal(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (new URL(url).origin === ORIGIN) return
    e.preventDefault()
    if (isExternal(url)) shell.openExternal(url)
  })
  win.on('closed', () => { win = null })

  if (TEST) {
    win.webContents.setAudioMuted(true) // silent test run; the Web Audio graph still sees the samples
    win.webContents.on('console-message', (e) => {
      console.log(`[renderer] ${e.message}`)
      if (e.message === 'DONE') app.quit()
    })
    setTimeout(() => { console.log('[main] TIMEOUT'); app.exit(2) }, 90000)
  }
  win.loadURL(`${ORIGIN}/index.html`)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })

  // Chat notifications: a click on one brings the window back (the page then opens that Station Room).
  ipcMain.on('monkale:focus', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })

  app.whenReady().then(() => {
    windowsNotifications()
    protocol.handle('app', serve)
    liftCors(session.defaultSession)
    // Recordings, song lists and backups: straight into Downloads, like the Android app (no save dialog); a name that is
    // taken gets " (2)". The page's own status line says what was saved.
    session.defaultSession.on('will-download', (_e, item) => {
      const fs = require('node:fs')
      const dir = process.env.MONKALE_DOWNLOADS || app.getPath('downloads')
      const name = path.basename(item.getFilename() || 'download').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || 'download'
      const ext = path.extname(name)
      const stem = name.slice(0, name.length - ext.length)
      let target = path.join(dir, name)
      for (let i = 2; fs.existsSync(target) && i < 1000; i++) target = path.join(dir, `${stem} (${i})${ext}`)
      item.setSavePath(target)
    })
    // Our own page only. A custom scheme's URL has the origin "null", so the scheme and host are compared, not `.origin`.
    const ours = (url) => {
      try {
        const u = new URL(url)
        return `${u.protocol}//${u.host}` === ORIGIN
      } catch {
        return false
      }
    }
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
      cb(ours(details.requestingUrl || wc.getURL()))
    })
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) => ours(details?.requestingUrl || origin || wc?.getURL() || ''))
    // No menu bar on Linux and Windows. macOS needs a menu for Cmd+Q, copy and paste.
    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]))
    } else {
      Menu.setApplicationMenu(null)
    }
    createWindow()
    app.on('activate', () => { if (!win) createWindow() })
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin' || TEST) app.quit() })
}
