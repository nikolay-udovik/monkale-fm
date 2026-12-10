// The Social mode readme, written once: the welcome page dropdown, Settings → Social and the consent dialog
// all render these pieces, so the texts cannot drift apart. Plain English.
import { flagEmoji } from '../core/flags'
import { NOSTR_URL } from './links'
import './readme.css'

function Ext(props: { href: string; children: string }) {
  return (
    <a href={props.href} target="_blank" rel="noopener noreferrer">
      {props.children}
    </a>
  )
}

/** What becomes public. `flag` is the detected country code for the consent dialog; the other places say it in general. */
export function PublicList(props: { flag?: string | null }) {
  const f = props.flag
  return (
    <ul class="mr-readme__list">
      <li>the Station you are playing</li>
      <li>your random name, such as GlitchRonin #4abf09 (or a nickname you pick)</li>
      <li>
        your country flag{f ? ` (${flagEmoji(f)} ${f})` : ''}, <b>unless you turn it off</b>
        {f ? ' here' : ' in Settings → Social'}: then others see a 🏴‍☠️
      </li>
      <li>the messages you write in a Station's chat</li>
    </ul>
  )
}

/**
 * How it works, in plain words (user, 2026-12-10: no jargon, no tools list; the IP note lives here only). Nostr is
 * relay-based, not strictly peer-to-peer, so it says "decentralised … like peer-to-peer": true and simple.
 */
export function NostrAbout() {
  return (
    <>
      <p>
        It runs on <Ext href={NOSTR_URL}>Nostr</Ext>, an open, decentralised network: like peer-to-peer, there is no central server and no company behind it. Many independent servers pass the
        messages along, so nobody owns it and nobody can switch it off. Nobody can post as you.
      </p>
      <p>
        Those servers see your IP address, as every website does, and as the radio Station you listen to already does. Other listeners never see it. Messages may stay on those servers.
      </p>
    </>
  )
}

/** The code of conduct for the Station chats (the same rows as the README). */
export const CONDUCT_RULES: readonly string[] = [
  'Be kind. People come here to listen to music.',
  'No hate, harassment, or threats.',
  'No spam, no ads, no scams.',
  "Don't share anybody's personal info, including your own.",
  'Nothing illegal where you or they live.',
]
export const CONDUCT_MUTE = 'Anyone can mute anyone. Muted people disappear for you.'

export function ConductList() {
  return (
    <>
      <ul class="mr-readme__list">
        {CONDUCT_RULES.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <p>{CONDUCT_MUTE}</p>
    </>
  )
}

/** The whole readme. */
export function SocialReadme() {
  return (
    <div class="mr-readme">
      <p>
        <b>What it does.</b> See which Stations other monkale-fm listeners are playing right now, join the same Station with one click, and chat with them there.
      </p>
      <p>
        <b>Anonymous.</b> Other listeners don't know who you are, and neither do we: no account, no email. You get a random name and avatar, made in your browser.
      </p>
      <p>
        <b>Others see:</b>
      </p>
      <PublicList />
      <p>
        <b>How it works.</b>
      </p>
      <NostrAbout />
      <p>
        <b>Chat rules.</b>
      </p>
      <ConductList />
      <p>
        <b>Off any time</b> in Settings → Social.
      </p>
    </div>
  )
}
