// Settings → About: one short text page, in plain English (user, 2026-12-10).
import {
  COVER_ART_ARCHIVE_URL,
  GITHUB_SOON,
  GITHUB_URL,
  IPFS_URL,
  ITUNES_URL,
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
        <b>What it is.</b> MonkaleFM is a free, open-source web radio: a console-style client for <Ext href={RADIO_BROWSER_URL}>Radio Browser</Ext>, the open directory of internet radio Stations.
      </p>
      <p>
        <b>How to use it.</b> Discover finds Stations (search, or the map). Station shows what is playing, with the Visualizer and the EQ. Library keeps your Favorites and History. Press <kbd>?</kbd> for the
        keys and <kbd>:</kbd> for commands; everything also works by mouse and touch.
      </p>
      <p>
        <b>How it is built.</b> One page hosted on <Ext href={IPFS_URL}>IPFS</Ext>: no backend, no server of ours. Your Favorites and settings stay in this browser, under this address; back them up in Data. The optional Social mode runs on
        Nostr, see{' '}
        <button class="mr-readme__link" onClick={() => openSettingsSection('social')}>
          Social
        </button>
        .
      </p>
      {shell ? (
        <p>
          <b>The app.</b> This is the MonkaleFM app, not a web page, so the browser's limits don't apply: Stations that stream only over http play, and the Visualizer, the EQ and recording work on every
          Station.
        </p>
      ) : (
        <p>
          <b>Browser limits.</b> MonkaleFM is a PWA, a page served over https, so the browser's rules apply. Stations that stream only over http can't play inside the page: the ↗ open stream button plays them
          in a new tab. The Visualizer, the EQ and recording need the Station's server to allow it (CORS); when it doesn't, the Station still plays, without them. On an iPhone, Safari gives no audio data for
          live streams, so the Visualizer stays flat. Most Stations work fully.
        </p>
      )}
      <p>
        <b>Sources.</b> Album covers come from <Ext href={ITUNES_URL}>iTunes</Ext>, <Ext href={MUSICBRAINZ_URL}>MusicBrainz</Ext>, the <Ext href={COVER_ART_ARCHIVE_URL}>Cover Art Archive</Ext> and{' '}
        <Ext href={WIKIPEDIA_URL}>Wikipedia</Ext>. Switch them off in{' '}
        <button class="mr-readme__link" onClick={() => openSettingsSection('appearance')}>
          Appearance
        </button>
        .
      </p>
      <p>
        <b>Thanks.</b> To <Ext href={RADIO_BROWSER_URL}>Radio Browser</Ext> and its volunteers for the Station directory, to <Ext href={NOSTR_URL}>Nostr</Ext> for an open network nobody owns, and to{' '}
        <Ext href={IPFS_URL}>IPFS</Ext> for hosting without a server, and to <Ext href={PINATA_URL}>Pinata</Ext> for pinning it for free.
      </p>
      <p>
        <b>Legal.</b> {LEGAL_TEXT}
      </p>
      <p>
        <b>License.</b> MIT.{' '}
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
