// The welcome page's Social mode line, the consent dialog's Nostr text and Settings → Social share one readme.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'

vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { DEFAULT_SETTINGS, activeTab, cursors, disclaimerOpen, settings, status } from '../core/store'
import { App } from './App'
import { initKeymap } from './keymap'
import { DISCLAIMER_VERSION, welcomeReadmeOpen, welcomeSocial } from './disclaimer'
import { aboutSocialOpen, settingsFocus, settingsSection } from './state'
import { SocialReadme } from './SocialReadme'
import { hasConsent } from '../social'
import { consentRequest } from '../social/modals'
import { SocialModals } from '../social/SocialModals'
import { viewport } from './mobile'

let root: HTMLElement

beforeAll(() => initKeymap())
beforeEach(() => {
  localStorage.clear()
  settings.value = { ...DEFAULT_SETTINGS }
  welcomeSocial.value = null
  welcomeReadmeOpen.value = false
  aboutSocialOpen.value = false
  viewport.value = { w: 1280, h: 800, coarse: false }
})
afterEach(() => {
  render(null, root)
  root.remove()
  disclaimerOpen.value = false
  consentRequest.value = null
})

function mount(el: preact.VNode = <App />): void {
  cursors.value = {}
  root = document.createElement('div')
  document.body.appendChild(root)
  act(() => render(el, root))
}
const press = (key: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))
const welcome = () => root.querySelector('.mr-welcome') as HTMLElement
const toggle = () => root.querySelector('.mr-welcome button[role="switch"]') as HTMLButtonElement
const sum = () => root.querySelector('.mr-welcome summary') as HTMLElement
const readme = () => root.querySelector('.mr-welcome .mr-readme')

describe('welcome page: no telemetry and the Social mode line', () => {
  it('says there is no telemetry and offers an [ off ] toggle with a closed dropdown', () => {
    disclaimerOpen.value = true
    mount()
    const t = welcome().textContent ?? ''
    expect(t).toContain('no telemetry · no analytics · no tracking')
    expect(t).toContain('hosted on IPFS · no backend, no server of ours: the whole app is this one page')
    expect(t).not.toContain('counts plays') // the welcome page stays short (user, 2026-12-10)
    expect(t).toContain('social mode · optional · anonymous · see what others play and chat')
    expect(toggle().textContent).toBe('[ off ]')
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    expect(sum().textContent).toBe('▸ how it works')
    expect(readme()).toBeNull()
    expect(welcome().querySelector('details')!.hasAttribute('open')).toBe(false)
  })

  it('the dropdown opens and closes, and opens by itself when the toggle goes on', () => {
    disclaimerOpen.value = true
    mount()
    act(() => sum().click())
    expect(sum().textContent).toBe('▾ how it works')
    expect(readme()).not.toBeNull()
    act(() => sum().click())
    expect(readme()).toBeNull()
    act(() => toggle().click())
    expect(toggle().textContent).toBe('[ on ]')
    expect(readme()).not.toBeNull()
    expect(welcome().querySelector('.mr-fold__body')!.textContent).toContain('Pressing "I agree" turns Social mode on')
    expect(welcome().querySelector('details')!.hasAttribute('open')).toBe(true)
  })

  it('toggle on, then I agree: Social mode on, consent stored, no consent dialog', () => {
    disclaimerOpen.value = true
    mount(
      <>
        <App />
        <SocialModals />
      </>,
    )
    act(() => toggle().click())
    expect(settings.value.socialEnabled).toBe(false) // nothing happens before "I agree"
    expect(hasConsent()).toBe(false)
    press('Enter')
    expect(disclaimerOpen.value).toBe(false)
    expect(settings.value.socialEnabled).toBe(true)
    expect(hasConsent()).toBe(true)
    expect(consentRequest.value).toBeNull()
    expect(root.querySelector('.mr-soc__modal')).toBeNull()
  })

  it('toggle on, then I agree: jumps to Settings on Social, with the status message', () => {
    activeTab.value = 'discover'
    settingsSection.value = 'appearance'
    settingsFocus.value = 'nav'
    disclaimerOpen.value = true
    mount()
    act(() => toggle().click())
    press('Enter')
    expect(activeTab.value).toBe('settings')
    expect(settingsSection.value).toBe('social')
    expect(settingsFocus.value).toBe('section')
    expect(status.value?.text).toBe('Social mode is on · set your name and flag here')
    const panel = root.querySelector('.mr-settings__panel')!
    expect(panel.getAttribute('aria-label')).toBe('Social')
    expect(panel.textContent).toContain('Change name')
  })

  it('Social mode left off, then I agree: stays on Discover', () => {
    activeTab.value = 'discover'
    settingsSection.value = 'appearance'
    disclaimerOpen.value = true
    mount()
    press('Enter')
    expect(disclaimerOpen.value).toBe(false)
    expect(activeTab.value).toBe('discover')
    expect(settingsSection.value).toBe('appearance')
    expect(status.value?.text).not.toContain('set your name and flag')
  })

  it('toggle on, off, then I agree: Social mode stays off and nothing is stored', () => {
    disclaimerOpen.value = true
    mount()
    act(() => toggle().click())
    act(() => toggle().click())
    expect(toggle().textContent).toBe('[ off ]')
    const agree = [...root.querySelectorAll('.mr-welcome__act button')].find((b) => /I agree/.test(b.textContent ?? '')) as HTMLButtonElement
    act(() => agree.click())
    expect(disclaimerOpen.value).toBe(false)
    expect(settings.value.socialEnabled).toBe(false)
    expect(hasConsent()).toBe(false)
  })

  it('cannot be bypassed: Esc and the backdrop keep it open; Enter on the toggle means I agree', () => {
    disclaimerOpen.value = true
    mount()
    press('Escape')
    act(() => (root.querySelector('.mr-modal') as HTMLElement).click())
    expect(disclaimerOpen.value).toBe(true)
    act(() => toggle().focus())
    expect(toggle().textContent).toBe('[ off ]') // Enter did not toggle it
    expect(DISCLAIMER_VERSION).toBe(11)
    press('Enter')
    expect(disclaimerOpen.value).toBe(false)
    expect(settings.value.socialEnabled).toBe(false)
  })

  it('the toggle and the dropdown summary are tabbable', () => {
    disclaimerOpen.value = true
    mount()
    expect(toggle().tabIndex).toBe(0)
    expect(sum().tabIndex).toBe(0)
  })
})

describe('consent dialog and Settings', () => {
  it('the consent dialog explains Nostr in plain words, with no tools list or jargon', () => {
    consentRequest.value = { resolve: () => {} }
    mount(<SocialModals />)
    const t = root.textContent ?? ''
    for (const w of ['Nostr', 'decentralised', 'like peer-to-peer', 'no company behind it', 'nobody owns it', 'Nobody can post as you', 'Other listeners never see it']) expect(t, w).toContain(w)
    for (const w of ['What we use', 'NIP-', 'nostr-tools', 'blockchain']) expect(t, w).not.toContain(w)
    expect(root.querySelector('.mr-readme__tools')).toBeNull()
  })

  it('Settings → Social has no intro text, and an About Social mode row that opens the readme', () => {
    activeTab.value = 'settings'
    settingsSection.value = 'social'
    settingsFocus.value = 'section'
    mount()
    const t = root.querySelector('.mr-settings__panel')!.textContent ?? ''
    expect(t).not.toContain('Social mode is optional')
    expect(t).toContain('About Social mode')
    expect(root.querySelector('.mr-settings__panel .mr-readme')).toBeNull()
    const row = [...root.querySelectorAll('.mr-set')].find((r) => r.textContent?.includes('About Social mode')) as HTMLElement
    act(() => row.click())
    expect(root.querySelector('.mr-settings__panel .mr-readme')).not.toBeNull()
    expect(row.textContent).toContain('▾ hide')
  })

  it('the readme is the same markup on the welcome page, in Settings and on its own', () => {
    const alone = document.createElement('div')
    render(<SocialReadme />, alone)
    const text = alone.innerHTML
    expect(text).toContain('join the same Station')
    expect(text).toContain('Settings → Social')

    disclaimerOpen.value = true
    mount()
    act(() => sum().click())
    expect(readme()!.outerHTML).toBe(alone.querySelector('.mr-readme')!.outerHTML)
    disclaimerOpen.value = false
    render(null, root)
    root.remove()

    activeTab.value = 'settings'
    settingsSection.value = 'social'
    aboutSocialOpen.value = true
    mount()
    expect(root.querySelector('.mr-settings__panel .mr-readme')!.outerHTML).toBe(alone.querySelector('.mr-readme')!.outerHTML)
    render(null, alone)
  })

  it('the readme covers: what it does, anonymous, public list, Nostr, IP, switching off', () => {
    const el = document.createElement('div')
    render(<SocialReadme />, el)
    const t = el.textContent ?? ''
    for (const w of ['See which Stations other monkale-fm listeners are playing', 'join the same Station', 'chat with them', "Other listeners don't know who you are, and neither do we", 'no account, no email', 'random name and avatar', 'Others see:', 'the Station you are playing', 'country flag', 'messages you write', 'Nostr', 'like peer-to-peer', 'Those servers see your IP address', 'Other listeners never see it', 'Settings → Social']) expect(t, w).toContain(w)
    // no jargon in the readme, and the IP note only in the Nostr part
    for (const w of ['Presence', 'Persona', 'Relays see it']) expect(t, w).not.toContain(w)
    render(null, el)
  })
})

describe('code of conduct (user, 2026-12-10: the README rows, in the app)', () => {
  it('the Social readme ends with the five chat rules and the mute line', () => {
    const el = document.createElement('div')
    render(<SocialReadme />, el)
    const text = el.textContent ?? ''
    expect(text).toContain('Chat rules.')
    for (const w of ['Be kind. People come here to listen to music.', 'No hate, harassment, or threats.', 'No spam, no ads, no scams.', "Don't share anybody's personal info, including your own.", 'Nothing illegal where you or they live.', 'Anyone can mute anyone. Muted people disappear for you.']) expect(text, w).toContain(w)
    render(null, el)
  })
})
