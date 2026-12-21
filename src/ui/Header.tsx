// Header: wordmark, clickable tabs, Account badge. No clock (user, 2026-12-11).
import { account, settings } from '../core/store'
import type { TabId } from '../core/types'
import { TABS } from './tabs'
import { gotoTab, openSettingsSection, pageUnder } from './actions'
import { GITHUB_SOON, GITHUB_URL, openGithub } from './links'
import { mobile } from './mobile'
import { MobileHeaderRight } from './MobileShell'
import { Who } from '../social/PersonaAvatar'
import { shownCountry } from '../social/country'

function GithubButton() {
  return (
    <button class="mr-gh" disabled={!GITHUB_URL} title={GITHUB_URL ? 'source code on GitHub' : GITHUB_SOON} onClick={openGithub}>
      [ GitHub ]
    </button>
  )
}

function AccountBadge() {
  const a = account.value
  // The name and flag are what others see in Social mode; with it off there is nobody to show them to.
  if (!settings.value.socialEnabled) return null
  if (!a) return <span class="mr-account tone-muted">◉ …</span>
  return (
    // Not a second Settings button: it opens Social mode's section, where the name and flag are set (user, 2026-12-21).
    <button class="mr-account" title="Your name and flag · Social mode settings" onClick={() => openSettingsSection('social')}>
      <Who pubkey={a.pubkey} label={a.label} size={18} cc={shownCountry.value} />
    </button>
  )
}

export function Header() {
  const active = pageUnder.value // with the Now playing sheet open, the page under it stays lit
  if (mobile.value) {
    return (
      <header class="mr-header">
        <span class="mr-wordmark">▓ MonkaleFM</span>
        <MobileHeaderRight />
      </header>
    )
  }
  return (
    <header class="mr-header">
      <span class="mr-wordmark">▓ MonkaleFM</span>
      <nav class="mr-tabs" role="tablist" aria-label="Tabs">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={active === t.id}
            class={`mr-tab${active === t.id ? ' is-active' : ''}`}
            onClick={() => gotoTab(t.id as TabId)}
          >
            <span class="mr-tab__n">{i + 1}</span> {t.label}
          </button>
        ))}
      </nav>
      <span class="mr-header__right">
        <GithubButton />
        <AccountBadge />
      </span>
    </header>
  )
}
