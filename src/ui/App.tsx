// The console shell.
import { activeTab, getCursor, nowPlaying } from '../core/store'
import { DataModals } from '../data'
import { SocialModals } from '../social'
import { ShareSheet } from '../share'
import { Box } from './kit'
import { Header } from './Header'
import { GatewayBanner } from './GatewayBanner'
import { PlayerBar } from './PlayerBar'
import { CommandLine, StatusLine } from './StatusLine'
import { Help } from './Help'
import { VizFullscreen } from '../viz'
import { EqSheet } from '../audio'
import { Disclaimer } from './Disclaimer'
import { BottomNav, InstallHint, Toast } from './MobileShell'
import { mobile, tablet, touch } from './mobile'
import { TABS, TABS_BY_ID } from './tabs'
import { TAB_META, keysShown, splashOpen } from './state'
import { closeNowPlaying, isListTab, pageUnder, tabList } from './actions'
import './app.css'
import './mobile.css'

function PaneCount() {
  const tab = activeTab.value
  if (!isListTab(tab)) return null
  const n = tabList(tab).length
  return <span>{n ? `${Math.min(getCursor(tab), n - 1) + 1}/${n}` : '0'}</span>
}

function Main() {
  const sheet = activeTab.value === 'station'
  // The page stays mounted under the Now playing sheet (hidden, not removed): closing the sheet finds it as it was, list,
  // scroll and all.
  const id = sheet ? pageUnder.value : activeTab.value
  const tab = TABS_BY_ID[id]
  const i = TABS.indexOf(tab)
  const meta = TAB_META.find((m) => m.id === id)
  return (
    <>
      {/* Only list pages have a count; on the others no right label at all (an empty one leaves a gap in the frame's top line). */}
      <Box class={`mr-main${sheet ? ' is-under' : ''}`} title={`${i + 1} ${meta?.name ?? tab.label}`} right={isListTab(id) ? <PaneCount /> : undefined}>
        <tab.View key={tab.id} />
      </Box>
      {sheet && <NowPlayingSheet />}
    </>
  )
}

/** The Now playing sheet: what plays, big, over the page it was opened from. `N`, Esc, a click on its title or back close it. */
function NowPlayingSheet() {
  const View = TABS_BY_ID.station.View
  return (
    <Box
      class="mr-main mr-sheet"
      boxKey="N"
      title={
        // `[N] Now playing`: the key opens and closes it; a click on the title closes it too.
        <button class="mr-sheet__close" onClick={closeNowPlaying} title="close (N or Esc)">
          Now playing
        </button>
      }
    >
      {/* Phone: a handle on top; a tap or a swipe down closes the sheet. */}
      {touch.value && <SheetHandle />}
      <View />
    </Box>
  )
}

function SheetHandle() {
  let y0 = 0
  return (
    <button
      class="mr-sheet__handle"
      aria-label="Close Now playing"
      onPointerDown={(e) => (y0 = e.clientY)}
      onPointerUp={(e) => {
        if (e.clientY - y0 > 30 || Math.abs(e.clientY - y0) < 10) closeNowPlaying()
      }}
    >
      <span aria-hidden="true">⌄</span>
    </button>
  )
}

function Splash() {
  if (!splashOpen.value) return null
  return (
    <div class="mr-splash" onClick={() => (splashOpen.value = false)}>
      <div class="mr-splash__mark">▓ monkale-fm</div>
      <div class="tone-muted">idle · playback stopped</div>
      <div class="tone-accent">
        press any key<span class="mr-cursor"> █</span>
      </div>
    </div>
  )
}

export function App() {
  const phone = mobile.value
  const touchUi = touch.value
  // The key labels (`data-key` badges) show only on desktop, while `?` has them on.
  const keys = !touchUi && keysShown.value
  return (
    <div class={`mr-app${phone ? ' is-mobile' : ''}${tablet.value ? ' is-tablet' : ''}${touchUi ? ' is-touch' : ''}${touchUi && nowPlaying.value.station ? ' has-bar' : ''}${keys ? ' keys-on' : ''}`}>
      <div class="mr-top">
        <GatewayBanner />
        <Header />
      </div>
      <div class="mr-body">
        <Main />
      </div>
      <PlayerBar />
      {phone ? <BottomNav /> : touchUi ? null : <StatusLine />}
      <CommandLine />
      <Help />
      <Disclaimer />
      <DataModals />
      <ShareSheet />
      <SocialModals />
      <VizFullscreen />
      {touchUi && (
        <>
          <InstallHint />
          <Toast />
          <EqSheet />
        </>
      )}
      <Splash />
    </div>
  )
}
