// task desktop:test: runs the real shell (main.js) headless and muted against the local test stream server, with a test page
// served from app://monkale in place of the web build. Exits non-zero on any failure.
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { start, TITLE, METAINT } = require('./server')

const root = path.join(__dirname, '..')
const RELEASE = 'r999'
const EXPECT = [
  'monkaleShell present', 'monkaleShell fields', 'app://monkale serves its own file', 'other app:// host refused',
  'crossOrigin audio plays', 'analyser sees non-zero data', 'recording captures the stream', 'fetch reads icy-metaint', 'fetch reads StreamTitle',
]

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'monkale-desktop-test-'))
  const web = path.join(tmp, 'web')
  const downloads = path.join(tmp, 'downloads')
  fs.mkdirSync(downloads)
  fs.cpSync(path.join(__dirname, 'page'), web, { recursive: true })
  fs.writeFileSync(path.join(tmp, 'secret.txt'), 'TOP-SECRET') // a sibling of the web folder: the traversal target
  const server = await start(0)
  const streamUrl = `http://127.0.0.1:${server.address().port}/stream.mp3`
  fs.writeFileSync(path.join(web, 'config.json'), JSON.stringify({ streamUrl, release: RELEASE, metaint: METAINT, title: TITLE }))

  const electron = require('electron') // the binary path
  const args = [root, '--ozone-platform=headless']
  const child = spawn(electron, args, {
    env: { ...process.env, MONKALE_TEST: '1', MONKALE_WEB_DIR: web, MONKALE_USER_DATA: path.join(tmp, 'userdata'), MONKALE_RELEASE: RELEASE, MONKALE_DOWNLOADS: downloads },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const lines = []
  let buf = ''
  child.stdout.on('data', (d) => {
    buf += d
    let i
    while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) { lines.push(l); console.log(l) } }
  })
  child.stderr.on('data', () => {}) // Chromium noise (dbus, GPU); a failure shows in the PASS/FAIL lines
  const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c)))
  await new Promise((r) => server.close(r))
  server.closeAllConnections?.()
  // A download goes straight to the Downloads folder (no dialog): the recording the page made is there.
  const saved = path.join(downloads, 'monkale-test-recording.webm')
  const savedSize = fs.existsSync(saved) ? fs.statSync(saved).size : 0
  lines.push(savedSize > 1000 ? `PASS recording saved to Downloads (${savedSize} bytes)` : `FAIL recording saved to Downloads: ${fs.readdirSync(downloads).join(', ') || 'nothing there'}`)
  console.log(lines.at(-1))
  fs.rmSync(tmp, { recursive: true, force: true })

  const results = lines.map((l) => l.replace(/^\[renderer\] /, '')).filter((l) => /^(PASS|FAIL) /.test(l))
  const failed = results.filter((l) => l.startsWith('FAIL '))
  const traversal = results.filter((l) => l.startsWith('PASS path traversal refused'))
  const missing = EXPECT.filter((n) => !results.some((l) => l.startsWith(`PASS ${n}`) || l.startsWith(`FAIL ${n}`)))
  const problems = []
  if (code !== 0) problems.push(`electron exited with code ${code}`)
  if (!lines.some((l) => l.endsWith('DONE'))) problems.push('the test page did not finish (no DONE)')
  if (failed.length) problems.push(`${failed.length} failed check(s)`)
  if (missing.length) problems.push(`missing checks: ${missing.join(', ')}`)
  if (traversal.length < 6) problems.push(`only ${traversal.length} of 6 path traversal checks passed`)
  if (problems.length) {
    console.error(`\ndesktop:test FAIL: ${problems.join('; ')}`)
    process.exit(1)
  }
  console.log(`\ndesktop:test PASS: ${results.length} checks`)
}

main().catch((e) => { console.error(e); process.exit(1) })
