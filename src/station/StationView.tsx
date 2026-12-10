// The Station page: the room for what's playing. Visualizer panel, cover and track, action buttons, EQ drawer and the
// Station Room. Spec §17.
import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { activeTab, eq, favorites, isFavorite, nowPlaying, setStatus } from '../core/store'
import type { KeyInput, Station } from '../core/types'
import { flagEmoji } from '../core/flags'
import { vote } from '../api'
import { EqView, eqLabel, eqOnKey, playStation } from '../audio'
import { CoverArt, CoverView } from '../extras'
import { openShare } from '../share'
import { StationRoomPanel, WhoIsHerePanel, chatPanelsOn, roomOnKey } from '../social'
import { AccessBadge, Badge, Box, WinKey } from '../ui/kit'
import { mobile } from '../ui/mobile'
import { VisualizerPanel, VizControls, cycleViz } from '../viz'
import { eqDrawerOpen, previewSignal, stationFacts, toggleEqDrawer, trackLine } from './state'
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
      return toggleEqDrawer(), true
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
  if (eqDrawerOpen.peek() && eqOnKey(k)) return true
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
          {!props.preview && <AccessBadge access={np.access} />}
          {busy && <span class="tone-warn"> {np.state}…</span>}
          {!props.preview && np.state === 'error' && <span class="tone-error"> {np.error ?? 'stream error'}</span>}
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
        <button class="st-link st-link--title" onClick={toggleEqDrawer} title="collapse the EQ (e or Esc)" aria-expanded={true}>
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
  const pop = [st.votes != null ? `♥ ${num(st.votes)} votes` : '', st.clickcount != null ? `${num(st.clickcount)} plays a day` : '', st.clicktrend ? `trend ${st.clicktrend > 0 ? '+' : ''}${st.clicktrend}` : ''].filter(Boolean).join(' · ')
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
      <p class="tone-muted">Pick a Station on Discover, or play one from your Library.</p>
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

export function StationView() {
  const { station, preview } = shownStation()
  const m = mobile.value
  const eqOpen = eqDrawerOpen.value
  const chat = chatPanelsOn.value
  if (!station) return <EmptyState />
  return (
    <div class="st-page">
      <div class={`st${m ? ' st--m' : ''}${eqOpen ? ' st--eq' : ''}${chat ? '' : ' st--nochat'}`}>
        <div class="st__col st__col--left">
          {eqOpen ? (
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
