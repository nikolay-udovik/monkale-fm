// Header: wordmark, clickable tabs, Account badge, clock.
import { account, activeTab } from '../core/store'
import type { TabId } from '../core/types'
import { now } from './clock'
import { TABS } from './tabs'
import { gotoTab } from './actions'
import { pad2 } from '../core/util'
import { GITHUB_SOON, GITHUB_URL, openGithub } from './links'
import { mobile } from './mobile'
import { MobileHeaderRight } from './MobileShell'
import { Who } from '../social/PersonaAvatar'
import { shownCountry } from '../social/country'

function Clock() {
  const d = new Date(now.value)
  return (
    <time class="mr-clock" dateTime={d.toISOString()}>
      {pad2(d.getHours())}:{pad2(d.getMinutes())}:{pad2(d.getSeconds())}
    </time>
  )
}

function GithubButton() {
  return (
    <button class="mr-gh" disabled={!GITHUB_URL} title={GITHUB_URL ? 'source code on GitHub' : GITHUB_SOON} onClick={openGithub}>
      [ GitHub ]
    </button>
  )
}

function AccountBadge() {
  const a = account.value
  if (!a) return <span class="mr-account tone-muted">◉ …</span>
  return (
    <button class="mr-account" title="Account · open Settings" onClick={() => gotoTab('settings')}>
      <Who pubkey={a.pubkey} label={a.label} size={18} cc={shownCountry.value} />
    </button>
  )
}

export function Header() {
  const active = activeTab.value
  if (mobile.value) {
    return (
      <header class="mr-header">
        <span class="mr-wordmark">▓ monkale-fm</span>
        <MobileHeaderRight />
      </header>
    )
  }
  return (
    <header class="mr-header">
      <span class="mr-wordmark">▓ monkale-fm</span>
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
        <Clock />
      </span>
    </header>
  )
}
