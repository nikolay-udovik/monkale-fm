// Volume controls for the desktop: a meter you can click and drag, and the Now Playing `[-] ▮▮▮▯ [+]` row.
// The meter is the status-line one too, so every mouse path ends in `setVolume`.
import { useRef } from 'preact/hooks'
import { settings } from '../core/store'
import { setVolume, toggleMute } from '../audio'
import { VOLUME_STEP, effectiveVolume, normVolume, stepVolumeValue, volumeFromPointer, wheelVolumeDelta } from '../audio/volume'
import { Meter } from './kit'

/** A text meter that sets the volume where you click or drag. Arrow keys, Home and End work when it has focus. */
export function VolumeMeter(props: { width?: number }) {
  const s = settings.value
  const ref = useRef<HTMLSpanElement>(null)
  const drag = useRef(false)
  const at = (e: PointerEvent) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const v = volumeFromPointer(e.clientX, r.left, r.width)
    const cur = settings.peek()
    if (v !== cur.volume || cur.muted) setVolume(v) // a drag re-announces only when the notch changes
  }
  return (
    <span
      ref={ref}
      class="mr-volmeter"
      role="slider"
      tabIndex={0}
      aria-label="Volume"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(effectiveVolume(s.volume, s.muted) * 100)}
      title="volume: click, drag or scroll (+ - keys, m mutes)"
      onWheel={(e) => {
        const d = wheelVolumeDelta(e.deltaY)
        if (!d) return
        e.preventDefault()
        setVolume(stepVolumeValue(settings.peek().volume, d))
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        drag.current = true
        ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
        at(e)
      }}
      onPointerMove={(e) => drag.current && at(e)}
      onPointerUp={() => (drag.current = false)}
      onPointerCancel={() => (drag.current = false)}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? VOLUME_STEP : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -VOLUME_STEP : 0
        if (d) setVolume(stepVolumeValue(settings.peek().volume, d))
        else if (e.key === 'Home') setVolume(0)
        else if (e.key === 'End') setVolume(1)
        else return
        e.preventDefault() // the global key handler then leaves it alone
      }}
    >
      <Meter value={effectiveVolume(s.volume, s.muted)} width={props.width ?? 10} tone={s.muted ? 'muted' : 'accent'} />
    </span>
  )
}

/** Notches of the phone's volume bar: one per 5 %. */
export const VOLUME_BAR_CELLS = 20

/**
 * The phone's volume: a bar of flat cells that takes the width it is given (the whole width of the phone). Tap or drag sets the
 * volume where the finger is. Same notches as the keys (5 %).
 */
export function VolumeBar() {
  const s = settings.value
  const ref = useRef<HTMLSpanElement>(null)
  const drag = useRef(false)
  const v = effectiveVolume(s.volume, s.muted)
  const on = Math.round(v * VOLUME_BAR_CELLS)
  const at = (e: PointerEvent) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const nv = volumeFromPointer(e.clientX, r.left, r.width, VOLUME_BAR_CELLS)
    const cur = settings.peek()
    if (nv !== cur.volume || cur.muted) setVolume(nv)
  }
  const cells = []
  for (let i = 0; i < VOLUME_BAR_CELLS; i++) cells.push(<i key={i} class={i < on ? 'is-on' : ''} />)
  return (
    <span
      ref={ref}
      class={`mr-volbar${s.muted ? ' is-muted' : ''}`}
      role="slider"
      tabIndex={0}
      aria-label="Volume"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      onPointerDown={(e) => {
        drag.current = true
        ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
        at(e)
      }}
      onPointerMove={(e) => drag.current && at(e)}
      onPointerUp={() => (drag.current = false)}
      onPointerCancel={() => (drag.current = false)}
    >
      {cells}
    </span>
  )
}

/** `[−] ▮▮▮▯▯▯ [+]  60%  [mute]` for the Now Playing box. */
export function VolumeRow() {
  const s = settings.value
  const v = normVolume(s.volume)
  return (
    <div class="mr-volrow">
      <span class="tone-muted">vol</span>
      <button class="mr-volbtn" aria-label="Volume down" title="volume down (-)" onClick={() => setVolume(stepVolumeValue(v, -VOLUME_STEP))}>
        [−]
      </button>
      <VolumeMeter width={12} />
      <button class="mr-volbtn" aria-label="Volume up" title="volume up (+)" onClick={() => setVolume(stepVolumeValue(v, VOLUME_STEP))}>
        [+]
      </button>
      <span class={s.muted ? 'tone-warn' : 'tone-muted'}>{s.muted ? 'muted' : `${Math.round(v * 100)}%`}</span>
      <button class="mr-volbtn" aria-label={s.muted ? 'Unmute' : 'Mute'} aria-pressed={s.muted} title="mute (m)" onClick={toggleMute}>
        [{s.muted ? 'unmute' : 'mute'}]
      </button>
    </div>
  )
}
