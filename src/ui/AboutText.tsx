// Settings → About: one short text page, in plain English (user, 2026-12-10).
import {
  COVER_ART_ARCHIVE_URL,
  GITHUB_SOON,
  GITHUB_URL,
  IPFS_URL,
  ITUNES_URL,
  LICENSE_URL,
  MUSICBRAINZ_URL,
  NOSTR_URL,
  PINATA_URL,
  RADIO_BROWSER_URL,
  WIKIPEDIA_URL,
} from './links'
import { LEGAL_TEXT } from './legal'
import { openSettingsSection } from './actions'
import { shell } from '../core/shell'
import './readme.css'

function Ext(props: { href: string; children: string }) {
  return (
    <a href={props.href} target="_blank" rel="noopener noreferrer">
      {props.children}
    </a>
  )
}

export function AboutText() {
  return (
    <div class="mr-readme mr-about">
      <p>
        <b>What it is.</b> MonkaleFM is a free, open-source radio: a console-style client for <Ext href={RADIO_BROWSER_URL}>Radio Browser</Ext>, the open directory of internet radio Stations.
      </p>
      <p>
        <b>How to use it.</b> Discover finds Stations (search, or the map). Now playing shows what plays, big, with the Visualizer and the EQ. Library keeps your Favorites and Recent. Press{' '}
        <kbd>?</kbd> to see the keys; everything also works by mouse and touch.
      </p>
      <p>
        <b>Ways to run it.</b> The simplest: in a browser, nothing to install, with the browser's limits. On Linux and mac: the desktop app, from Homebrew (it's Electron, ~120 MB). On Windows: one
        portable .exe. On Android: the APK, ~2 MB, with Android Auto. No iPhone app: use the browser, or Add to Home Screen.
      </p>
      {shell ? (
        <p>
          <b>The app.</b> This is the MonkaleFM app, not a web page, so the browser's limits don't apply: Stations that stream only over http play, and the Visualizer, the EQ and recording work on every
          Station.
        </p>
      ) : (
        <p>
          <b>Browser limits.</b> MonkaleFM is a PWA, a page served over https, so the browser's rules apply. Stations that stream only over http can't play inside the page: the ↗ open stream button plays them
          in a new tab. The Visualizer, the EQ and recording need the Station's server to allow it (CORS); when it doesn't, the Station still plays, without them. On iPhone and iPad it's a plain player: no
          Visualizer, EQ or recording. Most Stations work fully.
        </p>
      )}
      <p>
        <b>How it is built.</b> No registration, no login, no ads. There is no backend: MonkaleFM is only a client. It talks straight to <Ext href={RADIO_BROWSER_URL}>Radio Browser</Ext> and to the
        stations, and I don't run any server, so nothing collects your data. No statistics, no analytics, no tracking. Your favorites and settings are stored on this device; export them to a file and
        import them back in Data. Social mode is optional and runs on Nostr, see{' '}
        <button class="mr-readme__link" onClick={() => openSettingsSection('social')}>
          Social
        </button>
        .
      </p>
      <p>
        <b>Sources.</b> Album covers come from <Ext href={ITUNES_URL}>iTunes</Ext>, <Ext href={MUSICBRAINZ_URL}>MusicBrainz</Ext>, the <Ext href={COVER_ART_ARCHIVE_URL}>Cover Art Archive</Ext> and{' '}
        <Ext href={WIKIPEDIA_URL}>Wikipedia</Ext>. Switch them off in{' '}
        <button class="mr-readme__link" onClick={() => openSettingsSection('appearance')}>
          Appearance
        </button>
        .
      </p>
      <p>
        <b>Thanks.</b> To <Ext href={RADIO_BROWSER_URL}>Radio Browser</Ext> and its volunteers for the Station directory, to <Ext href={NOSTR_URL}>Nostr</Ext> for an open network nobody owns, to{' '}
        <Ext href={IPFS_URL}>IPFS</Ext> for hosting without a server, and to <Ext href={PINATA_URL}>Pinata</Ext> for pinning it for free.
      </p>
      <p>
        <b>Legal.</b> {LEGAL_TEXT}
      </p>
      <p>
        <b>License.</b> <Ext href={LICENSE_URL}>MIT</Ext>.{' '}
        {GITHUB_URL ? (
          <>
            Source: <Ext href={GITHUB_URL}>GitHub</Ext>.
          </>
        ) : (
          <>Source: {GITHUB_SOON}.</>
        )}
      </p>
    </div>
  )
}
