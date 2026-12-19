// Binds one canvas to the analysis and a renderer: sizing, palette cache, idle path, beat flash.
import { analysis, Analyzer, BANDS } from './analysis'
import { cellFromFont, layoutGrid, type Grid } from './cells'
import { parseColor } from './color'
import { Rng, drawBeatFrame } from './draw-kit'
import { MiniBarsRenderer, SpectrumRenderer } from './render-bars'
import { getViz, type VizCtx, type VizFrame, type VizModeDef } from './modes'
import { StereoWave } from './stereowave'
import { VuRenderer } from './render-vu'
import { dprNow, type Job } from './scheduler'
import type { Frame, Pal, Renderer } from './types'
import { getAnalyser } from '../audio'
import { log } from '../core/log'
import { nowPlaying, palette, settings } from '../core/store'
import type { Palette, VizMode } from '../core/types'

export const IDLE_FPS = 8
/** The mini Visualizer draws at 30 fps whenever it is visible (and not more: that is its cost cap). */
export const MINI_FPS = 30
/** Mean draw time per frame above which a canvas goes `lite`, ms. A 30 fps frame has 33 ms; this leaves the rest to the page. */
export const LITE_COST_MS = 6

let palSeq = 0

export function buildPal(p: Palette): Pal {
  return {
    id: ++palSeq,
    bg: p.bg,
    fg: p.fg,
    muted: p.muted,
    accent: p.accent,
    accent2: p.accent2,
    warn: p.warn,
    error: p.error,
    border: p.border,
    rgb: {
      bg: parseColor(p.bg),
      fg: parseColor(p.fg),
      muted: parseColor(p.muted),
      accent: parseColor(p.accent),
      accent2: parseColor(p.accent2),
      warn: parseColor(p.warn),
      error: parseColor(p.error),
      border: parseColor(p.border),
    },
  }
}

export type PainterKind = { kind: 'viz'; mode: () => VizMode } | { kind: 'vu' }

export interface PainterOpts {
  canvas: HTMLCanvasElement
  mini: boolean
  /** Draw the idle hint text. */
  hint: boolean
  what: PainterKind
  /** Frame rate ceiling (the live background caps itself at 30 fps whatever the setting says). */
  maxFps?: number
}

/** Text for the idle overlay, by how much of the audio the page can reach. */
export function idleHint(access: string, state: string): string {
  if (access === 'opaque') return 'AUDIO ONLY · no visualizer for this station'
  if (access === 'none' || state === 'idle') return 'IDLE · nothing playing'
  return 'WAITING FOR AUDIO'
}

function shortHint(access: string): string {
  return access === 'opaque' ? 'NO AUDIO DATA' : 'IDLE'
}

export class Painter implements Job {
  readonly canvas: HTMLCanvasElement
  private readonly g: CanvasRenderingContext2D
  private readonly opts: PainterOpts
  private readonly idle = new Analyzer()
  private grid: Grid = { cols: 1, rows: 1, cw: 8, ch: 16, ox: 0, oy: 0 }
  private pal: Pal
  private palSrc: Palette
  private gen = 1
  private px = 1
  private font = '14px monospace'
  private fontPx = 12
  private renderer: Renderer | null = null
  private active: VizModeDef | null = null
  private broken = new Set<string>()
  private readonly vctx: VizCtx
  private readonly vframe: VizFrame
  private readonly stereoWave = new StereoWave()
  private idleRenderer: Renderer | null = null
  private wasLive: boolean | null = null
  private W = 0
  private H = 0
  private frame: Frame
  private costEma = 0
  private lite = false

  constructor(opts: PainterOpts) {
    this.opts = opts
    this.canvas = opts.canvas
    const g = opts.canvas.getContext('2d')
    if (!g) throw new Error('2d canvas unavailable')
    this.g = g
    this.palSrc = palette.value
    this.pal = buildPal(this.palSrc)
    this.frame = {
      g,
      W: 0,
      H: 0,
      grid: this.grid,
      gap: 1,
      px: 1,
      pal: this.pal,
      a: analysis,
      now: 0,
      dt: 0,
      gen: this.gen,
      mini: opts.mini,
      lite: false,
      pulse: 0,
    }
    this.vctx = {
      g,
      W: 0,
      H: 0,
      px: 1,
      grid: this.grid,
      gap: 1,
      font: this.font,
      gen: this.gen,
      mini: opts.mini,
      lite: false,
      rng: new Rng(),
      state: undefined,
    }
    this.vframe = {
      now: 0,
      dt: 0,
      bands: analysis.bands,
      peaks: analysis.peaks,
      bandCount: BANDS,
      energy: 0,
      wave: analysis.wave,
      waveStart: 0,
      waveLen: 0,
      waveAmp: 0,
      left: this.stereoWave.left,
      right: this.stereoWave.right,
      samples: 0,
      stereo: false,
      beat: false,
      pulse: 0,
      pal: this.pal,
      a: analysis,
    }
  }

  fps(): number {
    const cap = this.opts.maxFps
    const n = this.baseFps()
    return cap ? Math.min(cap, n) : n
  }

  private baseFps(): number {
    if (this.opts.what.kind === 'vu') return this.wasLive === false ? IDLE_FPS : MINI_FPS
    if (this.wasLive === false) return IDLE_FPS
    return this.opts.mini ? MINI_FPS : settings.value.fps
  }

  /** Called by the scheduler after each frame with its draw time: past the budget the canvas goes `lite` (with a margin, so it does not flap). */
  cost(ms: number): void {
    this.costEma = this.costEma === 0 ? ms : this.costEma * 0.9 + ms * 0.1
    if (!this.lite && this.costEma > LITE_COST_MS) this.lite = true
    else if (this.lite && this.costEma < LITE_COST_MS * 0.5) this.lite = false
  }

  resize(wDev: number, hDev: number, dpr: number): void {
    this.W = wDev
    this.H = hDev
    this.px = dpr || dprNow()
    const cs = getComputedStyle(this.canvas)
    const fontPx = parseFloat(cs.fontSize) || 14
    const family = cs.fontFamily || 'monospace'
    const lh = parseFloat(cs.lineHeight) / fontPx
    this.fontPx = fontPx
    this.font = `${Math.round(fontPx * this.px)}px ${family}`
    this.g.font = this.font
    const adv = this.g.measureText('M').width / this.px || fontPx * 0.6
    const cell = cellFromFont(adv, fontPx, lh, this.px)
    this.grid = layoutGrid(wDev, hDev, cell.cw, cell.ch)
    this.gen++
  }

  private frameDefaults(now: number, dt: number, a: Analyzer): Frame {
    const f = this.frame
    f.W = this.W
    f.H = this.H
    f.grid = this.grid
    f.gap = Math.max(1, Math.round(this.px))
    f.px = this.px
    f.pal = this.pal
    f.a = a
    f.now = now
    f.dt = dt
    f.gen = this.gen
    f.lite = this.lite
    f.pulse = a.pulse(now)
    return f
  }

  draw(now: number, dt: number): void {
    const g = this.g
    const src = palette.value
    if (src !== this.palSrc) {
      this.palSrc = src
      this.pal = buildPal(src)
      this.gen++
    }
    const analyser = getAnalyser()
    const live = analyser !== null
    if (live !== this.wasLive) {
      this.wasLive = live
      this.gen++
      log('viz', live ? 'signal: live analyser' : `signal: idle (${nowPlaying.value.access})`, 'debug')
    }

    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, this.W, this.H)
    g.imageSmoothingEnabled = false

    if (this.opts.what.kind === 'vu') {
      if (!live && nowPlaying.value.access === 'opaque') return // audio only: no level to show, and none made up
      analysis.update(analyser, now)
      if (!this.renderer) this.renderer = new VuRenderer()
      this.renderer.draw(this.frameDefaults(now, dt, analysis))
      return
    }

    if (!live) {
      this.drawIdle(now, dt)
      return
    }
    analysis.update(analyser, now)
    let def = getViz(this.opts.what.mode())
    if (this.broken.has(def.id)) def = getViz('spectrum')
    const f = this.frameDefaults(now, dt, analysis)
    this.activate(def)
    const vf = this.fillViz(f, def)
    try {
      def.render(vf, this.vctx)
      drawBeatFrame(f)
    } catch (err) {
      // A faulty mode must not stop the canvas: log it once and fall back to the default mode.
      log('viz', `mode ${def.id} failed: ${err instanceof Error ? err.message : String(err)}`, 'error')
      this.broken.add(def.id)
      this.deactivate()
    }
  }

  /** Switch the canvas to `def`: dispose the old mode, then init the new one with fresh per-canvas state. */
  private activate(def: VizModeDef): void {
    if (this.active === def) return
    this.deactivate()
    const c = this.vctx
    this.syncCtx(this.frame)
    c.rng.seed(1)
    c.state = def.init ? def.init(c) : undefined
    this.active = def
  }

  private deactivate(): void {
    const def = this.active
    if (!def) return
    this.active = null
    try {
      def.dispose?.(this.vctx)
    } catch (err) {
      log('viz', `mode ${def.id} dispose failed: ${err instanceof Error ? err.message : String(err)}`, 'error')
    }
    this.vctx.state = undefined
  }

  /** Release the active mode (call when the canvas goes away). */
  dispose(): void {
    this.deactivate()
  }

  private syncCtx(f: Frame): void {
    const c = this.vctx
    c.g = this.g
    c.W = f.W
    c.H = f.H
    c.px = f.px
    c.grid = f.grid
    c.gap = f.gap
    c.font = this.font
    c.gen = f.gen
    c.mini = f.mini
    c.lite = f.lite
  }

  private fillViz(f: Frame, def: VizModeDef): VizFrame {
    this.syncCtx(f)
    const a = f.a
    const v = this.vframe
    v.now = f.now
    v.dt = f.dt
    v.bands = a.bands
    v.peaks = a.peaks
    v.energy = a.energy
    v.wave = a.wave
    v.waveStart = a.waveStart
    v.waveLen = a.waveLen
    v.waveAmp = a.waveAmp
    v.beat = a.beat
    v.pulse = f.pulse
    v.pal = f.pal
    v.a = a
    if (def.needs === 'stereo') {
      this.stereoWave.update(f.now, a.wave, a.waveStart, a.waveLen)
      v.samples = this.stereoWave.samples
      v.stereo = this.stereoWave.stereo
    } else {
      v.samples = 0
      v.stereo = false
    }
    return v
  }

  /** The hint over a sleeping spectrum at low alpha (no spectrum on an audio-only stream), at 8 fps. */
  private drawIdle(now: number, dt: number): void {
    const g = this.g
    // Audio only: the stream plays but gives no audio data, so no bars at all, only the note (a made-up wave looks like data).
    if (nowPlaying.value.access !== 'opaque') this.drawIdleBars(now, dt)
    if (!this.opts.hint) return

    const np = nowPlaying.value
    let text = idleHint(np.access, np.state)
    g.font = this.font
    let w = g.measureText(text).width
    const maxW = this.W - this.px * 8
    if (w > maxW) {
      text = shortHint(np.access)
      w = g.measureText(text).width
      if (w > maxW) return
    }
    const cx = this.W / 2
    const cy = this.H / 2
    const padX = this.fontPx * this.px * 0.8
    const padY = this.fontPx * this.px * 0.5
    g.fillStyle = this.pal.bg
    g.fillRect(Math.round(cx - w / 2 - padX), Math.round(cy - this.fontPx * this.px * 0.5 - padY), Math.round(w + padX * 2), Math.round(this.fontPx * this.px + padY * 2))
    g.globalAlpha = 1
    g.fillStyle = this.pal.muted
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, cx, cy)
    g.textAlign = 'start'
    g.textBaseline = 'alphabetic'
  }

  /** Nothing playing yet: a faint, slow wave behind the hint, so the box is not blank. Never on an audio-only stream. */
  private drawIdleBars(now: number, dt: number): void {
    const g = this.g
    const a = this.idle
    const t = now / 1000
    for (let i = 0; i < BANDS; i++) {
      const v = 0.05 + 0.045 * (1 + Math.sin(i * 0.23 + t * 1.6) * Math.sin(i * 0.071 - t * 0.9))
      a.bands[i] = v
      a.peaks[i] = v
    }
    if (!this.idleRenderer) this.idleRenderer = this.opts.mini ? new MiniBarsRenderer() : new SpectrumRenderer()
    const f = this.frameDefaults(now, dt, a)
    f.pulse = 0
    g.globalAlpha = 0.45
    this.idleRenderer.draw(f)
    g.globalAlpha = 1
  }
}
