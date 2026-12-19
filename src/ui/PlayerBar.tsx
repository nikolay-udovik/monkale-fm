// The player bar: on every page, bottom of the desktop window and above the phone's bottom navigation.
// ❚❚ ⏮ ⏭ (each with its key while the key labels are on), cover, flag + Station — track, access badge, volume, ★, ♡ (the song), share, ⛶. Clicking the name opens the Station page.
import { useEffect, useState } from 'preact/hooks'
import { activeTab, cover, favoriteUuids, nowPlaying, settings } from '../core/store'
import type { NowPlaying, PlayState, Station } from '../core/types'
import { flagEmoji } from '../core/flags'
import { eqSheetOpen, next, plainAudio, prev, retryLabel, toggleMute, togglePause, toggleRecording } from '../audio'
import { formatElapsed } from '../core/util'
import { toggleVizFullscreen } from '../viz'
import { openShare } from '../share'
import { AccessBadge } from './kit'
import { VolumeBar, VolumeMeter } from './VolumeControl'
import { openNowPlaying, toggleFavorite } from './actions'
import { mobile, touch } from './mobile'
import { CoverArt, trackSeed } from '../extras'
import { LiveStrip, Marquee } from './PbarLive'
import { GLYPH, favGlyph, likeGlyph } from './glyphs'
import { reducedMotion } from './pbarMotion'
import { canLike, likePlaying, nowLiked } from '../library/songlog'

/** "Artist — Track", else the raw stream title, else ''. */
export function trackText(np: Pick<NowPlaying, 'artist' | 'track' | 'title'>): string {
  return np.artist && np.track ? `${np.artist} — ${np.track}` : np.title || ''
}

const STATE_TEXT: Partial<Record<PlayState, string>> = {
  loading: 'tuning…',
  error: 'error: press ▶ to retry',
  paused: 'paused',
}

/** What the second part of the title line says: a state while tuning or failing, else the track, else a muted "no title". */
export function barSubtitle(np: Pick<NowPlaying, 'state' | 'artist' | 'track' | 'title'>): { text: string; muted: boolean; tone?: 'error' } {
  const s = STATE_TEXT[np.state]
  if (np.state === 'error') return { text: s!, muted: false, tone: 'error' }
  const t = trackText(np)
  if (np.state === 'reconnecting') return { text: retryLabel(), muted: true } // "retrying… 2/5"
  if (np.state === 'loading') return { text: s!, muted: true }
  if (t) return { text: t, muted: false }
  return { text: np.state === 'paused' ? 'paused' : 'no title', muted: true }
}

/** The bar thumbnail: while a Station is loaded it is always art (pixel cover, the picture, or seeded art); the note glyph is only for no Station. */
function Thumb(props: { st: Station | null }) {
  const c = cover.value
  const np = nowPlaying.value
  if (!props.st)
    return (
      <span class="mr-thumb">
        <span aria-hidden="true">♪</span>
      </span>
    )
  return (
    <span class="mr-thumb mr-thumb--art">
      <CoverArt size="xs" station={props.st} url={c?.url ?? props.st.favicon} source={c?.source ?? 'favicon'} title={trackSeed(np)} />
    </span>
  )
}

const noFocus = (e: MouseEvent) => e.preventDefault()

/** A bar button. Takes no DOM focus on click, so Enter and j/k stay with the page. */
/** ● Record lives here, with the other actions on what is playing (user, 2026-12-10). `● 1:23` while recording. */
function RecordBtn(props: { np: NowPlaying; hasStation: boolean }) {
  const rec = props.np.recording
  const [, setN] = useState(0)
  useEffect(() => {
    if (!rec) return
    const id = setInterval(() => setN((v) => v + 1), 1000)
    return () => clearInterval(id)
  }, [rec])
  const can = props.np.access === 'cors'
  const elapsed = rec && props.np.recordingStartedAt ? formatElapsed(Date.now() - props.np.recordingStartedAt) : ''
  const title = rec ? 'stop recording' : !props.hasStation ? 'nothing playing' : can ? 'record what you hear' : "this Station's stream does not allow recording"
  return (
    <Btn label={rec ? 'Stop recording' : 'Record'} title={title} hint="R" disabled={!rec && (!props.hasStation || !can)} pressed={rec} onClick={toggleRecording} class="mr-pb--rec">
      {rec ? `● ${elapsed}` : '●'}
    </Btn>
  )
}

function Btn(props: { label: string; title?: string; onClick: () => void; disabled?: boolean; pressed?: boolean; class?: string; hint?: string; children: string }) {
  return (
    <button
      class={`mr-pb${props.pressed ? ' is-on' : ''}${props.class ? ` ${props.class}` : ''}`}
      aria-label={props.label}
      title={props.title ?? props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      tabIndex={-1}
      onMouseDown={noFocus}
      onClick={props.onClick}
      data-key={props.hint}
    >
      {props.children}
    </button>
  )
}

/** Phone and tablet: a swipe up on the player bar opens Now playing (a tap on it does too). */
function swipeUpOpens() {
  if (!touch.peek()) return {}
  let y0: number | null = null
  return {
    onPointerDown: (e: PointerEvent) => void (y0 = e.clientY),
    onPointerUp: (e: PointerEvent) => {
      if (y0 != null && y0 - e.clientY > 40) openNowPlaying()
      y0 = null
    },
  }
}

export function PlayerBar() {
  const np = nowPlaying.value
  const st = np.station
  const phone = mobile.value
  const t = touch.value // phone or tablet: no keyboard wording, the compact live strip, a longer volume meter
  // The phone's Station page is the full player (PhonePlayer in src/station/StationView.tsx): no second, small one under it.
  if (phone && (!st || activeTab.value === 'station')) return null
  const fav = st ? favoriteUuids.value.has(st.uuid) : false
  const liked = nowLiked.value
  const playing = np.state === 'playing' || np.state === 'loading' || np.state === 'reconnecting'
  const sub = barSubtitle(np)
  const flag = flagEmoji(st?.countrycode)
  const reduced = reducedMotion.value
  // iPhone, iPad: plain audio only (src/audio/plain.ts): no EQ, live bars (no audio data to draw), badge, volume, recording or
  // full-screen Visualizer here. On a phone the bar is then one row.
  const plain = plainAudio.value
  return (
    <div class={`mr-pbar${plain ? ' is-plain' : ''}`} role="region" aria-label="Player" {...swipeUpOpens()}>
      <span class="mr-pbar__ctl">
        <Btn label={playing ? 'Pause' : 'Play'} title={playing ? 'pause' : 'play'} hint="Space" disabled={!st} onClick={togglePause} class={`mr-pb--play${np.state === 'loading' ? ' is-busy' : ''}`}>
          {playing ? GLYPH.pause : GLYPH.play}
        </Btn>
        <Btn label="Previous Station" title="previous Station" hint="p" disabled={!st} onClick={prev}>
          {GLYPH.prev}
        </Btn>
        <Btn label="Next Station" title="next Station" hint="n" disabled={!st} onClick={next}>
          {GLYPH.next}
        </Btn>
      </span>
      <button class="mr-pbar__main" tabIndex={-1} onMouseDown={noFocus} aria-label="Open Now playing" title="open Now playing (N)" data-key="N" onClick={openNowPlaying}>
        <Thumb st={st} />
        <span class="mr-pbar__text">
          {st ? (
            <>
              <span class="mr-pbar__name">
                {flag && <span class="c-flag" aria-hidden="true">{flag}</span>}
                {st.name.trim() || '(unnamed)'}
              </span>
              <Marquee
                text={sub.text}
                scroll={!reduced && (np.state === 'playing' || np.state === 'paused')}
                running={np.state === 'playing'}
                class={`mr-pbar__track${sub.muted ? ' tone-muted' : ''}${sub.tone === 'error' ? ' tone-error' : ''}${np.state === 'paused' ? ' is-paused' : ''}`}
                title={np.state === 'error' ? np.error : undefined}
              />
            </>
          ) : (
            <span class="tone-muted mr-pbar__idle">{t ? 'nothing playing' : 'Nothing playing. Enter plays the selected Station.'}</span>
          )}
        </span>
      </button>
      {st && !plain && (np.state === 'playing' || np.state === 'paused' || np.state === 'loading' || np.state === 'reconnecting') &&
        (phone ? (
          // Phone: the small live bars open the EQ (it shapes what they show). No elapsed time here (mobile.css).
          <button class="mr-pbar__eqbtn" aria-label="Equalizer" title="equalizer" onClick={() => (eqSheetOpen.value = true)}>
            <LiveStrip np={np} phone={t} />
          </button>
        ) : (
          // Desktop and tablet: the small bars open Now playing too, like the name next to them.
          <button class="mr-pbar__open" aria-label="Open Now playing" title="open Now playing (N)" tabIndex={-1} onMouseDown={noFocus} onClick={openNowPlaying}>
            <LiveStrip np={np} phone={t} />
          </button>
        ))}
      {!phone && !plain && (
        <span class="mr-pbar__badge">
          <AccessBadge access={np.access} />
        </span>
      )}
      {!plain && (
        <span class="mr-pbar__vol">
          <span data-key="-" aria-hidden="true" />
          {phone ? <VolumeBar /> : <VolumeMeter width={t ? 16 : 10} />}
          <span data-key="+" aria-hidden="true" />
          <VolText />
        </span>
      )}
      {/* The phone has ☆, ♡, share and record on its Station page (the player); full screen is a desktop and tablet thing. */}
      {!phone && <span class="mr-pbar__acts">
        <Btn label={fav ? 'Remove from Favorites' : 'Add to Favorites'} title={fav ? 'remove from Favorites' : 'add to Favorites'} hint="a" disabled={!st} pressed={fav} onClick={() => toggleFavorite(st)} class="mr-pb--fav">
          {favGlyph(fav)}
        </Btn>
        {settings.value.trackLog && (
          <Btn
            label={liked ? 'Unlike this song' : 'Like this song'}
            title={canLike.value ? (liked ? 'unlike this song' : 'like this song: it is marked in Library → Songs') : 'no song title to like'}
            hint="l"
            disabled={!canLike.value}
            pressed={liked}
            onClick={likePlaying}
            class="mr-pb--like"
          >
            {likeGlyph(liked)}
          </Btn>
        )}
        <Btn label="Share this Station" title="share this Station" hint="y" disabled={!st} onClick={() => st && openShare(st)}>
          ⤴
        </Btn>
        {!plain && <RecordBtn np={np} hasStation={!!st} />}
        {/* On Discover f is the filters tab: full screen is F there. */}
        {!plain && (
          <Btn label="Full screen" title="full screen" hint={activeTab.value === 'discover' ? 'F' : 'f'} disabled={!st} onClick={toggleVizFullscreen}>
            ⛶
          </Btn>
        )}
      </span>}
    </div>
  )
}


/** The volume number; a click mutes. */
function VolText() {
  const s = settings.value
  return (
    <button class="mr-pb mr-pb--vol" tabIndex={-1} onMouseDown={noFocus} aria-label={s.muted ? 'Unmute' : 'Mute'} aria-pressed={s.muted} title={s.muted ? 'unmute' : 'mute'} data-key="M" onClick={toggleMute}>
      {s.muted ? 'muted' : `${Math.round(s.volume * 100)}%`}
    </button>
  )
}
