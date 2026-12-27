// The shared Station list for Discover and the Library. One line per Station, virtualised; the selected row expands in place.
import type { ComponentChildren } from 'preact'
import type { PlayState, Station, TabId } from '../core/types'
import { favoriteUuids, getCursor, nowPlaying, setCursor, settings } from '../core/store'
import { HTTP_ONLY_TEXT, failureFor, failureTitle, playFailures, playStation, togglePause } from '../audio'
import { flagEmoji } from '../core/flags'
import { openShare } from '../share'
import { Empty } from './kit'
import { VirtualList } from './VirtualList'
import { clampIndex } from './virtual'
import { compact, kbps } from './format'
import { homepageUrl, openHomepageOf, queueSourceFor, toggleFavorite } from './actions'
import { touch as touchUi } from './mobile'
import { viewRows } from './state'
import { GLYPH, favGlyph } from './glyphs'

/** The marker in the play column. Only the Station that is actually being played gets one; selection is drawn separately. */
export const PLAY_MARK: Record<PlayState, string> = { idle: '', loading: '…', playing: '▶', paused: '❚', reconnecting: '↻', error: '✖' }

/** ⚠ only for a Station that failed to play here in the last 24 h. Playing it again clears it on success. */
function FailMark(props: { st: Station; touch?: boolean }) {
  const f = failureFor(props.st.uuid, playFailures.value)
  if (!f) return props.touch ? null : <span class="c-warn" />
  return (
    <span class="c-warn" title={failureTitle(f)}>
      {props.touch ? '⚠ ' : '⚠'}
    </span>
  )
}

/** The Station name with its country flag before it. `k` is the key that acts on the row (Enter on the selected one). */
function NameCell(props: { st: Station; k?: string }) {
  const flag = flagEmoji(props.st.countrycode)
  return (
    <span class="c-namecell" data-key={props.k}>
      {flag && <span class="c-flag" aria-hidden="true">{flag}</span>}
      <span class="c-name">{props.st.name.trim() || '(unnamed)'}</span>
    </span>
  )
}

function Row(props: { st: Station; sel: boolean; playing: boolean; state: PlayState; fav: boolean; extra?: string }) {
  const { st } = props
  return (
    <div class={`mr-row${props.sel ? ' is-sel' : ''}${props.playing ? ` is-playing is-${props.state}` : ''}`}>
      <span class="c-fav">{props.fav ? favGlyph(true) : ''}</span>
      <span class="c-play" title={props.playing ? props.state : undefined}>{props.playing ? PLAY_MARK[props.state] : ''}</span>
      <NameCell st={st} k={props.sel ? 'Enter' : undefined} />
      <span class="c-cc">{st.countrycode ?? ''}</span>
      <span class="c-br">{kbps(st.bitrate)}</span>
      <span class="c-codec">{st.codec ? st.codec.toUpperCase() : ''}</span>
      <span class="c-votes" title={st.votes ? `${st.votes} votes` : undefined}>{st.votes ? `▲${compact(st.votes)}` : ''}</span>
      <span class="c-tags">{st.tags.slice(0, 4).map((t) => `[${t}]`).join(' ')}</span>
      <FailMark st={st} />
      {props.extra != null && <span class="c-extra">{props.extra}</span>}
    </div>
  )
}

/** Row height on touch: two lines, tall enough for a finger. */
export const TOUCH_ROW_H = 54

/** Phone row: ▶ button, name over a meta line, ☆ toggle. The row itself selects; a second tap plays. */
function TouchRow(props: {
  st: Station
  sel: boolean
  playing: boolean
  fav: boolean
  extra?: string
  onPlay: () => void
  onFav: () => void
}) {
  const { st } = props
  const np = nowPlaying.value
  const live = props.playing && (np.state === 'playing' || np.state === 'loading' || np.state === 'reconnecting')
  const meta = [st.countrycode, kbps(st.bitrate), st.codec?.toUpperCase(), st.tags.slice(0, 2).join(' · ') || null, props.extra]
    .filter(Boolean)
    .join(' · ')
  return (
    <div class={`mr-row mr-row--touch${props.sel ? ' is-sel' : ''}${props.playing ? ' is-playing' : ''}`} style={{ height: `${TOUCH_ROW_H}px` }}>
      <button
        class="mr-row__play"
        aria-label={live ? `Pause ${st.name}` : `Play ${st.name}`}
        onClick={(e) => {
          e.stopPropagation()
          props.onPlay()
        }}
      >
        {live ? GLYPH.pause : GLYPH.play}
      </button>
      <span class="mr-row__text">
        <NameCell st={st} />
        <span class="mr-row__meta">
          <FailMark st={st} touch />
          {meta || 'no stream info'}
        </span>
      </span>
      <button
        class={`mr-row__fav${props.fav ? ' is-on' : ''}`}
        aria-label={props.fav ? `Remove ${st.name} from Favorites` : `Add ${st.name} to Favorites`}
        aria-pressed={props.fav}
        onClick={(e) => {
          e.stopPropagation()
          props.onFav()
        }}
      >
        {favGlyph(props.fav)}
      </button>
    </div>
  )
}

/** Height of the expanded details under the selected row: facts line and button line. */
export const DETAIL_H = 40
export const TOUCH_DETAIL_H = 88

/** The selected row is the expanded one: the cursor clamped into the list, or -1 for an empty list. */
export function expandedIndex(cursor: number, count: number): number {
  return count > 0 ? clampIndex(cursor, count) : -1
}

export interface Fact {
  key: 'country' | 'language' | 'quality' | 'votes'
  text: string
}

/**
 * What the expanded row says about a Station: place, language, bitrate and codec, votes. Tags are shown apart.
 * No flag (the row above already has it) and votes as ▲, so nothing here reads like a second Station row or a second Favorite.
 */
export function stationFacts(st: Station): Fact[] {
  const out: Fact[] = []
  const place = [st.state, st.country || st.countrycode].filter(Boolean).join(', ')
  if (place) out.push({ key: 'country', text: place })
  if (st.language) out.push({ key: 'language', text: st.language })
  const q = [kbps(st.bitrate), st.codec?.toUpperCase()].filter(Boolean).join(' ')
  out.push({ key: 'quality', text: q || 'no stream info' })
  if (st.votes) out.push({ key: 'votes', text: `▲ ${compact(st.votes)} ${st.votes === 1 ? 'vote' : 'votes'}` })
  return out
}

/** Keep a button from taking DOM focus, so the keyboard stays with the page (Enter plays, j/k move). */
const noFocus = (e: MouseEvent) => e.preventDefault()

/** The inline details of the selected Station: facts, tags, and every action as a visible button. */
export function StationDetail(props: { st: Station; fav: boolean; live: boolean; onPlay: () => void; onMap?: (st: Station) => void }) {
  const { st } = props
  const hp = homepageUrl(st)
  const httpOnly = /^http:/i.test(st.url) && !!failureFor(st.uuid, playFailures.value)?.reason.includes(HTTP_ONLY_TEXT)
  const stop = (f: () => void) => (e: MouseEvent) => {
    e.stopPropagation()
    f()
  }
  return (
    <div class="mr-row__detail" role="group" aria-label={`${st.name.trim()} details`}>
      <div class="mr-detail__facts">
        <span class="mr-detail__tree" aria-hidden="true">
          └
        </span>
        {stationFacts(st).map((f) => (
          <span key={f.key} class={`mr-fact mr-fact--${f.key}`}>
            {f.text}
          </span>
        ))}
        {st.tags.length > 0 && <span class="mr-fact mr-fact--tags">{st.tags.slice(0, 8).map((t) => `[${t}]`).join(' ')}</span>}
      </div>
      <div class="mr-detail__acts">
        {httpOnly ? (
          // It failed here because it only offers http (blocked on this https page): a browser tab can play it.
          <a class="mr-act is-primary" href={st.url} target="_blank" rel="noopener noreferrer" title="Play it in a new browser tab: this page cannot (http only)" onClick={(e) => e.stopPropagation()}>
            ↗ open stream
          </a>
        ) : (
          <button class="mr-act is-primary" tabIndex={-1} onMouseDown={noFocus} onClick={stop(props.onPlay)} title="play">
            {props.live ? '❚❚ pause' : '▶ play'}
          </button>
        )}
        <button
          class={`mr-act mr-act--icon${props.fav ? ' is-on' : ''}`}
          tabIndex={-1}
          onMouseDown={noFocus}
          aria-pressed={props.fav}
          aria-label={props.fav ? 'Remove from Favorites' : 'Add to Favorites'}
          data-key="a"
          title={props.fav ? 'remove from Favorites' : 'add to Favorites'}
          onClick={stop(() => toggleFavorite(st))}
        >
          {favGlyph(props.fav)}
        </button>
        <button class="mr-act mr-act--icon" tabIndex={-1} onMouseDown={noFocus} data-key="y" title="share this Station" aria-label="Share" onClick={stop(() => openShare(st))}>
          ⤴<span class="mr-act__l"> share</span>
        </button>
        <button
          class="mr-act mr-act--icon"
          tabIndex={-1}
          onMouseDown={noFocus}
          aria-label="Homepage"
          disabled={!hp}
          data-key={hp ? 'o' : undefined}
          title={hp ? 'open the Station homepage' : 'no homepage listed'}
          onClick={stop(() => openHomepageOf(st))}
        >
          ⌂<span class="mr-act__l"> homepage</span>
        </button>
        {props.onMap && st.geo && (
          <button class="mr-act mr-act--icon" tabIndex={-1} onMouseDown={noFocus} aria-label="Show on the map" title="show on the map" onClick={stop(() => props.onMap!(st))}>
            ◎<span class="mr-act__l"> map</span>
          </button>
        )}
      </div>
    </div>
  )
}

/** Select the row and play it; the playing Station's button pauses and resumes. */
function playOrToggle(tab: TabId, list: Station[], i: number): void {
  const st = list[i]
  if (!st) return
  setCursor(tab, i)
  const np = nowPlaying.peek()
  if (np.station?.uuid === st.uuid && np.state !== 'idle' && np.state !== 'error') togglePause()
  else void playStation(st, { source: queueSourceFor(tab), list, index: i })
}

/**
 * A click or tap that plays at once: the setting is on (Settings: "Click plays a Station", on by default). A tap on a phone
 * plays too (user, 2026-12-27: "one tap play on phone does not work"); it used to select only, a second tap played. Pure but
 * for the signals.
 */
export function clickPlays(e: MouseEvent): boolean {
  if (!settings.value.clickPlays) return false
  // A mouse, a finger or a pen; not a keyboard's click on a focused row (Enter plays through the keymap already).
  const kind = (e as PointerEvent).pointerType
  return kind === 'mouse' || kind === 'touch' || kind === 'pen' || kind === undefined
}

export function StationList(props: {
  tab: TabId
  stations: Station[]
  empty?: ComponentChildren
  /** Trailing column, e.g. relative time in Recent. */
  extra?: (i: number) => string
  /** The list nears its end: Discover fetches the next page of the search. */
  onNearEnd?: () => void
  /** A "map" button in the selected Station's drawer (the phone's Discover: the map is not on screen beside the list). */
  onMap?: (st: Station) => void
}) {
  const { tab, stations } = props
  const n = stations.length
  const cur = clampIndex(getCursor(tab), n)
  const exp = expandedIndex(cur, n)
  const playingId = nowPlaying.value.station?.uuid
  const npState = nowPlaying.value.state
  const favs = favoriteUuids.value
  const touch = touchUi.value
  const gap = exp >= 0 ? { index: exp, extra: touch ? TOUCH_DETAIL_H : DETAIL_H } : undefined

  if (n === 0) return <Empty>{props.empty ?? 'No Stations.'}</Empty>
  const play = (i: number) => void playStation(stations[i]!, { source: queueSourceFor(tab), list: stations, index: i })

  return (
    <div class={`mr-list${props.extra ? ' has-extra' : ''}`}>
      <VirtualList
        count={n}
        rowH={touch ? TOUCH_ROW_H : undefined}
        reveal={cur}
        gap={gap}
        onRows={(r) => (viewRows.value = r)}
        onNearEnd={props.onNearEnd}
        onRowClick={(i, e) => {
          // Selecting a row expands it, with a play button. On touch (with one-tap play off) a second tap on the selected row
          // plays it too.
          if (touch && i === cur && stations[i]?.uuid !== playingId) return playOrToggle(tab, stations, i)
          setCursor(tab, i)
          // Discover and the Library's Favorites and Recent (Settings → Appearance → Click plays a Station, on by default): one
          // click or tap plays it too (user, 2026-12-27: "one tap works only in Discover"). The Station already playing is left
          // playing.
          if ((tab === 'discover' || tab === 'library') && clickPlays(e) && stations[i]?.uuid !== playingId) play(i)
        }}
        onRowDblClick={
          touch
            ? undefined
            : (i) => {
                setCursor(tab, i)
                if (stations[i]?.uuid !== nowPlaying.peek().station?.uuid) play(i)
              }
        }
        renderRow={(i) => {
          const st = stations[i]!
          const playing = st.uuid === playingId
          const live = playing && (npState === 'playing' || npState === 'loading' || npState === 'reconnecting')
          const detail =
            i === exp ? <StationDetail st={st} fav={favs.has(st.uuid)} live={live} onPlay={() => playOrToggle(tab, stations, i)} onMap={props.onMap} /> : null
          if (touch) {
            return (
              <>
                <TouchRow
                  st={st}
                  sel={i === cur}
                  playing={playing}
                  fav={favs.has(st.uuid)}
                  extra={props.extra?.(i)}
                  onPlay={() => playOrToggle(tab, stations, i)}
                  onFav={() => toggleFavorite(st)}
                />
                {detail}
              </>
            )
          }
          return (
            <>
              <Row st={st} sel={i === cur} playing={playing} state={npState} fav={favs.has(st.uuid)} extra={props.extra?.(i)} />
              {detail}
            </>
          )
        }}
      />
    </div>
  )
}
