// task android:test:update. The in-app updater, end to end on the emulator:
//  - install r<N> (debug build, updateUrl pointing at a local server) and put a marker in localStorage;
//  - tampered downloads (wrong SHA256SUMS hash, altered APK, no entry) are refused, nothing installs;
//  - "install unknown apps" off: update() sends the user to that setting, and carries on once it is allowed;
//  - a good r<N+1> (same key): update() downloads, verifies, commits a PackageInstaller session, the system dialog is
//    accepted with uiautomator, then versionCode is N+1 and the marker survived.
// Env: OLD_APK, NEW_APK, N (versionCode of OLD_APK), PORT (the port baked into updateUrl).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Cdp, PACKAGE, adb, check, ensureEmulator, launch, log, openLog, pidOf, shell, sleep, stopEmulator, summary, tapText, uiNodes } from './lib.mjs'

const here = dirname(fileURLToPath(import.meta.url))
openLog(join(here, '../../out/test-update.log'))
const { OLD_APK, NEW_APK } = process.env
const N = Number(process.env.N)
const PORT = Number(process.env.PORT || 18599)
if (!OLD_APK || !NEW_APK || !N) throw new Error('OLD_APK, NEW_APK, N are required (task android:test:update sets them)')
const M = N + 1

const newBytes = readFileSync(NEW_APK)
const sha = (b) => createHash('sha256').update(b).digest('hex')
const apkName = `MonkaleFM-r${M}.apk`
const tampered = Buffer.from(newBytes)
tampered[Math.floor(tampered.length / 2)] ^= 0xff // one flipped byte

// What the fake "GitHub latest release" serves now.
const mode = { sums: 'good', apk: 'good' }
const hits = []
const server = createServer((req, res) => {
  hits.push(req.url)
  const base = `http://10.0.2.2:${PORT}`
  if (req.url === '/latest.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({
      tag_name: `r${M}`,
      assets: [
        { name: 'MonkaleFM-r1-linux-x86_64.AppImage', browser_download_url: `${base}/nothing` },
        { name: apkName, browser_download_url: `${base}/${apkName}` },
        { name: 'SHA256SUMS', browser_download_url: `${base}/SHA256SUMS` },
      ],
    }))
  }
  if (req.url === `/${apkName}`) {
    const body = mode.apk === 'tampered' ? tampered : newBytes
    res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Length': body.length })
    return res.end(body)
  }
  if (req.url === '/SHA256SUMS') {
    const lines = [`${'0'.repeat(64)}  MonkaleFM-r${M}-mac-arm64.zip`]
    if (mode.sums === 'good') lines.push(`${sha(newBytes)}  ${apkName}`)
    if (mode.sums === 'wrong') lines.push(`${sha(Buffer.from('not the apk'))}  ${apkName}`)
    // mode.sums === 'missing': no line for the APK at all
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    return res.end(lines.join('\n') + '\n')
  }
  res.writeHead(404).end()
})

const versionCode = () => Number((shell(`dumpsys package ${PACKAGE} | grep -m1 versionCode`, { soft: true }).match(/versionCode=(\d+)/) || [])[1] || 0)
const versionName = () => (shell(`dumpsys package ${PACKAGE} | grep -m1 versionName`, { soft: true }).match(/versionName=(\S+)/) || [])[1]
const logcat = () => shell('logcat -d -s MonkaleUpdate:*', { soft: true })
const top = () => shell('dumpsys activity activities | grep -m1 topResumedActivity', { soft: true })

async function waitFor(fn, ms, step = 500) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await fn()
    if (v) return v
    await sleep(step)
  }
  return null
}

async function callUpdate(cdp) {
  shell('logcat -c', { soft: true })
  await cdp.eval(`monkaleShell.update('r${M}'); 1`)
}

async function main() {
  await new Promise((r) => server.listen(PORT, '0.0.0.0', r))
  let cdp = null
  try {
    await ensureEmulator()
    shell(`pm uninstall ${PACKAGE}`, { soft: true })
    log(adb(['install', '-r', OLD_APK]))
    log(`installed r${N}: versionCode ${versionCode()}, versionName ${versionName()}`)
    check(`r${N} installed`, versionCode() === N, { versionCode: versionCode() })

    await launch()
    cdp = await Cdp.connect()
    const info = await cdp.eval('({ release: monkaleShell.release, updateUrl: monkaleShell.updateUrl })')
    check('debug build exposes updateUrl from the Gradle property', info.updateUrl === `http://10.0.2.2:${PORT}/latest.json` && info.release === `r${N}`, info)

    const marker = `marker-${Date.now()}`
    await cdp.eval(`localStorage.setItem('mr:v1:update-test', ${JSON.stringify(marker)}); localStorage.getItem('mr:v1:update-test')`)
    await sleep(8000) // Chromium commits localStorage to disk a few seconds after the write
    shell('input keyevent KEYCODE_WAKEUP', { soft: true })

    // --- refusals (permission granted, so the updater gets as far as the download)
    shell(`appops set ${PACKAGE} REQUEST_INSTALL_PACKAGES allow`)
    for (const [label, sums, apk, expect] of [
      ['wrong hash in SHA256SUMS', 'wrong', 'good', /checksum mismatch/],
      ['tampered APK (one byte flipped)', 'good', 'tampered', /checksum mismatch/],
      ['no entry for the APK in SHA256SUMS', 'missing', 'good', /no entry for/],
    ]) {
      mode.sums = sums
      mode.apk = apk
      hits.length = 0
      await callUpdate(cdp)
      const seen = await waitFor(() => expect.test(logcat()) && logcat(), 60000)
      const cacheLeft = shell(`run-as ${PACKAGE} ls cache/update`, { soft: true })
      const dialog = uiNodes().some((n) => /^(update|install)$/i.test(n.text))
      check(`refused: ${label}`, !!seen && versionCode() === N && !dialog && !cacheLeft.includes('.apk'), {
        log: (logcat().split('\n').find((l) => /failed/.test(l)) || '').replace(/^.*MonkaleUpdate: /, ''),
        versionCode: versionCode(),
        dialogShown: dialog,
        downloaded: hits.includes(`/${apkName}`),
        leftoverInCache: cacheLeft.trim() || '(empty)',
      })
      await sleep(500)
    }

    // --- "install unknown apps" is off: update() must send the user to that setting
    mode.sums = 'good'
    mode.apk = 'good'
    hits.length = 0
    shell(`appops set ${PACKAGE} REQUEST_INSTALL_PACKAGES deny`, { soft: true })
    // Revoking the permission kills the app's process (as the system setting does): start it again.
    cdp.close()
    await sleep(1500)
    await launch()
    cdp = await Cdp.connect()
    await callUpdate(cdp)
    const settings = await waitFor(() => /com\.android\.settings/.test(top()) && top(), 15000)
    const texts = uiNodes().map((n) => n.text).filter(Boolean)
    check('without permission, update() opens the "install unknown apps" setting (for MonkaleFM)', !!settings && texts.some((t) => /MonkaleFM/.test(t)) && texts.some((t) => /unknown|source/i.test(t)), { top: top().trim(), texts: texts.slice(0, 6) })
    // (The web app itself may read /latest.json for its update line; the updater must not fetch the APK or the sums.)
    check('...and downloads nothing yet', !hits.includes(`/${apkName}`) && !hits.includes('/SHA256SUMS'), hits)

    // --- the good update: the user allows the source and comes back; the updater carries on by itself
    shell(`appops set ${PACKAGE} REQUEST_INSTALL_PACKAGES allow`)
    shell('logcat -c', { soft: true })
    shell('input keyevent KEYCODE_BACK')
    log('permission granted, back in the app; waiting for the system confirmation')
    const tapped = await waitFor(() => tapText(/^(update|install)$/i), 90000, 1500)
    log('tapped:', tapped, '| top:', top().trim())
    check('after allowing, the updater continues by itself; the system asks to confirm (dialog accepted with uiautomator)', !!tapped, { tapped })
    check('checksum was verified before the install session', /checksum ok/.test(logcat()), (logcat().split('\n').find((l) => /checksum ok/.test(l)) || '').replace(/^.*MonkaleUpdate: /, ''))
    const done = await waitFor(() => versionCode() === M, 120000, 2000)
    log(`after update: versionCode ${versionCode()}, versionName ${versionName()}`)
    check(`versionCode is now ${M} (was ${N})`, !!done && versionCode() === M && versionName() === `r${M}`, { versionCode: versionCode(), versionName: versionName() })

    // --- the marker survived
    shell('input keyevent KEYCODE_HOME', { soft: true })
    await sleep(1000)
    cdp.close()
    cdp = null
    await launch()
    cdp = await Cdp.connect()
    const after = await cdp.eval(`({ marker: localStorage.getItem('mr:v1:update-test'), release: monkaleShell.release })`)
    check('localStorage marker survived the update', after.marker === marker && after.release === `r${M}`, { expected: marker, got: after })

    // --- nothing newer is left
    await callUpdate(cdp)
    const same = await waitFor(() => /already on the newest/.test(logcat()) && logcat(), 30000)
    check('update() on the newest release says so and installs nothing', !!same && versionCode() === M)
  } catch (e) {
    check('test run completed without an exception', false, String(e.stack || e))
  } finally {
    if (cdp) cdp.close()
    server.closeAllConnections?.()
    server.close()
    const ok = summary()
    shell(`am force-stop ${PACKAGE}`, { soft: true })
    await stopEmulator()
    process.exit(ok ? 0 : 1)
  }
}
main()
