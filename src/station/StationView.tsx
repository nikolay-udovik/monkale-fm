// The Station page: the room for what's playing. Visualizer panel, cover and track, action buttons, EQ drawer and the
// Station Room. Spec §17.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { activeTab, eq, favoriteUuids, favorites, isFavorite, nowPlaying, setStatus, settings, socialState } from '../core/store'
import type { KeyInput, Station } from '../core/types'
import { flagEmoji } from '../core/flags'
import { vote } from '../api'
import { EqView, HTTP_ONLY_TEXT, eqLabel, eqOnKey, eqSheetOpen, next, plainAudio, playStation, prev, retryLabel, togglePause, toggleRecording } from '../audio'
import { CoverArt, CoverView } from '../extras'
import { copyStationLink, openShare } from '../share'
import { StationRoomPanel, WhoIsHerePanel, chatPanelsOn, roomOnKey } from '../social'
import { Badge, Box, WinKey } from '../ui/kit'
import { mobile } from '../ui/mobile'
import { toggleFavorite } from '../ui/actions'
import { feelLucky, luckyBusy } from '../discover'
import { LiveStrip } from '../ui/PbarLive'
import { VolumeBar } from '../ui/VolumeControl'
import { GLYPH, favGlyph, likeGlyph } from '../ui/glyphs'
import { canLike, likePlaying, nowLiked } from '../library/songlog'
import { VisualizerPanel, VizControls, cycleViz, setVizDefault } from '../viz'
import { freshStation, requestFresh } from './state'
import { eqDrawerOpen, stationMapOpen, markPhoneVizChosen, phoneVizChosen, stagesFor, type StageView, previewSignal, setStageView, stageView, setEqDrawer, swipeHint, swipeHintDone, toggleEqDrawer, trackLine } from './state'
import { StationFacts, StationInfo, StationTags, homepageOf, radioBrowserPage } from './StationInfo'
import { StationMap } from './StationMap'
import { hasSpot } from '../discover/map/state'
import './station.css'

// ---------- actions (shared by buttons and keys) ----------

/** The Station this page shows: a pending deep-link preview (which waits for ▶), else the playing one. */
export function shownStation(): { station: Station | null; preview: boolean } {
  const np = nowPlaying.value
  const p = previewSignal().value
  if (p && p.uuid !== np.station?.uuid) return { station: p, preview: true }
  if (np.station) return { station: np.station, preview: false }
  return { station: null, preview: false }
}

export function favoriteShown(addOnly = false): boolean {
  const { station } = shownStation()
  if (!station) return false
  if (isFavorite(station.uuid)) {
    if (addOnly) setStatus('Already in Favorites', 'info')
    else {
      favorites.value = favorites.value.filter((f) => f.station.uuid !== station.uuid)
      setStatus(`removed ${station.name} from Favorites`, 'info')
    }
  } else {
    favorites.value = [{ station, addedAt: Date.now() }, ...favorites.value]
    setStatus(`★ ${station.name.trim()} saved to Favorites`, 'ok')
  }
  return true
}

/** `y`: copy the shown Station's link at once and say so in the status line (user, 2026-12-27: no QR sheet for a yank; the
 *  share buttons still open it). */
export function yankShown(): boolean {
  const { station } = shownStation()
  if (!station) return false
  void copyStationLink(station)
  return true
}

export { homepageOf }

export function openHomepageShown(): boolean {
  const { station } = shownStation()
  if (!station) return false
  const url = homepageOf(station)
  if (!url) setStatus(`${station.name} has no homepage`, 'warn')
  else window.open(url, '_blank', 'noopener,noreferrer')
  return true
}

const voted = new Set<string>()

export async function voteShown(): Promise<void> {
  const { station } = shownStation()
  if (!station) return
  if (voted.has(station.uuid)) return setStatus('You already voted for this Station', 'info')
  const ok = await vote(station.uuid)
  if (ok) voted.add(station.uuid)
  setStatus(ok ? `▲ voted for ${station.name}` : 'The vote was not accepted (one vote per Station per 10 minutes)', ok ? 'ok' : 'warn')
}

export function playPreview(): boolean {
  const { station, preview } = shownStation()
  if (!station || !preview) return false
  void playStation(station, { source: 'other', list: [station], index: 0 })
  previewSignal().value = null
  return true
}

/** Key handler for the page. Global keys (`f`, `R`, digits, `:`) are left to the shell. */
export function stationOnKey(k: KeyInput): boolean {
  if (k.ctrl || k.meta || k.alt) return false
  switch (k.key) {
    case 'e':
      // Opens the EQ and gives it the keys; it never closes it (Esc does): a key goes somewhere, it does not flip back.
      // iPad (plain audio only): there is no EQ.
      if (plainAudio.peek()) return false
      return setEqDrawer(true), true
    case 'a':
      return favoriteShown()
    case 'A':
      return favoriteShown(true)
    case 'y':
      return yankShown()
    case 'o':
      return openHomepageShown()
    case 'm': {
      // The Station's map in place of its cover and details, and back. A Station with no place leaves `m` to the shell.
      const { station, preview } = shownStation()
      if (!station || preview || !hasSpot(station)) return false
      stationMapOpen.value = !stationMapOpen.peek()
      return true
    }
    case 'u':
      return void voteShown(), true
    case 'v':
    case 'V':
      return cycleViz(k.key === 'v' ? 1 : -1), true
    case 'Enter':
      return playPreview()
  }
  if (eqDrawerOpen.peek() && !plainAudio.peek() && eqOnKey(k)) return true
  return roomOnKey(k)
}

// ---------- pieces ----------

/** Seeded pixel art only: a link must not make this page request the Station's favicon (a tracker host) before ▶. */
function PreviewCover(props: { station: Station }) {
  return <CoverArt size="lg" station={props.station} />
}

/**
 * The line under the Station's name, one for desktop and phone: the track, or what the player is doing instead (tuning, the
 * retry countdown, the error with its way out, paused). [EQ+VIZ] / [AUDIO ONLY] is in the player bar: not repeated here.
 */
function NowLine(props: { station: Station; preview: boolean }) {
  const np = nowPlaying.value
  if (props.preview) return <div class="st-now tone-muted">Shared with you. Press play to listen.</div>
  if (np.state === 'error')
    return (
      <div class="st-now">
        <span class="tone-error">{np.error ?? 'stream error'}</span>
        <OpenStream station={props.station} />
      </div>
    )
  if (np.state === 'loading' || np.state === 'reconnecting') return <div class="st-now tone-warn">{np.state === 'loading' ? 'tuning…' : retryLabel()}</div>
  const line = trackLine(np)
  return (
    <div class="st-now" title={line || undefined}>
      {line ? <span class="st-track">{line}</span> : <span class="tone-muted">no title</span>}
      {np.state === 'paused' && <span class="tone-muted"> · paused</span>}
    </div>
  )
}

function StationHead(props: { station: Station; preview: boolean }) {
  const st = props.station
  const flag = flagEmoji(st.countrycode)
  if (stationMapOpen.value && !props.preview && hasSpot(st)) return <StationMap station={st} />
  return (
    <>
    <div class="st-head">
      <div class="st-head__cover">{props.preview ? <PreviewCover station={st} /> : <CoverView size="lg" flip />}</div>
      <div class="st-head__info">
        <div class="st-name" title={st.name.trim()}>
          {flag && (
            <span class="st-flag" aria-label={st.country || st.countrycode}>
              {flag}
            </span>
          )}
          {st.name.trim()}
        </div>
        <NowLine station={st} preview={props.preview} />
        {props.preview && (
          <button class="st-bigplay" onClick={playPreview} aria-label={`Play ${st.name.trim()}`}>
            <span aria-hidden="true">▶</span> Play
          </button>
        )}
        <StationTags tags={st.tags} />
      </div>
    </div>
    <StationFacts station={st} preview={props.preview} />
    </>
  )
}

/**
 * A page served over https may not play an http stream: browsers block it, and no page can get round that. Its way out is the
 * browser itself: the stream opens in a new tab (or Safari), where it plays. Shown with that error only.
 */
function OpenStream(props: { station: Station }) {
  const np = nowPlaying.value
  if (np.state !== 'error' || !np.error?.includes(HTTP_ONLY_TEXT) || !/^http:/i.test(props.station.url)) return null
  return (
    <a class="st-openstream" href={props.station.url} target="_blank" rel="noopener noreferrer" title="Play it in a new browser tab: this page cannot">
      open stream ↗
    </a>
  )
}

function ActionBtn(props: { glyph: string; label: string; keyHint?: string; title: string; onClick?: () => void; pressed?: boolean; disabled?: boolean; tone?: string; href?: string }) {
  const body = (
    <>
      <span class="st-act__g" aria-hidden="true">
        {props.glyph}
      </span>
      <span class="st-act__l">{props.label}</span>
    </>
  )
  const cls = `st-act${props.pressed ? ' is-on' : ''}${props.tone ? ` tone-${props.tone}` : ''}`
  if (props.href) {
    return (
      <a class={cls} href={props.href} target="_blank" rel="noopener noreferrer" title={props.title} data-key={props.keyHint}>
        {body}
      </a>
    )
  }
  return (
    <button class={cls} onClick={props.onClick} disabled={props.disabled} aria-pressed={props.pressed} title={props.title} data-key={props.keyHint}>
      {body}
    </button>
  )
}

/**
 * Station page actions: Vote, Homepage, the Station's Radio Browser page and its Map. Favorite, Share and Full screen live once, in the player bar
 * (and by the global keys a, y, f), so they are not repeated here.
 */
function Actions(props: { station: Station; preview: boolean }) {
  const st = props.station
  const home = homepageOf(st)
  const rb = radioBrowserPage(st)
  const [busy, setBusy] = useState(false)
  return (
    <div class="st-actions" role="toolbar" aria-label="Station actions">
      <ActionBtn
        glyph="▲"
        label="Vote"
        keyHint="u"
        title="vote for this Station on radio-browser.info (u)"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void voteShown().finally(() => setBusy(false))
        }}
      />
      {home ? <ActionBtn glyph="⌂" label="Homepage" keyHint="o" title={`open ${home} in a new tab`} href={home} /> : <ActionBtn glyph="⌂" label="Homepage" title="this Station lists no homepage" disabled />}
      {rb && <ActionBtn glyph="↗" label="Radio Browser" title="this Station's page on radio-browser.info" href={rb} />}
      {!props.preview &&
        (hasSpot(st) ? (
          <ActionBtn
            glyph="◎"
            label="Map"
            keyHint="m"
            pressed={stationMapOpen.value}
            title={stationMapOpen.value ? 'back to the cover and details (m)' : st.geo ? 'where it is, on a map (m)' : 'its city or country, on a map (m)'}
            onClick={() => (stationMapOpen.value = !stationMapOpen.peek())}
          />
        ) : (
          <ActionBtn glyph="◎" label="Map" title="Radio Browser has no place for this Station" disabled />
        ))}
    </div>
  )
}

/** The Visualizer: one control line in the title (‹ mode › · ★ · ⟳ auto), nothing under it. `panel` is one of the modes. */
function VizBox() {
  return (
    <Box
      class="st-viz"
      boxKey="v"
      title={
        <>
          <span class="st-viz__word">Visualizer · </span>
          <VizControls class="st-link" />
        </>
      }
    >
      <div class="st-viz__body">
        <VisualizerPanel />
      </div>
    </Box>
  )
}

/** The compact EQ: one line under the Visualizer. Click or `e` expands it over the Visualizer area (spec §30). */
function EqDrawer() {
  return (
    <section class="st-eq">
      <button class="st-eq__head" aria-expanded={false} onClick={toggleEqDrawer}>
        <WinKey k="e" />
        <span aria-hidden="true">▸</span> Equalizer
        <span class="st-eq__sum tone-muted">{eqSummary()}</span>
      </button>
    </section>
  )
}

/** The expanded EQ: fills the Visualizer's place (the Visualizer is hidden). `e` or Esc collapses it. */
function EqBox() {
  const s = eq.value
  return (
    <Box
      class="st-eqbox"
      focused
      title={
        <button class="st-link st-link--title" onClick={toggleEqDrawer} title="collapse the EQ (Esc)" aria-expanded={true}>
          <WinKey k="e" />
          Equalizer
        </button>
      }
      right={
        <span>
          {eqLabel()} {s.enabled ? <Badge tone="accent2">ON</Badge> : <Badge tone="muted">OFF</Badge>}{' '}
          {/* Its own close, next to the title: the box's corner holds Now playing's (user, 2026-12-27: no way out of the EQ). */}
          <button class="st-link st-eqbox__x" onClick={toggleEqDrawer} title="close the EQ (Esc)">
            [ ✕ close EQ ]
          </button>
        </span>
      }
    >
      <EqView />
    </Box>
  )
}

function eqSummary(): string {
  return `${eq.value.enabled ? 'on' : 'off'} · ${eqLabel()}`
}

/** The Station Room: only drawn while Social mode is on (otherwise the right column ends with the buttons; the facts sit under the cover). */
function RoomBox() {
  const { station } = shownStation()
  return (
    <Box class="st-room" boxKey="i" title={`Station Room${station ? ` · ${station.name.trim()}` : ''}`}>
      <WhoIsHerePanel station={station ? { uuid: station.uuid, name: station.name } : undefined} />
      <StationRoomPanel />
    </Box>
  )
}

function EmptyState() {
  return (
    <div class="st-empty">
      <div class="st-empty__glyph" aria-hidden="true">
        ♪
      </div>
      <div class="st-empty__title">Nothing playing</div>
      <p class="tone-muted">Pick a Station on Discover, play one from your Library, or let chance pick one.</p>
      <p>
        <button class="st-bigplay st-lucky" disabled={luckyBusy.value} onClick={() => void feelLucky('', { stay: true })}>
          <span aria-hidden="true">⚄</span> {luckyBusy.value ? 'finding a Station…' : 'feeling lucky'}
        </button>
      </p>
      <p>
        <button class="st-act" data-key="1" onClick={() => (activeTab.value = 'discover')}>
          <span class="st-act__l">Discover</span>
        </button>{' '}
        <button class="st-act" data-key="3" onClick={() => (activeTab.value = 'library')}>
          <span class="st-act__l">Library</span>
        </button>
      </p>
    </div>
  )
}

/**
 * The phone opens the Visualizer page on spectrum (once a session, never saved), unless the Listener saved a default with the
 * player's ☆ default, panel included.
 */
let phoneVizSet = false
function phoneVizDefault(): void {
  if (phoneVizSet) return
  phoneVizSet = true
  const s = settings.peek()
  if (!phoneVizChosen() && s.vizDefault === 'panel' && s.vizMode === 'panel') settings.value = { ...s, vizMode: 'spectrum' }
}

const STAGE_LABEL: Record<StageView, string> = { cover: 'Cover', viz: 'Visualizer', chat: 'Station Room', info: 'Station details' }

/**
 * The phone's Station page is the player, one screen with no page scroll. Pages you swipe with a finger (native scroll
 * snapping): the cover with ☆ ♡ share and record; the Visualizer, edge to edge, a tap switches it; the Station Room's chat over the
 * whole page (only while Social mode shows chat); the Station's details. Under them, on every page: the page dots (with a
 * "swipe" hint until the first swipe), the name and track, ⏮ ▶ ⏭, and the volume across the whole width with the small live
 * bars beside it (a tap opens the EQ). The small player bar is hidden on this tab.
 */
function PhonePlayer(props: { station: Station; preview: boolean }) {
  const st = props.station
  const np = nowPlaying.value
  const pager = useRef<HTMLDivElement>(null)
  const [moving, setMoving] = useState(false)
  const chat = chatPanelsOn.value
  // iPhone: plain audio only (no Visualizer page, EQ, Recording or volume slider; src/audio/plain.ts).
  const plain = plainAudio.value
  // No Visualizer page without audio data: plain audio (iPhone), or an audio-only stream (nothing to draw, nothing made up).
  const noViz = plain || np.access === 'opaque'
  const STAGES = stagesFor(chat, noViz)
  const at = props.preview ? 0 : Math.max(0, STAGES.indexOf(stageView.value))
  useEffect(phoneVizDefault, [])
  const flag = flagEmoji(st.countrycode)
  const fav = favoriteUuids.value.has(st.uuid)
  // ♡ only while there is a song to like: the Song log is on and the Station sent a title.
  const likes = canLike.value
  const liked = nowLiked.value
  const playing = np.state === 'playing' || np.state === 'loading' || np.state === 'reconnecting'
  const rec = !!np.recording
  const canRec = np.access === 'cors'
  const live = !props.preview && (np.state === 'playing' || np.state === 'paused' || np.state === 'loading' || np.state === 'reconnecting')

  // The pages go round: a stand-in of the last page sits before the first and one of the first after the last. A swipe that
  // settles on a stand-in jumps, without a visible scroll, to the page it stands for. Real page i sits at slot i + 1.
  const n = STAGES.length
  // Open on the remembered page, without a visible scroll.
  useLayoutEffect(() => {
    const el = pager.current
    if (el && el.clientWidth) el.scrollLeft = (at + 1) * el.clientWidth
  }, [])
  const go = (i: number) => {
    const el = pager.current
    if (el) el.scrollTo({ left: (i + 1) * el.clientWidth })
  }
  const onScroll = () => {
    const el = pager.current
    if (!el || !el.clientWidth) return
    const w = el.clientWidth
    const slot = Math.round(el.scrollLeft / w)
    const settled = Math.abs(el.scrollLeft - slot * w) < 2
    setMoving(!settled)
    if (!settled) return
    if (slot === 0 || slot === n + 1) {
      el.scrollTo({ left: (slot === 0 ? n : 1) * w, behavior: 'instant' })
      return
    }
    const s = STAGES[slot - 1]
    if (s && s !== stageView.peek()) {
      setStageView(s)
      swipeHintDone()
    }
  }
  const play = props.preview ? playPreview : togglePause

  return (
    <div class="st-page">
      <div class={`pp${STAGES[at] === 'chat' ? ' pp--chat' : ''}`}>
        <div class="pp-pager" ref={pager} onScroll={onScroll} aria-label="Player pages">
          {/* Stand-in for the last page (Station), seen only while a swipe goes round from the first. */}
          <div class="pp-ghost" aria-hidden="true" inert>
            <div class="pp-info">
              <StationInfo station={st} preview={props.preview} />
            </div>
          </div>
          <section class="pp-page pp-page--cover" aria-label="Cover">
            <div class="pp-art">{props.preview ? <PreviewCover station={st} /> : <CoverView size="lg" flip />}</div>
            {!props.preview && (
              <div class="pp-acts">
                {/* Each says what it keeps (user, 2026-12-19: "save" and "like" read as the same thing): ★ the Station, ♥ the song. */}
                <button
                  class={`pp-act${fav ? ' is-on' : ''}`}
                  aria-pressed={fav}
                  aria-label={fav ? 'Remove the Station from Favorites' : 'Add the Station to Favorites'}
                  onClick={() => toggleFavorite(st)}
                >
                  <span aria-hidden="true">{favGlyph(fav)}</span> {fav ? 'station saved' : 'save station'}
                </button>
                {likes && (
                  <button
                    class={`pp-act${liked ? ' is-on' : ''}`}
                    aria-pressed={liked}
                    aria-label={liked ? 'Remove this song from your songs' : 'Save this song to your songs (Library → Songs)'}
                    onClick={likePlaying}
                  >
                    <span aria-hidden="true">{likeGlyph(liked)}</span> {liked ? 'song saved' : 'save song'}
                  </button>
                )}
                <button class="pp-act" onClick={() => openShare(st)}>
                  <span aria-hidden="true">⤴</span> share
                </button>
                {!plain && (
                  <button class={`pp-act${rec ? ' is-rec' : ''}`} aria-pressed={rec} disabled={!rec && !canRec} title={canRec ? 'record what you hear' : "this Station's stream does not allow recording"} onClick={toggleRecording}>
                    <span aria-hidden="true">●</span> {rec ? 'stop' : 'rec'}
                  </button>
                )}
              </div>
            )}
          </section>
          {!noViz && (
          <section class="pp-page pp-page--viz" aria-label="Visualizer">
            {/* A console box with a small title, the picture on the page's own background; a tap inside shows the next one.
                Drawn only while it is the page in view, or while a swipe passes over it. */}
            <Box
              class="pp-vizbox"
              title={
                <>
                  <span class="pp-vizbox__word">Visualizer · </span>
                  {settings.value.vizMode}
                </>
              }
              right={
                props.preview ? undefined : settings.value.vizMode === settings.value.vizDefault ? (
                  <span class="tone-muted">★ default</span>
                ) : (
                  <button
                    class="pp-star"
                    aria-label={`Make ${settings.value.vizMode} the default Visualizer`}
                    onClick={() => {
                      setVizDefault()
                      markPhoneVizChosen()
                    }}
                  >
                    ☆ default
                  </button>
                )
              }
            >
              <button class="pp-viz" aria-label={`Visualizer: ${settings.value.vizMode}. Tap for the next one`} onClick={() => cycleViz(1)}>
                {!props.preview && (STAGES[at] === 'viz' || moving) ? <VisualizerPanel /> : null}
              </button>
            </Box>
          </section>
          )}
          {chat && (
            <section class="pp-page pp-page--chat" aria-label="Station Room">
              {/* The Room as the page: who is here in one row, the messages filling the box, the input across the width. */}
              <Box
                class="pp-chat"
                title="Chat"
                right={<span class={socialState.value.conn === 'online' ? 'tone-accent2' : socialState.value.conn === 'error' ? 'tone-error' : 'tone-warn'}>● {socialState.value.conn}</span>}
              >
                <WhoIsHerePanel station={{ uuid: st.uuid, name: st.name }} />
                <StationRoomPanel />
              </Box>
            </section>
          )}
          <section class="pp-page pp-page--info" aria-label="Station">
            <div class="pp-info">
              {stationMapOpen.value && !props.preview && hasSpot(st) ? <StationMap station={st} /> : <StationInfo station={st} preview={props.preview} />}
              <Actions station={st} preview={props.preview} />
            </div>
          </section>
          {/* Stand-in for the first page (Cover), seen only while a swipe goes round from the last. */}
          <div class="pp-ghost pp-ghost--cover" aria-hidden="true" inert>
            <div class="pp-art">{props.preview ? <PreviewCover station={st} /> : <CoverView size="lg" />}</div>
            {!props.preview && (
              // The same row as the Cover page's, so the cover keeps its size as the swipe lands.
              <div class="pp-acts">
                <span class="pp-act">{favGlyph(fav)} {fav ? 'station saved' : 'save station'}</span>
                {likes && <span class="pp-act">{likeGlyph(liked)} {liked ? 'song saved' : 'save song'}</span>}
                <span class="pp-act">⤴ share</span>
                {!plain && <span class="pp-act">● {rec ? 'stop' : 'rec'}</span>}
              </div>
            )}
          </div>
        </div>
        {!props.preview && (
          <div class="pp-dots">
            {STAGES.map((s, i) => (
              <button key={s} class={i === at ? 'is-on' : ''} aria-label={STAGE_LABEL[s]} aria-current={i === at} onClick={() => go(i)}>
                {i === at ? '●' : '○'}
              </button>
            ))}
            {swipeHint.value && <span class="pp-hint tone-muted">‹ swipe ›</span>}
          </div>
        )}
        <div class="pp-title">
          <div class="st-name" title={st.name.trim()}>
            {flag && <span class="st-flag">{flag}</span>}
            {st.name.trim()}
          </div>
          <NowLine station={st} preview={props.preview} />
        </div>
        <div class="pp-ctl">
          <button class="pp-btn" aria-label="Previous Station" disabled={props.preview} onClick={prev}>
            {GLYPH.prev}
          </button>
          <button class="pp-btn pp-btn--play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => void play()}>
            {playing ? GLYPH.pause : GLYPH.play}
          </button>
          <button class="pp-btn" aria-label="Next Station" disabled={props.preview} onClick={next}>
            {GLYPH.next}
          </button>
        </div>
        {/* iPhone: no live bars (no audio data) and no volume (the phone's buttons): no row at all. */}
        {!plain && <div class="pp-vol">
          {live && !plain && (
            <button class="mr-pbar__eqbtn" aria-label="Equalizer" title="equalizer" onClick={() => (eqSheetOpen.value = true)}>
              <LiveStrip np={np} phone />
            </button>
          )}
          {!plain && <VolumeBar />}
        </div>}
      </div>
    </div>
  )
}

export function StationView() {
  const shown = shownStation()
  const preview = shown.preview
  // The Station as Radio Browser has it now: a Favorite keeps the copy from the day it was saved.
  useEffect(() => {
    if (shown.station) requestFresh(shown.station)
  }, [shown.station?.uuid])
  const station = shown.station && freshStation(shown.station)
  const m = mobile.value
  if (station && m) return <PhonePlayer station={station} preview={preview} />
  const eqOpen = eqDrawerOpen.value
  const chat = chatPanelsOn.value
  if (!station) return <EmptyState />
  return (
    <div class="st-page">
      <div class={`st${eqOpen ? ' st--eq' : ''}${chat ? '' : ' st--nochat'}`}>
        <div class="st__col st__col--left">
          {plainAudio.value ? (
            // iPad: plain audio only (no Visualizer or EQ): the cover takes their place.
            <div class="st__viz st__cover">
              <CoverView size="lg" />
            </div>
          ) : eqOpen ? (
            <div class="st__viz is-eq">
              <EqBox />
            </div>
          ) : (
            <>
              <div class="st__viz">
                <VizBox />
              </div>
              <div class="st__eq">
                <EqDrawer />
              </div>
            </>
          )}
        </div>
        <div class="st__col st__col--right">
          <div class="st__head">
            <StationHead station={station} preview={preview} />
          </div>
          <div class="st__act">
            <Actions station={station} preview={preview} />
          </div>
          {chat && (
            <div class="st__room">
              <RoomBox />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
