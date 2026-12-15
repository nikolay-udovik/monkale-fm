// The Station page: the room for what's playing. Visualizer panel, cover and track, action buttons, EQ drawer and the
// Station Room. Spec §17.
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { activeTab, eq, favoriteUuids, favorites, isFavorite, nowPlaying, setStatus, settings, socialState } from '../core/store'
import type { KeyInput, Station } from '../core/types'
import { flagEmoji } from '../core/flags'
import { vote } from '../api'
import { EqView, HTTP_ONLY_TEXT, eqLabel, eqOnKey, eqSheetOpen, next, plainAudio, playStation, prev, retryLabel, togglePause, toggleRecording } from '../audio'
import { CoverArt, CoverView } from '../extras'
import { openShare } from '../share'
import { StationRoomPanel, WhoIsHerePanel, chatPanelsOn, roomOnKey } from '../social'
import { Badge, Box, WinKey } from '../ui/kit'
import { mobile } from '../ui/mobile'
import { toggleFavorite } from '../ui/actions'
import { feelLucky, luckyBusy } from '../discover'
import { LiveStrip } from '../ui/PbarLive'
import { VolumeBar } from '../ui/VolumeControl'
import { GLYPH } from '../ui/glyphs'
import { VisualizerPanel, VizControls, cycleViz, setVizDefault } from '../viz'
import { eqDrawerOpen, markPhoneVizChosen, phoneVizChosen, stagesFor, type StageView, previewSignal, setStageView, stageView, stationFacts, setEqDrawer, swipeHint, swipeHintDone, toggleEqDrawer, trackLine } from './state'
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
    setStatus(`★ added ${station.name}`, 'ok')
  }
  return true
}

export function shareShown(): boolean {
  const { station } = shownStation()
  if (!station) return false
  openShare(station)
  return true
}

export function homepageOf(st: Station): string | null {
  const url = st.homepage?.trim()
  return url && /^https?:\/\//i.test(url) ? url : null
}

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
      return shareShown()
    case 'o':
      return openHomepageShown()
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

function StationHead(props: { station: Station; preview: boolean }) {
  const st = props.station
  const np = nowPlaying.value
  const line = props.preview ? '' : trackLine(np)
  const facts = stationFacts(st)
  const flag = flagEmoji(st.countrycode)
  const busy = !props.preview && (np.state === 'loading' || np.state === 'reconnecting')
  return (
    <div class="st-head">
      <div class="st-head__cover">{props.preview ? <PreviewCover station={st} /> : <CoverView size="lg" />}</div>
      <div class="st-head__info">
        <div class="st-name" title={st.name.trim()}>
          {flag && (
            <span class="st-flag" aria-label={st.country || st.countrycode}>
              {flag}
            </span>
          )}
          {st.name.trim()}
        </div>
        {props.preview ? (
          <div class="tone-muted">Shared with you. Press play to listen.</div>
        ) : line ? (
          <div class="st-track" title={line}>
            {line}
          </div>
        ) : (
          <div class="tone-muted">no title</div>
        )}
        {facts.length > 0 && <div class="st-facts">{facts.join(' · ')}</div>}
        {st.tags.length > 0 && (
          <div class="st-tags">
            {st.tags.slice(0, 8).map((t) => (
              <span key={t} class="st-tag">
                {t}
              </span>
            ))}
          </div>
        )}
        <div class="st-state">
          {/* [EQ+VIZ] / [AUDIO ONLY] is in the player bar right under this page: not repeated here. */}
          {busy && <span class="tone-warn"> {np.state === 'reconnecting' ? retryLabel() : 'tuning…'}</span>}
          {!props.preview && np.state === 'error' && <span class="tone-error"> {np.error ?? 'stream error'}</span>}
          {!props.preview && <OpenStream station={st} />}
          {!props.preview && np.state === 'paused' && <span class="tone-muted"> paused</span>}
        </div>
        {props.preview && (
          <button class="st-bigplay" onClick={playPreview} aria-label={`Play ${st.name.trim()}`}>
            <span aria-hidden="true">▶</span> Play
          </button>
        )}
      </div>
    </div>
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
 * Station page actions: Vote, Record and Homepage only. Favorite, Share and Full screen live once, in the player bar
 * (and by the global keys a, y, f), so they are not repeated here.
 */
function Actions(props: { station: Station; preview: boolean }) {
  const st = props.station
  const home = homepageOf(st)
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
          Visualizer · <VizControls class="st-link" />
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
          {eqLabel()} {s.enabled ? <Badge tone="accent2">ON</Badge> : <Badge tone="muted">OFF</Badge>}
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

/** One fact line of the details box: a muted label column and the value. */
function Fact(props: { k: string; children: ComponentChildren }) {
  return (
    <div class="st-detail">
      <span class="st-detail__k tone-muted">{props.k}</span>
      <span class="st-detail__v">{props.children}</span>
    </div>
  )
}

const num = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

/**
 * Chat panels hidden (Social mode off): the Room's place in the right column shows what Radio
 * Browser knows about the Station, so the page keeps its two-column layout (user, 2026-12-10).
 */
function DetailsBox(props: { station: Station }) {
  const st = props.station
  const where = [st.state, st.country].filter((x) => x && x.trim()).join(', ')
  const home = homepageOf(st)
  const audio = [st.codec, st.bitrate ? `${st.bitrate} kbps` : '', st.hls ? 'HLS' : '', st.https ? 'https' : 'http'].filter(Boolean).join(' · ')
  const pop = [st.votes != null ? `▲ ${num(st.votes)} votes` : '', st.clickcount != null ? `${num(st.clickcount)} plays a day` : '', st.clicktrend ? `trend ${st.clicktrend > 0 ? '+' : ''}${st.clicktrend}` : ''].filter(Boolean).join(' · ')
  const rb = st.uuid && !st.uuid.startsWith('url:') ? `https://www.radio-browser.info/history/${encodeURIComponent(st.uuid)}` : null
  return (
    <Box class="st-details" title="Station">
      <div class="st-details__body">
        {where && (
          <Fact k="where">
            {st.countrycode ? `${flagEmoji(st.countrycode)} ` : ''}
            {where}
            {!st.geo && <span class="tone-muted"> · no map position</span>}
          </Fact>
        )}
        {st.language && <Fact k="language">{st.language}</Fact>}
        {audio && <Fact k="stream">{audio}</Fact>}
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
        {rb && (
          <Fact k="directory">
            <a href={rb} target="_blank" rel="noopener noreferrer">
              Radio Browser page
            </a>
          </Fact>
        )}
      </div>
    </Box>
  )
}

/** The Station Room: only drawn while Social mode is on (the Station details box takes its place otherwise). */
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
 * snapping): the cover with ♡ share and record; the Visualizer, edge to edge, a tap switches it; the Station Room's chat over the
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
  const STAGES = stagesFor(chat, plain)
  const at = props.preview ? 0 : Math.max(0, STAGES.indexOf(stageView.value))
  useEffect(phoneVizDefault, [])
  const line = props.preview ? '' : trackLine(np)
  const flag = flagEmoji(st.countrycode)
  const fav = favoriteUuids.value.has(st.uuid)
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
              <DetailsBox station={st} />
            </div>
          </div>
          <section class="pp-page pp-page--cover" aria-label="Cover">
            <div class="pp-art">{props.preview ? <PreviewCover station={st} /> : <CoverView size="lg" />}</div>
            {!props.preview && (
              <div class={`pp-acts${plain ? ' pp-acts--two' : ''}`}>
                <button class={`pp-act${fav ? ' is-on' : ''}`} aria-pressed={fav} onClick={() => toggleFavorite(st)}>
                  <span aria-hidden="true">{fav ? '♥' : '♡'}</span> {fav ? 'saved' : 'save'}
                </button>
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
          {!plain && (
          <section class="pp-page pp-page--viz" aria-label="Visualizer">
            {/* A console box with a small title, the picture on the page's own background; a tap inside shows the next one.
                Drawn only while it is the page in view, or while a swipe passes over it. */}
            <Box
              class="pp-vizbox"
              title={`Visualizer · ${settings.value.vizMode}`}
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
              <DetailsBox station={st} />
              <Actions station={st} preview={props.preview} />
            </div>
          </section>
          {/* Stand-in for the first page (Cover), seen only while a swipe goes round from the last. */}
          <div class="pp-ghost pp-ghost--cover" aria-hidden="true" inert>
            <div class="pp-art">{props.preview ? <PreviewCover station={st} /> : <CoverView size="lg" />}</div>
            {!props.preview && (
              // The same row as the Cover page's, so the cover keeps its size as the swipe lands.
              <div class={`pp-acts${plain ? ' pp-acts--two' : ''}`}>
                <span class="pp-act">{fav ? '♥ saved' : '♡ save'}</span>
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
          {props.preview ? (
            <div class="tone-muted">Shared with you. Press play to listen.</div>
          ) : np.state === 'error' ? (
            <>
              <div class="tone-error">{np.error ?? 'stream error'}</div>
              <OpenStream station={st} />
            </>
          ) : np.state === 'loading' || np.state === 'reconnecting' ? (
            <div class="tone-warn">{np.state === 'loading' ? 'tuning…' : retryLabel()}</div>
          ) : (
            <div class={line ? 'st-track' : 'tone-muted'} title={line}>
              {line || 'no title'}
            </div>
          )}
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
        <div class="pp-vol">
          {live && !plain && (
            <button class="mr-pbar__eqbtn" aria-label="Equalizer" title="equalizer" onClick={() => (eqSheetOpen.value = true)}>
              <LiveStrip np={np} phone />
            </button>
          )}
          {/* iPhone: the bars only show it plays (no EQ to open), and the phone's own buttons set the volume. */}
          {live && plain && <LiveStrip np={np} phone />}
          {!plain && <VolumeBar />}
        </div>
      </div>
    </div>
  )
}

export function StationView() {
  const { station, preview } = shownStation()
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
          <div class="st__room">{chat ? <RoomBox /> : <DetailsBox station={station} />}</div>
        </div>
      </div>
    </div>
  )
}
