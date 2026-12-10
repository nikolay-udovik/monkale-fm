// <VizCanvas>: mounts a canvas, registers it with the scheduler, follows settings.vizMode unless `mode` is given.
import { useEffect, useRef } from 'preact/hooks'
import { Painter } from './painter'
import { register, vizStats } from './scheduler'
import { settings } from '../core/store'
import { log } from '../core/log'
import type { VizMode } from '../core/types'
import './viz.css'

export interface VizCanvasProps {
  mode?: VizMode
  /** Sidebar mini Visualizer: 30 fps, crisp whole-pixel bars, no fps overlay. */
  mini?: boolean
  /** Draw the idle hint text inside the canvas (default true). Off when the host shows its own overlay. */
  hint?: boolean
  /** Cap the frame rate (fps). The live background passes 30. */
  maxFps?: number
  class?: string
}

export function VizCanvas(props: VizCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const live = useRef(props)
  live.current = props

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let painter: Painter
    try {
      painter = new Painter({
        canvas,
        mini: !!live.current.mini,
        hint: live.current.hint !== false,
        maxFps: live.current.maxFps,
        what: { kind: 'viz', mode: () => live.current.mode ?? settings.value.vizMode },
      })
    } catch (err) {
      log('viz', `canvas init failed: ${err instanceof Error ? err.message : String(err)}`, 'error')
      return
    }
    const off = register(painter)
    return () => {
      off()
      painter.dispose()
    }
  }, [])

  const showFps = !props.mini && !props.maxFps && settings.value.showFps
  const s = showFps ? vizStats.value : null
  return (
    <div class={`viz-wrap${props.class ? ` ${props.class}` : ''}`}>
      <canvas ref={ref} class="viz-canvas" aria-hidden="true" />
      {s && (
        <span class="viz-fps" title="measured frame rate and draw cost per frame">
          {s.fps}fps · {s.costMs.toFixed(2)}ms
        </span>
      )}
    </div>
  )
}

/** Mono VU meter canvas (RMS row and held-peak row). */
export function VuCanvas(props: { class?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    try {
      return register(new Painter({ canvas, mini: true, hint: false, what: { kind: 'vu' } }))
    } catch (err) {
      log('viz', `vu init failed: ${err instanceof Error ? err.message : String(err)}`, 'error')
    }
  }, [])
  return <canvas ref={ref} class={`viz-vu${props.class ? ` ${props.class}` : ''}`} aria-hidden="true" />
}
