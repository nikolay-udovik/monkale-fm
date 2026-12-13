// The player bar's mini spectrum: a few cell-wide bars on a tiny canvas, quantised to the text cell grid.
// Live (access `cors`): the real analyser, resampled to `cols` bars. Generic (opaque stream, no audio data): 4 bars on a fixed pseudo-random
// pattern that does not depend on the sound. Frozen (paused): the last levels, in the muted colour, drawn once.
// Colours are Theme tokens, flat: accent2 for low bars, warn for mid, error for peaks. Nothing is allocated per frame:
// typed arrays and colour strings are made in the constructor or when the Theme changes.
import { getAnalyser } from '../audio'
import { palette } from '../core/store'
import type { Palette } from '../core/types'
import { analysis, BANDS, resample } from './analysis'
import type { Job } from './scheduler'

export type PbarMode = 'live' | 'generic'

/** The bars redraw at 20 fps (a frozen canvas at 2, and then only to notice a Theme change). */
export const PBAR_FPS = 20
export const FROZEN_FPS = 2
/** Bar height is quantised to eighths of a cell row, like the ▁▂▃▄▅▆▇█ block characters. */
export const EIGHTHS = 8
export const PBAR_ROWS = 2
export const LIVE_COLS = 16
/** On the phone the strip gets its own row: 12 cells, 1 row tall. */
export const PHONE_COLS = 12
export const PHONE_ROWS = 1
/** The generic indicator: 4 bars, one blank cell between them. */
export const GENERIC_BARS = 4
export const GENERIC_COLS = GENERIC_BARS * 2 - 1
export const GENERIC_STEP_MS = 140
export const GENERIC_TITLE = 'playing · this stream gives no audio data'

/** Heights 1..16 (sixteenths of the bar box): a fixed pattern, not data. Each bar reads it at its own offset. */
const PATTERN = Uint8Array.from([5, 11, 8, 14, 4, 16, 9, 6, 13, 3, 10, 15, 7, 12, 2, 9])

/** Units (eighths of a row) of generic bar `bar` at animation `step`, for a box `rows` rows tall. At least 1. */
export function genericUnits(bar: number, step: number, rows: number): number {
  const p = PATTERN[(step + bar * 5) % PATTERN.length]
  const u = (p * rows * EIGHTHS) >> 4
  return u < 1 ? 1 : u
}

/** Colour class of a bar: 0 low (accent2), 1 mid (warn), 2 high (error). */
export function levelClass(units: number, total: number): 0 | 1 | 2 {
  if (units * 10 < total * 5) return 0
  if (units * 10 < total * 8) return 1
  return 2
}

export interface PbarSource {
  /** What to draw. Read each frame. */
  mode(): PbarMode
  /** Paused: hold the last levels, muted. Read each frame. */
  frozen(): boolean
}

export class PbarBars implements Job {
  readonly canvas: HTMLCanvasElement
  private readonly g: CanvasRenderingContext2D
  private readonly cols: number
  private readonly rows: number
  private readonly src: PbarSource
  /** Bar heights in eighths of a row, one per column. */
  private readonly lv: Uint8Array
  private readonly tmp: Float32Array
  private W = 0
  private H = 0
  private cw = 8
  private ch = 16
  private ox = 0
  private oy = 0
  private gap = 1
  private gen = 1
  private frozenGen = 0
  /** The last frame was the generic indicator: one flat colour, so it does not look like data. */
  private flat = false
  private palSrc: Palette | null = null
  private c0 = ''
  private c1 = ''
  private c2 = ''
  private cMuted = ''

  constructor(canvas: HTMLCanvasElement, cols: number, src: PbarSource, rows = PBAR_ROWS) {
    const g = canvas.getContext('2d')
    if (!g) throw new Error('2d canvas unavailable')
    this.g = g
    this.canvas = canvas
    this.cols = Math.max(1, cols)
    this.rows = Math.max(1, rows)
    this.src = src
    this.lv = new Uint8Array(this.cols)
    this.tmp = new Float32Array(this.cols)
    for (let i = 0; i < this.cols; i++) this.lv[i] = 1
  }

  fps(): number {
    return this.src.frozen() ? FROZEN_FPS : PBAR_FPS
  }

  resize(wDev: number, hDev: number, dpr: number): void {
    this.W = wDev
    this.H = hDev
    this.gap = Math.max(1, Math.round(dpr || 1))
    this.cw = Math.max(2, Math.floor(wDev / this.cols))
    this.ch = Math.max(4, Math.floor(hDev / this.rows))
    this.ox = Math.max(0, Math.floor((wDev - this.cw * this.cols) / 2))
    this.oy = Math.max(0, Math.floor((hDev - this.ch * this.rows) / 2))
    this.gen++
  }

  /** Repaint now: the host calls this when `frozen()` flips, so the dimmed look does not wait for the next slow frame. */
  touch(): void {
    this.gen++
    if (this.W > 0) this.draw(0, 0)
  }

  draw(now: number, _dt: number): void {
    this.refreshColors()
    if (this.src.frozen()) {
      if (this.frozenGen === this.gen) return
      this.frozenGen = this.gen
      // Paused: the bars lie flat (one low step each), not a frozen picture of the last moment.
      this.lv.fill(1)
      this.paint(true)
      return
    }
    this.frozenGen = 0
    this.flat = this.src.mode() === 'generic'
    if (this.flat) this.fillGeneric(now)
    else this.fillLive(now)
    this.paint(false)
  }

  private refreshColors(): void {
    const p = palette.value
    if (p === this.palSrc) return
    this.palSrc = p
    this.c0 = p.accent2
    this.c1 = p.warn
    this.c2 = p.error
    this.cMuted = p.muted
    this.gen++
  }

  private fillLive(now: number): void {
    const total = this.rows * EIGHTHS
    const an = getAnalyser()
    if (!an) {
      this.lv.fill(1)
      return
    }
    analysis.update(an, now)
    resample(analysis.bands, BANDS, this.tmp, this.cols)
    for (let i = 0; i < this.cols; i++) {
      const u = Math.round(this.tmp[i] * total)
      this.lv[i] = u < 1 ? 1 : u > total ? total : u
    }
  }

  private fillGeneric(now: number): void {
    this.lv.fill(0)
    const step = Math.floor(now / GENERIC_STEP_MS)
    for (let b = 0; b < GENERIC_BARS; b++) {
      const c = b * 2
      if (c < this.cols) this.lv[c] = genericUnits(b, step, this.rows)
    }
  }

  private paint(frozen: boolean): void {
    const g = this.g
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, this.W, this.H)
    const total = this.rows * EIGHTHS
    const bw = Math.max(1, this.cw - this.gap)
    const base = this.oy + this.rows * this.ch
    const passes = frozen || this.flat ? 1 : 3
    for (let k = 0; k < passes; k++) {
      g.fillStyle = frozen ? this.cMuted : k === 0 ? this.c0 : k === 1 ? this.c1 : this.c2
      g.beginPath()
      for (let i = 0; i < this.cols; i++) {
        const u = this.lv[i]
        if (u === 0 || (!frozen && !this.flat && levelClass(u, total) !== k)) continue
        const h = Math.max(1, Math.round((u * this.ch) / EIGHTHS))
        g.rect(this.ox + i * this.cw, base - h, bw, h)
      }
      g.fill()
    }
  }
}
