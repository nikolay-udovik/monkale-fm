// Settings → Search guide: how to search, in plain words, examples first. Each part has an anchor (`sg-…`) so the search box
// can open the guide at the part a suggestion is about (`r:` opens "Near a place"). The query language is monkale-fm's own
// (src/search/query.ts); Radio Browser only has an API for developers.
import { RADIO_BROWSER_URL } from './links'
import './readme.css'

/** The guide's parts, by anchor id. */
export const GUIDE_PARTS = {
  basics: 'sg-basics',
  combine: 'sg-combine',
  near: 'sg-near',
  quality: 'sg-quality',
  order: 'sg-order',
  more: 'sg-more',
  data: 'sg-data',
} as const
export type GuidePart = keyof typeof GUIDE_PARTS

/** Which part of the guide explains a typed keyword (`r:` → near). Null for a word that is not one. */
export function guidePartFor(keyword: string): GuidePart | null {
  const k = keyword.toLowerCase()
  if (/^(near|r|radius):/.test(k)) return 'near'
  if (/^(br>=|br<=|br:|codec:)/.test(k)) return 'quality'
  if (k.startsWith('sort:')) return 'order'
  if (/^(cc|country|lang|language):/.test(k)) return 'combine'
  if (/^(votes>=|clicks>=|limit:)/.test(k) || ['https', 'geo', 'hls', '-hls', 'fav'].includes(k)) return 'more'
  return null
}

function Ex(props: { children: string }) {
  return <code class="mr-sguide__ex">{props.children}</code>
}

function Row(props: { ex: string; children: preact.ComponentChildren }) {
  return (
    <div class="mr-sguide__row">
      <Ex>{props.ex}</Ex>
      <span>{props.children}</span>
    </div>
  )
}

export function SearchGuide() {
  return (
    <div class="mr-readme mr-sguide">
      <section id={GUIDE_PARTS.basics}>
        <p>
          <b>Just type.</b> A station's name, a genre, a country or a language. While you type, the list under the box says what
          each suggestion is: <span class="tone-accent2">♪ genre</span>, <span class="tone-accent">⚑ country</span>,{' '}
          <span class="tone-warn">¶ language</span>, or <span class="tone-muted">⌕ name</span> (your words searched in station names).
        </p>
        <Row ex="Enter">searches what you typed; ↓ to a row first and Enter takes it (it is marked ↵)</Row>
        <Row ex="Tab">puts a genre, country or language in and stays, so you can add another</Row>
        <Row ex="hip hop">the genre, in every spelling (hiphop, hip-hop)</Row>
        <Row ex="athens free radio">a station by its name</Row>
        <Row ex={'"just radio"'}>quotes: these exact words in the name, never a genre</Row>
        <Row ex="(empty)">the most voted stations</Row>
      </section>

      <section id={GUIDE_PARTS.combine}>
        <p>
          <b>Combining.</b> Two countries mean either of them, two genres too. A country and a genre mean both.
        </p>
        <Row ex="ukr Tab pol Tab jazz">jazz from Ukraine or Poland</Row>
        <Row ex="cc:UA,PL">the same countries, typed by their codes</Row>
        <Row ex={'country:"united kingdom"'}>a country by its full name</Row>
        <Row ex="lang:french">a language (its own name works too: français, русский)</Row>
        <Row ex="#jazz #blues">genres typed directly</Row>
      </section>

      <section id={GUIDE_PARTS.near}>
        <p>
          <b>Near a place.</b> Stations around a city, within a distance. The map flies there.
        </p>
        <Row ex="near:Lisbon">within 100 km of Lisbon</Row>
        <Row ex="near:Lisbon r:30">r is the radius: within 30 km (up to 20000)</Row>
        <Row ex="near:38.7,-9.1">around a point (latitude, longitude)</Row>
        <Row ex="jazz near:Berlin">combines with anything else</Row>
      </section>

      <section id={GUIDE_PARTS.quality}>
        <p>
          <b>Sound quality.</b> br is the bitrate in kbps: higher is better sound.
        </p>
        <Row ex="br>=192">192 kbps and up</Row>
        <Row ex="br<=64">64 kbps or less (light on mobile data)</Row>
        <Row ex="br:128-256">between 128 and 256</Row>
        <Row ex="codec:aac">a format: mp3, aac, ogg… (codec:aac,mp3 for either)</Row>
      </section>

      <section id={GUIDE_PARTS.order}>
        <p>
          <b>Order.</b> The most voted first, unless you say otherwise. The Sort list in the filters does the same.
        </p>
        <Row ex="sort:clicks">the most played</Row>
        <Row ex="sort:trend">rising right now</Row>
        <Row ex="sort:bitrate">the best sound first</Row>
        <Row ex="sort:name">A to Z (also country, codec)</Row>
        <Row ex="sort:random">shuffled</Row>
        <Row ex="sort:-name">a minus turns it round (Z to A); sort:votes,bitrate sorts by both</Row>
      </section>

      <section id={GUIDE_PARTS.more}>
        <p>
          <b>More.</b>
        </p>
        <Row ex="fav">only your Favorites</Row>
        <Row ex="https">only secure streams (they play everywhere)</Row>
        <Row ex="geo">only stations with a place on the map</Row>
        <Row ex="hls / -hls">only, or no, HLS streams</Row>
        <Row ex="votes>=100">at least 100 votes (clicks&gt;=50: played at least 50 times in the last day)</Row>
        <Row ex="limit:50">at most 50 at a time (default: Settings → Stations per page, 500; the list loads more as you scroll)</Row>
        <Row ex="⚄ lucky">plays a random station that fits your search</Row>
      </section>

      <section id={GUIDE_PARTS.data}>
        <p>
          <b>Where it comes from.</b> Every station, genre and language comes from{' '}
          <a href={RADIO_BROWSER_URL} target="_blank" rel="noopener noreferrer">
            Radio Browser
          </a>
          , typed in by people. So some are odd: a genre with three spellings, a language like "язык: русский". The search merges
          what it can; anything wrong can be fixed there, for everyone.
        </p>
      </section>
    </div>
  )
}
