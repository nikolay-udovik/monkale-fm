// The Visualizer contract. One file per mode in src/viz/modes/, named `<id>.viz.ts`, with a default export from defineViz().
import type { Analyzer } from '../analysis'
import type { Grid } from '../cells'
import type { Rng } from '../draw-kit'
import type { Pal } from '../types'

/** What audio input a mode reads. The host fills only what a mode asks for. */
export type VizNeeds =
  /** Bands, peaks, waveform and beat from one analyser. The usual choice. */
  | 'mono'
  /** Also the left and right channel waveforms (`frame.left`, `frame.right`). A mono source arrives with `stereo: false` and L equal to R. */
  | 'stereo'
  /** Nothing from the audio: the mode animates on `now` and `dt` alone. */
  | 'none'

/**
 * Shared analysis for one frame. One preallocated object, reused every frame and shared by every canvas:
 * read it, never keep a reference to it or to its arrays, never write to it.
 */
export interface VizFrame {
  /** Milliseconds, from requestAnimationFrame. */
  now: number
  /** Seconds since the previous frame, at most 0.25. Drive motion with this, so it looks the same at 15, 30 and 60 fps. */
  dt: number
  /** Smoothed band levels, 0..1, log-spaced from 20 Hz to 16 kHz. Length `bandCount`. Fast attack, slow release. */
  bands: Float32Array
  /** Held peak per band, 0..1: jumps with the level, holds 0.45 s, then falls. Never below `bands`. */
  peaks: Float32Array
  bandCount: number
  /** Mean of `bands`, 0..1. */
  energy: number
  /** Mono waveform, -1..1. Read `wave[waveStart + i]` for `i < waveLen`; `waveLen` is 0 when there is no signal. `waveStart` is a rising zero crossing, so a trace holds steady. */
  wave: Float32Array
  waveStart: number
  waveLen: number
  /** Slowly tracked peak amplitude of the waveform, for auto-gain. */
  waveAmp: number
  /** Left and right waveforms, -1..1, `samples` long. Filled only when the mode declares `needs: 'stereo'`; otherwise `samples` is 0. */
  left: Float32Array
  right: Float32Array
  samples: number
  /** true when `left` and `right` come from two real channels. false for a mono source (L equals R) or with no signal. */
  stereo: boolean
  /** true on the frame a beat is detected. */
  beat: boolean
  /** Beat flash: 1 right after a beat, falling to 0 over 180 ms. */
  pulse: number
  /** Theme colours, parsed. Re-read `pal` after `ctx.gen` changes. */
  pal: Pal
  /** The full Analyzer, for the history ring and VU values. Read only. */
  a: Analyzer
}

/**
 * The canvas for one frame, plus the cell grid. One per canvas, so `state` is per canvas.
 * Sizes are device pixels (integers), so edges stay crisp.
 */
export interface VizCtx<S = unknown> {
  g: CanvasRenderingContext2D
  /** Canvas size, device px. */
  W: number
  H: number
  /** Device pixels per CSS pixel. */
  px: number
  /** Text cell grid measured from the UI font: draw on `grid.cw` x `grid.ch` cells (spec §18). */
  grid: Grid
  /** Gap between blocks and dots, device px (about 1 CSS px). */
  gap: number
  /** `ctx.g.font` for the UI font at this DPR, for fillText on the grid. */
  font: string
  /** Bumps when the canvas size, the cell grid or the Theme changes. Rebuild every cache keyed on size or colour when it differs from the value you saw last. */
  gen: number
  /** The small box on the Station page, drawn at 30 fps. */
  mini: boolean
  /** The canvas runs over its draw-cost budget: draw less (fewer particles, fewer bars). */
  lite: boolean
  /** Seeded, allocation-free random numbers. Use it instead of Math.random(). */
  rng: Rng
  /** What `init` returned. Keep every per-canvas buffer here, not in module variables. */
  state: S
}

export interface VizModeDef<S = any> {
  /** Lowercase letters, digits and `-`. Must equal the file name without `.viz.ts`. This is what `:viz <id>` takes. */
  id: string
  /** Short display name for pickers: one or two lowercase words. */
  label: string
  /** One sentence for the picker: what the Visualizer shows. */
  description: string
  needs: VizNeeds
  /** Sort position in pickers and `v`/`V` cycling. Lower first; absent sorts last, then by id. */
  order?: number
  /** Called when the mode becomes active on a canvas. Return the per-canvas state; allocate every buffer here or on a `ctx.gen` change, never per frame. */
  init?(ctx: VizCtx<S>): S
  /** Draw one frame. The canvas is cleared and `imageSmoothingEnabled` is false. Allocate nothing. */
  render(frame: VizFrame, ctx: VizCtx<S>): void
  /** Called when the mode stops being active. Release anything `init` created outside `state`. */
  dispose?(ctx: VizCtx<S>): void
}

/** Identity helper: gives a Visualizer file type checking and completion for `state`. */
export function defineViz<S>(def: VizModeDef<S>): VizModeDef<S> {
  return def
}
