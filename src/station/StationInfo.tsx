// What is known about a Station, in one place (user, 2026-12-18): Radio Browser's facts, refreshed once per Station, and
// what the stream says about itself in its ICY headers. Shown next to the cover on desktop and on the phone's details page.
import type { ComponentChildren } from 'preact'
import type { Station } from '../core/types'
import { flagEmoji } from '../core/flags'
import { streamInfo } from '../audio'

/** One fact line: a muted label column and the value. */
export function Fact(props: { k: string; children: ComponentChildren }) {
  return (
    <div class="st-detail">
      <span class="st-detail__k tone-muted">{props.k}</span>
      <span class="st-detail__v">{props.children}</span>
    </div>
  )
}

const num = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

export function homepageOf(st: Station): string | null {
  const url = st.homepage?.trim()
  return url && /^https?:\/\//i.test(url) ? url : null
}

/** The Station's page on radio-browser.info, or null for a Station that is not in the directory (`url:` ids). */
export function radioBrowserPage(st: Pick<Station, 'uuid'>): string | null {
  return st.uuid && !st.uuid.startsWith('url:') ? `https://www.radio-browser.info/history/${encodeURIComponent(st.uuid)}` : null
}

/** Every language the Station lists, `english, german`. Pure. */
export function languagesOf(st: Pick<Station, 'language' | 'languages'>): string {
  return (st.languages?.length ? st.languages : st.language ? [st.language] : []).join(', ')
}

/** `44.1 kHz · stereo`. Pure. */
export function audioFormat(h: { sampleRate?: number; channels?: number }): string {
  const sr = h.sampleRate ? `${(h.sampleRate / 1000).toFixed(h.sampleRate % 1000 ? 1 : 0)} kHz` : ''
  const ch = h.channels === 1 ? 'mono' : h.channels === 2 ? 'stereo' : h.channels ? `${h.channels} channels` : ''
  return [sr, ch].filter(Boolean).join(' · ')
}

export function StationInfo(props: { station: Station; preview?: boolean }) {
  const st = props.station
  const where = [st.state, st.country].filter((x) => x && x.trim()).join(', ')
  const langs = languagesOf(st)
  const sh = !props.preview && streamInfo.value?.uuid === st.uuid ? streamInfo.value : null
  const audio = [st.codec, st.bitrate ? `${st.bitrate} kbps` : '', sh ? audioFormat(sh) : '', st.hls ? 'HLS' : '', st.https ? 'https' : 'http'].filter(Boolean).join(' · ')
  const pop = [st.votes != null ? `▲ ${num(st.votes)} votes` : '', st.clickcount != null ? `${num(st.clickcount)} plays a day` : '', st.clicktrend ? `trend ${st.clicktrend > 0 ? '+' : ''}${st.clicktrend}` : ''].filter(Boolean).join(' · ')
  const home = homepageOf(st)
  // The stream's own name only when it says more than the directory's.
  const streamName = sh?.name && sh.name.trim().toLowerCase() !== st.name.trim().toLowerCase() ? sh.name : ''
  return (
    <div class="st-details__body">
      {where && (
        <Fact k="where">
          {st.countrycode ? `${flagEmoji(st.countrycode)} ` : ''}
          {where}
        </Fact>
      )}
      {langs && <Fact k={st.languages && st.languages.length > 1 ? 'languages' : 'language'}>{langs}</Fact>}
      {audio && <Fact k="stream">{audio}</Fact>}
      {streamName && <Fact k="on air as">{streamName}</Fact>}
      {sh?.description && <Fact k="about">{sh.description}</Fact>}
      {sh?.genre && <Fact k="genre">{sh.genre}</Fact>}
      {pop && <Fact k="popularity">{pop}</Fact>}
      {st.lastcheckok === false && (
        <Fact k="check">
          <span class="tone-warn">Radio Browser's last check failed</span>
        </Fact>
      )}
      {st.tags.length > 0 && <Fact k="tags">{st.tags.join(' · ')}</Fact>}
      {home && (
        <Fact k="homepage">
          <a href={home} target="_blank" rel="noopener noreferrer">
            {home.replace(/^https?:\/\//, '').replace(/\/$/, '')}
          </a>
        </Fact>
      )}
    </div>
  )
}
