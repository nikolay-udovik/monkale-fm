// Boot. Owner: ui agent.
import { render } from 'preact'
import { initPersistence, readJSON } from './core/persist'
import { activeTab, disclaimerOpen, favorites, history } from './core/store'
import { initAudio, unlockAudioOnTouch } from './audio'
import { initCovers } from './extras'
import { initAccount, initSocial } from './social'
import { initData } from './data'
import { runSearch } from './search'
import { defaultFilter, defaultPage, initLibrary, libraryFilter } from './library'
import { initBackNav } from './ui/backNav'
import { initGuideLink } from './ui/actions'
import { registerBackSteps } from './ui/backSteps'
import { initShare } from './share'
import { App } from './ui/App'
import { ErrorBoundary, Recovery } from './ui/ErrorBoundary'
import { startClock } from './ui/clock'
import { DISCLAIMER_KEY, needsDisclaimer } from './ui/disclaimer'
import { showKeysTipOnce } from './ui/tip'
import { initKeymap } from './ui/keymap'
import { startIdle } from './ui/idle'
import { startIpCountry } from './social/country'
import { initFullscreen } from './viz'
import { initPwa } from './ui/pwa'
import { initChatNotify } from './ui/chatNotify'
import { initMobile } from './ui/mobile'
import { initTheme } from './ui/themes'
import { initWallpaper } from './ui/wallpaper'
import { log } from './core/log'

async function boot(): Promise<void> {
  initPersistence()
  initTheme()
  initWallpaper()
  initAudio()
  initCovers()
  // Local QA lab (dev server with ?lab only). Dead code in production builds.
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('lab')) await import('./lab')
  initAccount()
  initSocial()
  initData()
  initLibrary()
  initKeymap()
  startIdle()
  startIpCountry()
  initFullscreen()
  initPwa()
  initChatNotify()
  initMobile()
  unlockAudioOnTouch()
  startClock()

  // Library when there is something in it, otherwise Discover with the top voted Stations.
  const nFav = favorites.value.length
  const nHist = history.value.length
  activeTab.value = defaultPage(nFav, nHist)
  libraryFilter.value = defaultFilter(nFav, nHist)
  // Discover's results also feed the map and the Live view, so search once at boot either way.
  void runSearch('').catch((e) => log('search', `initial search failed: ${String(e)}`, 'error'))

  // A #station=<uuid> link opens the Station page with a Play button.
  initShare()
  // A #search-guide link (from the README) opens the search guide.
  initGuideLink()
  // Phone: back steps back inside the app (closes a sheet, returns to the page before) instead of leaving it.
  registerBackSteps()
  initBackNav()

  // The key-label tip comes once: after the disclaimer is accepted, or now for someone who accepted it earlier.
  if (needsDisclaimer(readJSON<unknown>(DISCLAIMER_KEY, 0))) disclaimerOpen.value = true
  else setTimeout(showKeysTipOnce, 2500) // after the first search reports its status
}

const root = document.getElementById('app')!
try {
  await boot()
  render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>,
    root,
  )
} catch (e) {
  // A crash while booting (for example bad stored data) must not leave a blank page.
  console.error('monkale-fm boot error', e)
  render(<Recovery error={e} />, root)
}
