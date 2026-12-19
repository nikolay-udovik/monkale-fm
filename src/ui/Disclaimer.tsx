// First-run welcome: one terminal-style boot list, nothing else (user, 2026-12-09). Closes only through "I agree".
// Spec §14, §18, §30+ (welcome gate). Social/public details live in the Social mode consent dialog.
import type { ComponentChildren } from 'preact'
import { disclaimerOpen, installPrompt } from '../core/store'
import { Btn, Modal } from './kit'
import { GITHUB_SOON, GITHUB_URL, LICENSE_URL, RADIO_BROWSER_URL, openGithub, IPFS_URL } from './links'
import { acceptDisclaimer, toggleWelcomeSocial, welcomeReadmeOpen, welcomeSocialOn } from './disclaimer'
import { socialBlockedReason } from '../social'
import { SocialReadme } from './SocialReadme'
import { currentInstallMode, promptInstall } from './install'
import { mobile } from './mobile'
import { LEGAL_TEXT } from './legal'

type Tag = 'i' | 'ok' | '--' | '!!'
const TONE: Record<Tag, string> = { i: 'tone-accent', ok: 'tone-accent2', '--': 'tone-warn', '!!': 'tone-error' }
const STEP_MS = 140

function Ext(props: { href: string; children: ComponentChildren }) {
  return (
    <a href={props.href} target="_blank" rel="noopener noreferrer">
      {props.children}
    </a>
  )
}

/** "you can install it as an app": a button where the browser offers it, the Share steps on iOS, the browser menu otherwise. */
function installLine(): { tag: Tag; body: ComponentChildren } {
  const mode = (installPrompt.value, currentInstallMode())
  if (mode === 'standalone') return { tag: 'ok', body: 'installed as an app' }
  if (mode === 'prompt')
    return { tag: 'ok', body: <>you can install it as an app <Btn onClick={() => void promptInstall()}>Install</Btn></> }
  if (mode === 'ios') return { tag: 'ok', body: <>you can install it as an app: Share → Add to Home Screen</> }
  return { tag: 'ok', body: <>you can install it as an app from your browser menu</> }
}

/** "social mode · optional · anonymous": an [ off ] / [ on ] switch and the readme in a dropdown. Applied by "I agree". */
function socialLine(): { tag: Tag; body: ComponentChildren } {
  const blocked = socialBlockedReason()
  const text = 'social mode · optional · anonymous · see what others play and chat · more fun with others'
  if (blocked) {
    return { tag: '--', body: <>{text} <span class="tone-muted" title={blocked}>[ not available here ]</span></> }
  }
  const on = welcomeSocialOn()
  const open = welcomeReadmeOpen.value
  return {
    tag: on ? 'ok' : '--',
    body: (
      <>
        {text}
        <button class={`mr-btn tone-${on ? 'accent2' : 'muted'}`} role="switch" aria-checked={on} aria-label="Social mode" onClick={toggleWelcomeSocial}>
          [ {on ? 'on' : 'off'} ]
        </button>
        <details class="mr-fold" open={open}>
          <summary
            class="mr-fold__sum"
            tabIndex={0}
            onClick={(e) => {
              e.preventDefault()
              welcomeReadmeOpen.value = !welcomeReadmeOpen.value
            }}
          >
            {open ? '▾' : '▸'} how it works
          </summary>
          {open && (
            <div class="mr-fold__body">
              {on && <p class="tone-accent2">Pressing "I agree" turns Social mode on. It counts as your consent to everything listed below.</p>}
              <SocialReadme />
            </div>
          )}
        </details>
      </>
    ),
  }
}

function lines(): { tag: Tag; body: ComponentChildren }[] {
  return [
    { tag: 'i', body: <>MonkaleFM · a <Ext href={RADIO_BROWSER_URL}>Radio Browser</Ext> client in vim / tui style</> },
    { tag: 'ok', body: 'free · no ads · no registration needed' },
    { tag: 'ok', body: 'no telemetry · no analytics · no tracking' },
    { tag: 'ok', body: <>hosted on <Ext href={IPFS_URL}>IPFS</Ext> · no backend, no server of ours: the whole app is this one page</> },
    { tag: 'ok', body: 'favorites and settings stay in this browser' },
    installLine(),
    socialLine(),
    {
      tag: 'i',
      body: (
        <>
          open source · contributions welcome ·{' '}
          {GITHUB_URL ? (
            <Btn onClick={openGithub}>GitHub</Btn>
          ) : (
            <span class="tone-muted" title={GITHUB_SOON}>
              GitHub (coming soon)
            </span>
          )}
        </>
      ),
    },
    { tag: 'i', body: <>license · <Ext href={LICENSE_URL}>MIT</Ext> · provided as is, without warranty</> },
    {
      tag: '!!',
      body: LEGAL_TEXT,
    },
  ]
}

export function Disclaimer() {
  if (!disclaimerOpen.value) return null
  const ls = lines()
  return (
    <Modal title="MonkaleFM · welcome">
      <div class="mr-welcome" aria-label="welcome">
        {ls.map((l, i) => (
          <div class="mr-welcome__line" key={i} style={{ '--d': `${120 + i * STEP_MS}ms` } as never}>
            <span class={`mr-welcome__tag ${TONE[l.tag]}`}>[{l.tag.padStart(2)}]</span>
            <span class="mr-welcome__body">{l.body}</span>
          </div>
        ))}
        <div class="mr-welcome__act" style={{ '--d': `${120 + ls.length * STEP_MS}ms` } as never}>
          <Btn onClick={acceptDisclaimer}>{mobile.value ? 'I agree · start listening' : 'I agree · start listening · Enter'}</Btn>
          <span class="mr-cursor" aria-hidden="true">█</span>
        </div>
      </div>
    </Modal>
  )
}
