// task android:test:auto. The car side, without a car: a test-only client (autotest/) connects to the app's RadioService
// through the platform media browser, the way Android Auto does, on the emulator.
//  - the service starts with no Activity and the browse tree comes from the state file (cold start);
//  - Favorites and Recent come from what the page saved (seeded into localStorage, mirrored by the shim);
//  - nothing plays on connect; a tap on a Station plays it natively (ExoPlayer) with the ICY title as metadata;
//  - handover both ways: the page's audio pauses when the car plays, the car pauses when the page plays;
//  - search (Radio Browser), voice search (empty query = last Station), a dead Station shows a readable error.
// Env: APP_APK, CLIENT_APK. Log: android/out/test-auto.log
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Cdp, PACKAGE, adb, check, ensureEmulator, launch, log, openLog, pidOf, shell, sleep, stopEmulator, summary } from './lib.mjs'
import { TITLE, startStreamServer } from './stream-server.mjs'

const here = dirname(fileURLToPath(import.meta.url))
openLog(join(here, '../../out/test-auto.log'))
const { APP_APK, CLIENT_APK } = process.env
if (!APP_APK || !CLIENT_APK) throw new Error('APP_APK and CLIENT_APK are required (task android:test:auto sets them)')
const CLIENT = 'io.monkale.fm.autotest'

let seq = 0
/** Sends a command to the test client and waits for its one-line answer in logcat. */
async function client(cmd, arg = '', timeoutMs = 20000) {
  const id = `c${++seq}`
  shell(`am start -n ${CLIENT}/.MainActivity --es id ${id} --es cmd ${cmd} --es arg '${arg === '' ? '<empty>' : arg.replace(/'/g, '')}'`)
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    const hit = shell('logcat -d -s AUTOTEST:I', { soft: true }).split('\n').find((l) => l.includes(` ${id} {`))
    if (hit) return JSON.parse(hit.slice(hit.indexOf(` ${id} {`) + id.length + 2))
    await sleep(300)
  }
  return { error: `no answer to ${cmd} ${arg}` }
}

async function waitState(pred, ms = 25000) {
  const end = Date.now() + ms
  let s = null
  while (Date.now() < end) {
    s = await client('state', '', 5000)
    if (pred(s)) return s
    await sleep(700)
  }
  return null
}

const station = (uuid, name, url, extra = {}) => ({ uuid, name, url, favicon: '', tags: ['test'], codec: 'MP3', bitrate: 64, country: 'Testland', ...extra })

async function main() {
  const server = await startStreamServer()
  let cdp = null
  try {
    await ensureEmulator()
    shell(`pm uninstall ${PACKAGE}`, { soft: true })
    shell(`pm uninstall ${CLIENT}`, { soft: true })
    log(adb(['install', '-r', APP_APK]))
    log(adb(['install', '-r', CLIENT_APK]))
    shell(`pm grant ${CLIENT} android.permission.POST_NOTIFICATIONS`, { soft: true })

    const live = station('local-1', 'Monkale Local', `http://10.0.2.2:${server.port}/live`)
    const dead = station('dead-1', 'Dead Station', 'http://10.0.2.2:9/nothing')
    const athensSeed = station('5f774691-05c7-48d6-89e0-26f39aacb3aa', 'Athens Free Radio', 'http://n12.radiojar.com/e206r95qsp8uv', { country: 'Greece', codec: 'AAC', bitrate: 96 })
    const state = {
      schema: 1,
      favorites: [{ station: live, addedAt: 100 }, { station: dead, addedAt: 200 }],
      history: [{ station: athensSeed, playedAt: 5000 }, { station: live, playedAt: 4000 }],
    }

    // --- the page saves its state; the shim mirrors it to the car's file
    await launch()
    cdp = await Cdp.connect()
    await cdp.eval(`localStorage.setItem('mr:v1:state', ${JSON.stringify(JSON.stringify(state))}); 1`)
    let file = ''
    for (let i = 0; i < 20 && !file.includes('Monkale Local'); i++) {
      await sleep(500)
      file = shell(`run-as ${PACKAGE} cat files/car-state.json`, { soft: true })
    }
    check('the page\'s saved state reaches the car\'s file (through the shim and the bridge)', file.includes('Monkale Local') && file.includes('Dead Station') && file.includes('Athens Free Radio'), file.slice(0, 120))
    cdp.close()
    cdp = null

    // --- cold start: no Activity, no WebView
    shell(`am force-stop ${PACKAGE}`)
    await sleep(1000)
    check('the app is not running before the car connects', pidOf() === '')
    const connected = await client('connect', '', 30000)
    log('connect:', connected)
    check('the car service starts and answers with no Activity', connected.connected === true && connected.root === 'root', connected)
    const top = shell('dumpsys activity activities | grep -m1 topResumedActivity', { soft: true })
    check('...and no app Activity was opened for it', pidOf() !== '' && !top.includes(`${PACKAGE}/`), top.trim())
    check('nothing plays on connect (no autoplay)', ['NONE', 'STOPPED', 'PAUSED'].includes(connected.state?.stateName), connected.state)

    // --- browse tree
    const root = await client('children', 'root')
    check('root has two browsable tabs: Favorites, Recent', JSON.stringify(root.items?.map((i) => [i.title, i.browsable])) === JSON.stringify([['Favorites', true], ['Recent', true]]), root.items)
    const favs = await client('children', 'favorites')
    check('Favorites lists the saved Stations as playable rows with the app icon', favs.items?.length === 2 && favs.items.every((i) => i.playable && !i.browsable) && favs.items[0].title === 'Monkale Local' && /ic_artwork/.test(favs.items[0].icon ?? ''), favs.items)
    const recent = await client('children', 'recent')
    check('Recent is the history, newest first', recent.items?.map((i) => i.id).join() === 'station:5f774691-05c7-48d6-89e0-26f39aacb3aa,station:local-1', recent.items?.map((i) => i.id))

    // --- play natively
    const t0 = Date.now()
    await client('play', 'station:local-1')
    const playing = await waitState((s) => s.stateName === 'PLAYING')
    check('tapping a Station plays it in the native player', !!playing, { ms: Date.now() - t0, playing })
    const withTitle = await waitState((s) => s.title === TITLE, 30000)
    check('ICY title becomes the track title; the Station name stays as artist', !!withTitle && withTitle.artist === 'Monkale Local', withTitle)
    const svc = shell(`dumpsys activity services ${PACKAGE}/.RadioService`, { soft: true })
    check('RadioService runs in the foreground (mediaPlayback)', /isForeground=true/.test(svc), svc.split('\n').filter((l) => /isForeground/.test(l)).map((l) => l.trim()))
    const sessions = shell('dumpsys media_session', { soft: true })
    check('one media session of the app is active: the car\'s (monkale-car), the page\'s is idle', /monkale-car/.test(sessions) && !/MonkaleFM io\.monkale\.fm\/MonkaleFM\/\d+ \(userId=0\)[\s\S]{0,600}state=PlaybackState \{state=PLAYING/.test(sessions), sessions.split('\n').filter((l) => /monkale-car|io\.monkale\.fm\/MonkaleFM/.test(l)).map((l) => l.trim()).slice(0, 3))
    const recent2 = await client('children', 'recent')
    check('a Station played in the car joins Recent', recent2.items?.[0]?.id === 'station:local-1' || recent2.items?.some((i) => i.id === 'station:local-1'), recent2.items?.map((i) => i.id))

    // --- handover, car then page, then page to car
    shell(`am start -n ${PACKAGE}/.MainActivity`)
    await sleep(1500)
    cdp = await Cdp.connect()
    await cdp.eval(`(() => {
      const a = new Audio(); a.src = 'http://10.0.2.2:${server.port}/live'; window.__aud = a; window.__pauses = 0
      navigator.mediaSession.setActionHandler('pause', () => { window.__pauses++; a.pause(); navigator.mediaSession.playbackState = 'paused' })
      navigator.mediaSession.setActionHandler('play', () => { a.play(); navigator.mediaSession.playbackState = 'playing' })
      return 1
    })()`)
    await cdp.eval(`(async () => { await window.__aud.play(); navigator.mediaSession.metadata = new MediaMetadata({ title: 'Page', artist: 'Page' }); navigator.mediaSession.playbackState = 'playing'; return 1 })()`)
    const carPaused = await waitState((s) => s.stateName === 'PAUSED', 15000)
    check('handover: the page starts playing, the car\'s player pauses', !!carPaused && (await cdp.eval('!window.__aud.paused')), carPaused)
    await client('play', 'station:local-1')
    const pagePaused = await (async () => {
      for (let i = 0; i < 30; i++) {
        if (await cdp.eval('window.__aud.paused')) return true
        await sleep(500)
      }
      return false
    })()
    const carBack = await waitState((s) => s.stateName === 'PLAYING')
    check('handover: the car starts playing, the page\'s audio pauses (through its own pause handler)', pagePaused && !!carBack && (await cdp.eval('window.__pauses')) >= 1, { pauses: await cdp.eval('window.__pauses') })
    cdp.close()
    cdp = null

    // --- search (Radio Browser) and voice search
    const found = await client('search', 'Athens Free', 40000)
    log('search:', { count: found.items?.length, first: found.items?.[0] })
    check('search returns up to 20 playable Stations from Radio Browser', found.items?.length > 0 && found.items.length <= 20 && found.items.every((i) => i.playable && /^station:/.test(i.id)), { count: found.items?.length, error: found.error })
    const first = found.items?.[0]
    await client('play', first.id)
    const searchPlay = await waitState((s) => s.stateName === 'PLAYING' && s.mediaId === first.id, 40000)
    check('a search result plays', !!searchPlay, { first: first.id, searchPlay })
    await client('pause')
    await waitState((s) => s.stateName === 'PAUSED', 10000)
    await client('playSearch', '')
    const lastPlaying = await waitState((s) => s.stateName === 'PLAYING', 30000)
    check('voice: an empty query plays the last Station', !!lastPlaying && lastPlaying.mediaId === first.id, lastPlaying)
    await client('pause')
    await client('playSearch', 'Athens Free')
    const voice = await waitState((s) => s.stateName === 'PLAYING', 40000)
    check('voice: "play Athens Free" finds and plays a Station', !!voice && /^station:/.test(voice.mediaId ?? ''), voice)
    await client('pause')

    // --- errors
    await client('play', 'station:dead-1')
    const err = await waitState((s) => s.stateName === 'ERROR', 40000)
    check('a dead Station gives a readable error, not silence', !!err && /Station/.test(err.errorMessage ?? '') && !/Exception|Source error/i.test(err.errorMessage ?? ''), err)

    // --- cold start again: the tree still comes from the file, and a force-stop in between is survived
    await client('disconnect')
    shell(`am force-stop ${PACKAGE}`)
    await sleep(1500)
    await client('connect', '', 30000)
    const favs2 = await client('children', 'favorites')
    check('after a force-stop the car still lists Favorites (state file)', favs2.items?.length === 2, favs2.items?.map((i) => i.id))
  } catch (e) {
    check('test run completed without an exception', false, String(e.stack || e))
  } finally {
    if (cdp) cdp.close()
    await server.close()
    const ok = summary()
    shell(`am force-stop ${PACKAGE}`, { soft: true })
    shell(`am force-stop ${CLIENT}`, { soft: true })
    await stopEmulator()
    process.exit(ok ? 0 : 1)
  }
}
main()
