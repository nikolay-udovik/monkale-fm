// The phone shell: bottom navigation (text labels), toasts and the one-time install hint. The player bar is PlayerBar.tsx.
// Rendered only while `mobile` is true (ui/mobile.ts). Spec §16, §17, phone layout.
import { useEffect, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { readJSON, writeJSON } from '../core/persist'
import { account, disclaimerOpen, installPrompt, setStatus, settings, status, vizFullscreen } from '../core/store'
import type { PageId, TabId } from '../core/types'
import { InstallButton, InstallHow } from './InstallNote'
import { gotoTab, openSettingsSection, pageUnder } from './actions'
import { currentInstallMode, dismissInstallHint, installHintSeen } from './install'
import { keyboardOpen } from './mobile'
import { TABS } from './tabs'
import { Who } from '../social/PersonaAvatar'
import { shownCountry } from '../social/country'

const NAV_LABEL: Record<PageId, string> = {
  discover: 'Discover',
  library: 'Library',
  settings: 'Settings',
}

export function BottomNav() {
  const active = pageUnder.value // with the Now playing sheet open, the page under it stays lit
  return (
    <nav class="mr-bnav" aria-label="Pages">
      {TABS.map((t) => (
        <button
          key={t.id}
          class={`mr-bnav__btn${active === t.id ? ' is-active' : ''}`}
          aria-current={active === t.id ? 'page' : undefined}
          onClick={() => gotoTab(t.id as TabId)}
        >
          {NAV_LABEL[t.id as PageId]}
        </button>
      ))}
    </nav>
  )
}

const INSTALL_HEADER_KEY = 'mr:v1:installHeaderHidden'
/** The header's Install button was hidden with its ✕: a browser user who does not want the app (user, 2026-12-19). */
export const installHeaderHidden = signal(readJSON<boolean>(INSTALL_HEADER_KEY, false) === true)
export function hideHeaderInstall(): void {
  writeJSON(INSTALL_HEADER_KEY, true)
  installHeaderHidden.value = true
  setStatus('Install hidden · Settings → About → Install as an app still offers it', 'info')
}

/** Compact header on phones: wordmark, Install (where offered), Account badge. GitHub stays in About and the welcome, not here. */
export function MobileHeaderRight() {
  const a = account.value
  return (
    <span class="mr-header__right">
      {!installHeaderHidden.value && installPrompt.value && (
        <span class="mr-installx">
          <InstallButton class="mr-gh mr-gh--install" label="Install" />
          <button class="mr-installx__x" aria-label="Hide the Install button" title="hide (Settings → About still installs)" onClick={hideHeaderInstall}>
            ✕
          </button>
        </span>
      )}
      {/* The name and flag only in Social mode: with it off nobody sees them. */}
      {settings.value.socialEnabled && (
        // Not a second Settings button: it opens Social mode's section, where the name and flag are set (user, 2026-12-21).
        <button class="mr-account" aria-label="Your name and flag: Social mode settings" onClick={() => openSettingsSection('social')}>
          {a ? <Who pubkey={a.pubkey} label={a.label} size={20} cc={shownCountry.value} /> : '…'}
        </button>
      )}
    </span>
  )
}

// ---------- toast ----------

const TOAST_MS = 4200
const TOAST_TITLE = { info: 'status', ok: 'ok', warn: 'warning', error: 'error' } as const

export function Toast() {
  const m = status.value
  const [shown, setShown] = useState<number | null>(null)
  useEffect(() => {
    if (!m) return setShown(null)
    setShown(m.at)
    const id = setTimeout(() => setShown(null), TOAST_MS)
    return () => clearTimeout(id)
  }, [m?.at, m?.text])
  // A quiet message (a search count) is already on screen under the search box: the status line takes it, the toast does not.
  if (!m || m.quiet || shown !== m.at || vizFullscreen.value) return null
  return (
    <div class={`mr-toast mr-toast--${m.level}`} data-title={TOAST_TITLE[m.level]} role="status" aria-live="polite" onClick={() => setShown(null)}>
      {m.text}
    </div>
  )
}

// ---------- install hint ----------

export function InstallHint() {
  const [gone, setGone] = useState(installHintSeen())
  if (gone || disclaimerOpen.value || keyboardOpen.value) return null
  void installPrompt.value
  if (currentInstallMode() === 'standalone') return null
  const close = () => {
    dismissInstallHint()
    setGone(true)
  }
  return (
    <div class="mr-hint" data-title="install" role="note">
      <div class="mr-hint__text">
        <InstallHow />
      </div>
      <div class="mr-hint__act">
        <InstallButton class="mr-chipbtn is-on" label="Install" />
        <button class="mr-chipbtn" onClick={close}>
          Got it
        </button>
      </div>
    </div>
  )
}
