// Full-screen Visualizer (key `f`, or the player-bar button): the big Visualizer and, beside it, a side column with the
// now-playing card (cover, Station, track, actions), the waveform and Level meter, and with Social mode on a wide Station
// Room below them, over the whole app. The mode is picked in the title (‹ › v/V). `h` hides the column to leave the
// Visualizer alone. The active wallpaper shows behind it (spec §22). Uses the browser Fullscreen API when allowed.
import { useEffect, useRef, useState } from 'preact/hooks'
import { AccessBadge, Box, WinKey } from '../ui/kit'
import { CoverView } from '../extras'
import { VizCanvas, VuCanvas } from './VizCanvas'
import { VisualizerPanel } from './Panel'
import { fsSide, setFsSide, toggleFsSide } from './layout'
import { WallpaperLayer } from '../ui/wallpaper'
import { StationRoomPanel, WhoIsHerePanel, chatPanelsOn, chatPanelsShown, roomOnKey } from '../social'
import { flagEmoji } from '../core/flags'
import { cycleViz, toggleAutoCycle } from './controls'
import { VizControls } from './VizControls'
import { mobile, touch } from '../ui/mobile'
import { VizDefaultChip } from '../ui/VizDefaultChip'
import { isTap, swipeDir } from '../ui/gestures'
import { Icon } from '../ui/Icon'
import { isRecording, next, plainAudio, prev, togglePause, toggleRecording } from '../audio'
import { favorites, isFavorite, nowPlaying, setStatus, settings, vizFullscreen } from '../core/store'
import type { KeyInput, Station } from '../core/types'
import { PANEL_ID, VIZ } from './modes'
import { formatElapsed } from '../core/util'
import { favGlyph, likeGlyph } from '../ui/glyphs'
import { canLike, likePlaying, nowLiked } from '../library/songlog'
import './viz.css'

/** Open or close the full-screen Visualizer; keeps the browser Fullscreen API in step when it is available. */
export function setVizFullscreen(on: boolean): void {
  if (on && plainAudio.peek()) return // iPhone, iPad: plain audio only, nothing to draw (src/audio/plain.ts)
  vizFullscreen.value = on
  if (typeof document === 'undefined') return
  try {
    if (on) {
      if (!document.fullscreenElement) void Promise.resolve(document.documentElement.requestFullscreen?.()).catch(() => {})
    } else if (document.fullscreenElement) void Promise.resolve(document.exitFullscreen?.()).catch(() => {})
  } catch {
    /* the overlay still covers the viewport */
  }
}

export function toggleVizFullscreen(): void {
  setVizFullscreen(!vizFullscreen.value)
}

let inited = false

/** Boot hook: when the browser leaves Fullscreen (Esc is eaten by the browser), close the overlay too. */
export function initFullscreen(): void {
  if (inited || typeof document === 'undefined') return
  inited = true
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && vizFullscreen.value) vizFullscreen.value = false
  })
}

function useSecondTick(active: boolean): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setN((v) => v + 1), 1000)
    return () => clearInterval(id)
  }, [active])
  return n
}

/** Add or remove a Favorite. */
function toggleFavorite(st: Station): void {
  if (isFavorite(st.uuid)) {
    favorites.value = favorites.value.filter((f) => f.station.uuid !== st.uuid)
    setStatus(`removed ${st.name} from Favorites`, 'info')
  } else {
    favorites.value = [{ station: st, addedAt: Date.now() }, ...favorites.value]
    setStatus(`★ ${st.name.trim()} saved to Favorites`, 'ok')
  }
}

// Loaded on use: share and the shared actions import the audio engine, which imports this module (an import cycle at load).
function copyStationLink(st: Station): void {
  void import('../share').then((m) => m.copyStationLink(st))
}

function NpAction(props: { glyph: string; label: string; keyHint: string; title: string; onClick: () => void; pressed?: boolean; disabled?: boolean; tone?: string }) {
  return (
    <button
      class={`viz-np__act${props.pressed ? ' is-on' : ''}${props.tone ? ` tone-${props.tone}` : ''}`}
      data-key={props.keyHint}
      title={props.title}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <span aria-hidden="true">{props.glyph}</span> {props.label}
    </button>
  )
}

/** The playing Station as a card: cover, flag and name, track, facts, access and time, actions. Wraps long text; the side column scrolls. */
function NowPlayingCard() {
  const np = nowPlaying.value
  const st = np.station
  const running = !!np.startedAt && (np.state === 'playing' || np.state === 'paused' || np.state === 'reconnecting')
  useSecondTick(running || np.recording)
  const elapsed = running ? formatElapsed(Date.now() - (np.startedAt ?? Date.now())) : '–:––'
  const title = np.artist && np.track ? `${np.artist} – ${np.track}` : np.title?.trim() || ''
  const meta = st
    ? [st.codec?.toUpperCase(), st.bitrate ? `${st.bitrate}k` : '', st.country || st.countrycode].filter(Boolean).join(' · ')
    : ''
  const flag = st ? flagEmoji(st.countrycode) : ''
  const fav = !!st && isFavorite(st.uuid)
  const liked = nowLiked.value
  const rec = np.recording
  const canRecord = !!st && np.access === 'cors'
  return (
    <Box class="viz-npbox" title="Now playing">
      <div class="viz-np">
        {st ? (
          <>
            <div class="viz-np__cover">
              <CoverView size="xl" />
            </div>
            <div class="viz-np__name" title={st.name.trim()}>
              {flag && (
                <span class="viz-np__flag" aria-label={st.country || st.countrycode}>
                  {flag}
                </span>
              )}
              {st.name.trim()}
            </div>
            {title ? <div class="viz-np__title">{title}</div> : <div class="tone-muted">no title</div>}
            <div class="viz-np__meta">{meta || '—'}</div>
            <div class="viz-np__row">
              <span class="viz-np__access">
                <AccessBadge access={np.access} url={np.playingUrl} />
              </span>
              <span class="viz-np__time" title="listening time">
                {elapsed}
              </span>
            </div>
            {np.state === 'error' && <div class="tone-error">{np.error ?? 'stream error'}</div>}
            {(np.state === 'loading' || np.state === 'reconnecting') && <div class="tone-warn">{np.state}…</div>}
            {np.state === 'paused' && <div class="tone-muted">paused</div>}
            {/* The one exception to "each action in one place": the player bar is hidden in full screen, so this card keeps its own Favorite, Share and Record row. */}
            <div class="viz-np__acts" role="toolbar" aria-label="Station actions">
              <NpAction glyph={favGlyph(fav)} label="Favorite" keyHint="a" pressed={fav} title={fav ? 'remove from Favorites' : 'add to Favorites'} onClick={() => toggleFavorite(st)} />
              {canLike.value && (
                <NpAction glyph={likeGlyph(liked)} label="Like" keyHint="l" pressed={liked} title={liked ? 'unlike this song' : 'like this song'} onClick={likePlaying} />
              )}
              <NpAction glyph="⤴" label="Share" keyHint="y" title="copy the Station link" onClick={() => copyStationLink(st)} />
              <NpAction
                glyph="●"
                label="Record"
                keyHint="R"
                pressed={rec}
                tone={rec ? 'error' : undefined}
                disabled={!canRecord && !isRecording()}
                title={canRecord || rec ? (rec ? 'stop recording' : 'record what you hear') : "this Station's stream does not allow recording"}
                onClick={toggleRecording}
              />
            </div>
          </>
        ) : (
          <>
            <div class="viz-np__name">Nothing playing</div>
            <div class="tone-muted">Leave full screen and pick a Station</div>
          </>
        )}
      </div>
    </Box>
  )
}

/** The playing Station's chat: who is here plus the Room. Only drawn while Social mode is on. */
function RoomCard() {
  const st = nowPlaying.value.station
  return (
    <Box class="viz-roombox" boxKey="i" title="Station Room">
      <WhoIsHerePanel station={st ? { uuid: st.uuid, name: st.name } : undefined} />
      <StationRoomPanel />
    </Box>
  )
}

/**
 * Keys that are special while the full-screen Visualizer is open, tried before the page's own: `h` hides or shows the side
 * column; with it shown, the Station Room keys (`i` writes, `j`/`k` pick a message, `x` mutes) and `a`/`y` on the playing Station.
 */
export function fsOnKey(k: KeyInput): boolean {
  if (!vizFullscreen.value || mobile.value || k.ctrl || k.meta || k.alt) return false
  if (k.key === 'h') return toggleFsSide(), true
  if (k.key === 'l') return likePlaying(), true
  if (k.key === 'a' || k.key === 'y') {
    const st = nowPlaying.peek().station
    if (!st) return false
    if (k.key === 'a') toggleFavorite(st)
    else copyStationLink(st)
    return true
  }
  const roomKey = k.key === 'i' || k.key === 'j' || k.key === 'k' || k.key === 'G' || k.key === 'x' || k.key === 'ArrowDown' || k.key === 'ArrowUp'
  if (!roomKey) return false
  if (!chatPanelsShown()) return false // Social mode is off, the Room is hidden: `i` is not a key here
  if (!fsSide.peek()) {
    if (k.key !== 'i') return false
    setFsSide(true) // `i` brings the column back, then the input takes the focus once it is drawn
    setTimeout(() => roomOnKey(k), 60)
    return true
  }
  return roomOnKey(k)
}

/** The side column's waveform: the oscilloscope, one column per text cell. */
const WAVE_MODE = 'oscillo'

const CONTROLS_MS = 5000

/** Phone layout: the Visualizer fills the screen. Tap shows or hides the controls; swipe left or right changes the mode. */
function MobileViz() {
  const [ctl, setCtl] = useState(true)
  const down = useRef<{ x: number; y: number; t: number } | null>(null)
  const mode = settings.value.vizMode
  const auto = settings.value.vizAutoCycle
  const np = nowPlaying.value
  const st = np.station
  const playing = np.state === 'playing' || np.state === 'loading' || np.state === 'reconnecting'
  const title = np.artist && np.track ? `${np.artist} – ${np.track}` : np.title || ''
  // The controls fade out by themselves.
  useEffect(() => {
    if (!ctl) return
    const id = setTimeout(() => setCtl(false), CONTROLS_MS)
    return () => clearTimeout(id)
  }, [ctl, mode])
  const onUp = (e: PointerEvent) => {
    const d = down.current
    down.current = null
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    const dt = Date.now() - d.t
    const sw = swipeDir(dx, dy, dt)
    if (sw === 'left') cycleViz(1)
    else if (sw === 'right') cycleViz(-1)
    else if (sw === 'down') setVizFullscreen(false)
    else if (isTap(dx, dy, dt)) setCtl((c) => !c)
  }
  return (
    <div class="viz-fs viz-fs--m" role="dialog" aria-label="Full-screen Visualizer">
      <div
        class="viz-fs__surface"
        onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY, t: Date.now() })}
        onPointerUp={onUp}
        onPointerCancel={() => (down.current = null)}
      >
        <VizCanvas />
      </div>
      <div class={`viz-fs__ctl${ctl ? '' : ' is-hidden'}`}>
        <div class="viz-fs__top">
          <button class="mr-pbtn" aria-label="Leave full screen" onClick={() => setVizFullscreen(false)}>
            <Icon name="close" size={26} />
          </button>
          <span class="viz-fs__mode">{mode}</span>
          <VizDefaultChip />
          <button class={`mr-chipbtn${auto ? ' is-on' : ''}`} aria-pressed={auto} onClick={toggleAutoCycle}>
            Auto
          </button>
        </div>
        <div class="viz-fs__bottom">
          <div class="viz-fs__np">
            <CoverView size="sm" />
            <div class="viz-fs__np-text">
              <div class="viz-np__name">{st ? st.name.trim() : 'Nothing playing'}</div>
              <div class={title ? 'viz-np__title' : 'tone-muted'}>{st ? title || 'no title' : 'Pick a Station first'}</div>
              <div class="tone-muted">swipe left or right: mode · tap: controls</div>
            </div>
          </div>
          <div class="viz-fs__modes" role="listbox" aria-label="Visualizer mode">
            {VIZ.map(({ id: m, label, description }) => (
              <button
                key={m}
                class={`mr-chipbtn${m === mode ? ' is-on' : ''}`}
                aria-selected={m === mode}
                title={description}
                onClick={() => (settings.value = { ...settings.peek(), vizMode: m })}
              >
                {label}
              </button>
            ))}
          </div>
          <div class="viz-fs__transport">
            <button class="mr-pbtn" aria-label="Previous Station" onClick={prev}>
              <Icon name="prev" size={28} />
            </button>
            <button class="mr-pbtn mr-pbtn--big" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePause}>
              <Icon name={playing ? 'pause' : 'play'} size={32} />
            </button>
            <button class="mr-pbtn" aria-label="Next Station" onClick={next}>
              <Icon name="next" size={28} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function VizFullscreen() {
  if (!vizFullscreen.value) return null
  if (touch.value) return <MobileViz />
  const mode = settings.value.vizMode
  const panel = mode === PANEL_ID
  const side = fsSide.value
  // Audio only: no waveform and no level to show, so the side column leaves those boxes out (nothing made up).
  const audioOnly = nowPlaying.value.access === 'opaque'
  return (
    <div class={`viz-fs${side ? '' : ' is-solo'}`} role="dialog" aria-label="Full-screen Visualizer">
      <WallpaperLayer />
      <div class="viz-fs__main">
        <Box
          boxKey="v"
          title={
            <>
              Visualizer · <VizControls class="viz-fs__close" />
            </>
          }
          right={
            <>
              <button class="viz-fs__close viz-fs__side-btn" onClick={toggleFsSide} aria-pressed={side} title={side ? 'hide the side column: only the Visualizer' : 'show the side column'}>
                <WinKey k="h" />
                {side ? 'hide side' : 'show side'}
              </button>{' '}
              <button class="viz-fs__close" data-key="f" onClick={() => setVizFullscreen(false)} title="leave full screen">
                [ ✕ exit ]
              </button>
            </>
          }
        >
          <VisualizerPanel />
        </Box>
      </div>
      {side && (
        <div class={`viz-fs__side${chatPanelsOn.value ? ' has-room' : ''}`}>
          <NowPlayingCard />
          {/* A show mode in the big box: the side adds the waveform and the level, so the column reads like the Panel. */}
          {!panel && !audioOnly && mode !== WAVE_MODE && (
            <Box title="Waveform">
              <VizCanvas class="viz-fs__wave" mode={WAVE_MODE} mini hint={false} />
            </Box>
          )}
          {!panel && !audioOnly && (
            <Box title="Level" right="RMS / peak">
              <VuCanvas />
            </Box>
          )}
          {/* Last: the chat takes the rest of the column's height. */}
          {chatPanelsOn.value && <RoomCard />}
        </div>
      )}
    </div>
  )
}
