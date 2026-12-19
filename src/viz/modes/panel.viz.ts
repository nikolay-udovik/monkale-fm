// Panel: the measuring view. An accurate spectrum (Hz axis, dB gridlines, peak hold), the waveform and a true stereo
// level meter stacked on one canvas, on the text cell grid. It is the first Visualizer in the picker and the Station
// page's default (spec §29). It reads the stereo frame (`needs: 'stereo'`) for the L/R meters.
//
// Budget note (contract test): this one mode draws what three canvases used to draw, so it is the heaviest in the
// registry, yet it stays inside the shared 4 ms budget (about 0.1 ms in the mock-canvas test). The work is bounded:
// bars are one path, gridlines one path each, the trace is capped at TRACE_MAX points, and every axis cache is
// rebuilt only when the canvas size or the Theme changes (ctx.gen), never per frame. No contract change was needed.
import { rgbCss } from '../color'
import { BANDS } from '../analysis'
import { dbLines, fitTicks, hzTicks, type DbLine, type HzTick } from '../axis'
import { channelStat, clipping, dbToUnit, newChannel, stepChannel, VU_TICKS_DB, vuTicks, type Channel, type ChannelStat, type VuTick } from '../stereo'
import type { Analyzer } from '../analysis'
import { defineViz, type VizFrame } from './types'

/** Below this many rows only the spectrum is drawn (the mini box, a short window). */
const FULL_ROWS = 14
/** Rows the Level section takes: caption, L, R, scale. */
const VU_ROWS = 4
/** Most points the waveform trace draws. */
const TRACE_MAX = 400
/** dB readouts for the Level section, -60..0, built once so a frame makes no strings. */
const DB_TEXT: string[] = Array.from({ length: 61 }, (_, i) => String(i - 60))

interface State {
  /** The `ctx.gen` and plot width the caches below were built for. */
  gen: number
  pw: number
  ticks: HzTick[]
  fitted: HzTick[]
  dbl: DbLine[]
  vuTicks: VuTick[]
  borderStrong: string
  borderFaint: string
  ghost: string
  gradSpec: CanvasGradient | null
  gradVu: CanvasGradient | null
  l: Channel
  r: Channel
  stat: ChannelStat
  /** The analyzer whose flat (untilted) bands this mode asked for, and how to give them back. */
  held: Analyzer | null
  release: (() => void) | null
}

export default defineViz<State>({
  id: 'panel',
  label: 'panel',
  description: 'Spectrum with a frequency axis, waveform and stereo level meters, stacked.',
  needs: 'stereo',
  order: 0,
  init: () => ({
    gen: -1,
    pw: -1,
    ticks: [],
    fitted: [],
    dbl: [],
    vuTicks: [],
    borderStrong: '',
    borderFaint: '',
    ghost: '',
    gradSpec: null,
    gradVu: null,
    l: newChannel(),
    r: newChannel(),
    stat: { rms: 0, peak: 0 },
    held: null,
    release: null,
  }),
  dispose(ctx) {
    ctx.state.release?.()
    ctx.state.release = null
    ctx.state.held = null
  },
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, px, font } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    const pal = frame.pal
    if (cols < 16 || rows < 3) return

    // The spectrum wants the flat (untilted) bands: ask the analyzer for them once.
    if (s.held !== frame.a) {
      s.release?.()
      s.held = frame.a
      s.release = frame.a.retainFlat()
    }

    const full = rows >= FULL_ROWS
    const leftCols = 5
    const x0 = ox + leftCols * cw
    const x1 = ox + (cols - 1) * cw
    const pw = x1 - x0
    if (pw < cw * 8) return

    if (s.gen !== ctx.gen || s.pw !== pw) {
      s.gen = ctx.gen
      s.pw = pw
      s.borderStrong = rgbCss(pal.rgb.border, 0.9)
      s.borderFaint = rgbCss(pal.rgb.border, 0.55)
      s.ghost = rgbCss(pal.rgb.border, 0.45)
      s.ticks = hzTicks(pw)
      s.fitted = fitTicks(s.ticks, cw, cw * 0.4, pw)
      s.dbl = dbLines(10)
      s.vuTicks = vuTicks(VU_TICKS_DB)
      s.gradSpec = null
      s.gradVu = null
    }

    g.font = font
    g.textBaseline = 'middle'
    const lw = Math.max(1, Math.round(px))

    // ----- row layout: Spectrum, Waveform, Level (the last two only when there is room) -----
    const vuRows = full ? VU_ROWS : 0
    const waveRows = full ? Math.max(4, Math.round((rows - vuRows) * 0.28)) : 0
    const specRows = rows - vuRows - waveRows
    const specTop = oy
    const specCap = full ? 1 : 0
    const sy0 = specTop + specCap * ch + Math.round(ch * 0.3)
    const sy1 = specTop + (specRows - 1) * ch // the row below holds the Hz labels
    drawSpectrum(s, frame, g, x0, x1, sy0, sy1, pw, cw, ch, px, lw, pal, ox, specTop, full)
    if (!full) return

    const waveTop = oy + specRows * ch
    drawWave(s, frame, g, x0, x1, waveTop, waveRows, pw, cw, ch, px, lw, pal, ox)
    const vuTop = waveTop + waveRows * ch
    drawLevel(s, frame, g, x0, x1, vuTop, cw, ch, px, lw, pal, ox)
  },
})

type G = CanvasRenderingContext2D
type RenderFrame = VizFrame
type PalT = VizFrame['pal']

/**
 * The accent title on the left and the muted units on the right. On a narrow panel the units fall back to `short`, or go, so they
 * never run into the title (one cell is one character: counted, not measured, so nothing is allocated per frame).
 */
function caption(g: G, pal: PalT, ox: number, cw: number, y: number, ch: number, x1: number, left: string, right: string, short = ''): void {
  g.fillStyle = pal.accent
  g.textAlign = 'left'
  g.fillText(left, ox + cw, y + ch / 2)
  const room = Math.floor((x1 - ox) / cw) - 1 - left.length - 2
  const units = right.length <= room ? right : short.length <= room ? short : ''
  if (units) {
    g.fillStyle = pal.muted
    g.textAlign = 'right'
    g.fillText(units, x1, y + ch / 2)
  }
  g.textAlign = 'start'
}

function drawSpectrum(s: State, f: RenderFrame, g: G, x0: number, x1: number, y0: number, y1: number, pw: number, cw: number, ch: number, px: number, lw: number, pal: PalT, ox: number, top: number, full: boolean): void {
  const ph = y1 - y0
  if (ph < ch) return
  if (full) caption(g, pal, ox, cw, top, ch, x1, 'SPECTRUM', 'Hz · dBFS', 'dBFS')
  const bands = f.a.flatBands
  const peaks = f.a.flatPeaks

  if (!s.gradSpec) {
    const gr = g.createLinearGradient(0, y1, 0, y0)
    gr.addColorStop(0, pal.accent2)
    gr.addColorStop(0.62, pal.accent2)
    gr.addColorStop(0.82, pal.warn)
    gr.addColorStop(1, pal.error)
    s.gradSpec = gr
  }
  // bars
  const slot = pw / BANDS
  const gap = lw
  const bw = Math.max(1, Math.round(slot - gap))
  g.fillStyle = s.gradSpec
  g.beginPath()
  for (let i = 0; i < BANDS; i++) {
    const h = Math.round(bands[i] * ph)
    if (h > 0) g.rect(Math.round(x0 + i * slot), y1 - h, bw, h)
  }
  g.fill()
  // segment gaps: stacked blocks, like the other Visualizers
  const seg = Math.max(3 * px, Math.round(ch / 2))
  for (let y = y1 - seg; y > y0; y -= seg) g.clearRect(x0, y, pw, gap)

  // dB gridlines and labels
  g.lineWidth = lw
  g.strokeStyle = s.borderStrong
  g.fillStyle = pal.muted
  g.textAlign = 'right'
  g.beginPath()
  for (let i = 0; i < s.dbl.length; i++) {
    const y = Math.round(y1 - s.dbl[i].level * ph) + 0.5
    g.moveTo(x0, y)
    g.lineTo(x1, y)
  }
  g.stroke()
  for (let i = 0; i < s.dbl.length; i++) g.fillText(String(s.dbl[i].db), x0 - Math.round(cw * 0.6), Math.round(y1 - s.dbl[i].level * ph))
  // Hz ticks: faint verticals plus labels along the bottom
  g.strokeStyle = s.borderFaint
  g.beginPath()
  for (let i = 0; i < s.ticks.length; i++) {
    const x = Math.round(x0 + s.ticks[i].x) + 0.5
    g.moveTo(x, y0)
    g.lineTo(x, y1)
  }
  g.stroke()
  g.textAlign = 'center'
  g.fillStyle = pal.muted
  for (let i = 0; i < s.fitted.length; i++) {
    const tk = s.fitted[i]
    const w = tk.label.length * cw
    const x = Math.min(x1 - w / 2, Math.max(x0 + w / 2, x0 + tk.x))
    g.fillText(tk.label, Math.round(x), y1 + Math.round(ch * 0.5))
  }
  g.textAlign = 'start'

  // peak hold
  g.fillStyle = pal.fg
  g.beginPath()
  const cap = Math.max(2, Math.round(2 * px))
  for (let i = 0; i < BANDS; i++) {
    const p = peaks[i]
    if (p > 0.02) g.rect(Math.round(x0 + i * slot), Math.round(y1 - p * ph) - cap, bw, cap)
  }
  g.fill()
}

function drawWave(s: State, f: RenderFrame, g: G, x0: number, x1: number, top: number, rowsN: number, pw: number, cw: number, ch: number, px: number, lw: number, pal: PalT, ox: number): void {
  caption(g, pal, ox, cw, top, ch, x1, 'WAVEFORM', '')
  const y0 = top + ch + Math.round(px * 3)
  const y1 = top + rowsN * ch - Math.round(px * 3)
  const ph = y1 - y0
  if (ph < 8) return
  const mid = (y0 + y1) / 2
  g.lineWidth = lw
  g.strokeStyle = s.borderStrong
  g.beginPath()
  for (let i = 0; i < 5; i++) {
    const y = Math.round(mid - (1 - i * 0.5) * (ph / 2)) + 0.5
    g.moveTo(x0, y)
    g.lineTo(x1, y)
  }
  g.stroke()
  g.fillStyle = pal.muted
  g.textAlign = 'right'
  const lx = x0 - Math.round(cw * 0.6)
  g.fillText('+1', lx, y0 + Math.round(ch * 0.4))
  g.fillText('0', lx, Math.round(mid))
  g.fillText('-1', lx, y1 - Math.round(ch * 0.4))
  g.textAlign = 'start'

  g.lineWidth = Math.max(1.5, 1.5 * px)
  g.lineJoin = 'round'
  g.strokeStyle = pal.accent2
  g.beginPath()
  const n = f.waveLen
  if (n > 1) {
    // Gentle auto-gain, never below x1 (a quiet track stays quiet) and never above x4.
    const amp = Math.max(f.waveAmp, 0.22)
    const k = Math.min(4, 0.92 / amp)
    const pts = Math.max(2, Math.min(TRACE_MAX, Math.floor(pw / Math.max(2, 2 * px))))
    for (let c = 0; c < pts; c++) {
      const v = f.wave[f.waveStart + Math.min(n - 1, Math.floor((c / (pts - 1)) * (n - 1)))] * k
      const y = mid - Math.max(-1, Math.min(1, v)) * (ph / 2)
      if (c === 0) g.moveTo(x0, y)
      else g.lineTo(x0 + (c / (pts - 1)) * pw, y)
    }
  }
  g.stroke()
}

function drawLevel(s: State, f: RenderFrame, g: G, x0: number, x1: number, top: number, cw: number, ch: number, px: number, lw: number, pal: PalT, ox: number): void {
  caption(g, pal, ox, cw, top, ch, x1, 'LEVEL', 'L / R · RMS and peak, dBFS', 'L / R · dBFS')
  const vx1 = x1 - 4 * cw // room on the right for the dB readout
  const pw = vx1 - x0
  if (pw < cw * 8) return
  const dt = f.dt > 0 ? f.dt : 1 / 30
  const n = f.samples
  channelStat(f.left, n, s.stat)
  stepChannel(s.l, s.stat.rms, s.stat.peak, dt)
  channelStat(f.right, n, s.stat)
  stepChannel(s.r, s.stat.rms, s.stat.peak, dt)

  if (!s.gradVu) {
    const gr = g.createLinearGradient(x0, 0, vx1, 0)
    gr.addColorStop(0, pal.accent2)
    gr.addColorStop(dbToUnit(-18), pal.accent2)
    gr.addColorStop(dbToUnit(-12), pal.warn)
    gr.addColorStop(dbToUnit(-3), pal.warn)
    gr.addColorStop(dbToUnit(-1), pal.error)
    gr.addColorStop(1, pal.error)
    s.gradVu = gr
  }
  const cols = Math.max(8, Math.floor(pw / cw))
  const slot = pw / cols
  const gap = Math.max(1, Math.round(px))
  const bw = Math.max(1, Math.round(slot - gap))
  const barH = Math.round(ch * 0.7)
  for (let c = 0; c < 2; c++) {
    const chan = c === 0 ? s.l : s.r
    const rowTop = top + ch * (1 + c)
    const y = rowTop + Math.round((ch - barH) / 2)
    g.fillStyle = s.ghost
    g.beginPath()
    for (let i = 0; i < cols; i++) g.rect(Math.round(x0 + i * slot), y, bw, barH)
    g.fill()
    const lit = Math.round(Math.min(1, chan.rms) * cols)
    if (lit > 0) {
      g.fillStyle = s.gradVu
      g.beginPath()
      for (let i = 0; i < lit; i++) g.rect(Math.round(x0 + i * slot), y, bw, barH)
      g.fill()
    }
    if (chan.peak > 0.01) {
      const i = Math.min(cols - 1, Math.round(chan.peak * cols))
      g.fillStyle = pal.fg
      g.fillRect(Math.round(x0 + i * slot), y, bw, barH)
    }
    const clip = clipping(chan)
    g.fillStyle = clip ? pal.error : pal.muted
    g.textAlign = 'right'
    g.fillText(c === 0 ? 'L' : 'R', x0 - Math.round(cw * 0.8), rowTop + ch / 2)
    g.textAlign = 'left'
    const db = Math.max(-60, Math.min(0, Math.round(chan.rmsDb)))
    g.fillText(clip ? 'CLIP' : n > 0 ? DB_TEXT[db + 60] : '', vx1 + Math.round(cw * 0.8), rowTop + ch / 2)
  }

  // dB scale under the bars
  g.fillStyle = pal.muted
  g.strokeStyle = s.borderStrong
  g.lineWidth = lw
  const ay = top + ch * 3
  g.beginPath()
  for (let i = 0; i < s.vuTicks.length; i++) {
    const x = Math.round(x0 + s.vuTicks[i].unit * pw) + 0.5
    g.moveTo(x, ay)
    g.lineTo(x, ay + Math.round(px * 3))
  }
  g.stroke()
  g.textAlign = 'center'
  let lastEnd = -Infinity
  for (let i = 0; i < s.vuTicks.length; i++) {
    const tk = s.vuTicks[i]
    const x = x0 + tk.unit * pw
    const w = tk.label.length * cw
    const xx = Math.min(vx1 + cw * 0.4 - w / 2, Math.max(x0 + w / 2 - cw, x))
    if (xx - w / 2 < lastEnd + cw * 0.6) continue
    g.fillText(tk.label, Math.round(xx), ay + Math.round(ch * 0.55))
    lastEnd = xx + w / 2
  }
  g.textAlign = 'start'
}
