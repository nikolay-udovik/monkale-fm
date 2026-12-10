// Dot-grid and line Visualizers: scope (phosphor trails), rings, terrain. Dots sit on a 2x4-per-cell grid like braille.
import { BANDS, HIST_ROWS, resample } from './analysis'
import { dotDims, dotRect, snap } from './cells'
import { cssLut, mixRgb, type Rgb } from './color'
import type { Frame, Renderer } from './types'

const TRAILS = 4
const TRAIL_ALPHA = [0.14, 0.28, 0.55, 1]
const CAPTURE_MS = 55

/** Scope: the waveform as dots, with a phosphor trail of the last few captures. */
export class ScopeRenderer implements Renderer {
  private ys = new Int16Array(0)
  private head = 0
  private filled = 0
  private lastCap = -1e9
  private dotCols = 0
  private dotRows = 0
  private gain = 1

  draw(f: Frame): void {
    const { g, grid, gap, pal, a, now } = f
    const { dotCols, dotRows, dw, dh } = dotDims(grid)
    if (dotCols !== this.dotCols || dotRows !== this.dotRows) {
      this.dotCols = dotCols
      this.dotRows = dotRows
      this.ys = new Int16Array(TRAILS * dotCols)
      this.head = 0
      this.filled = 0
    }
    const cy = (dotRows - 1) / 2
    if (now - this.lastCap >= CAPTURE_MS) {
      this.lastCap = now
      // Auto-gain so quiet streams still draw a visible wave.
      const want = Math.min(3, Math.max(1, 0.85 / Math.max(0.12, a.waveAmp)))
      this.gain += (want - this.gain) * 0.1
      const off = this.head * dotCols
      const len = a.waveLen
      for (let x = 0; x < dotCols; x++) {
        const v = len > 0 ? a.wave[a.waveStart + Math.floor((x * len) / dotCols)] : 0
        let y = Math.round(cy - v * this.gain * cy * 0.9)
        y = y < 0 ? 0 : y > dotRows - 1 ? dotRows - 1 : y
        this.ys[off + x] = y
      }
      this.head = (this.head + 1) % TRAILS
      if (this.filled < TRAILS) this.filled++
    }

    g.fillStyle = pal.accent2
    const gapX = gap
    const w = Math.max(1, Math.round(dw) - gapX)
    for (let t = 0; t < this.filled; t++) {
      const layer = (this.head - this.filled + t + TRAILS * 2) % TRAILS
      const newest = t === this.filled - 1
      const off = layer * dotCols
      g.globalAlpha = TRAIL_ALPHA[TRAILS - this.filled + t]
      g.beginPath()
      let prev = this.ys[off]
      for (let x = 0; x < dotCols; x++) {
        const y = this.ys[off + x]
        let y0 = prev < y ? prev : y
        let y1 = prev < y ? y : prev
        if (newest) {
          y0 = y0 > 0 ? y0 - 1 : 0
          y1 = y1 < dotRows - 1 ? y1 + 1 : y1
        }
        prev = y
        const px0 = Math.round(grid.ox + x * dw)
        const py0 = Math.round(grid.oy + y0 * dh)
        const ph = Math.max(1, Math.round((y1 - y0 + 1) * dh) - gap)
        g.rect(px0, py0, w, ph)
      }
      g.fill()
    }
    g.globalAlpha = 1
  }
}

const RING_COUNT = 16

export class RingsRenderer implements Renderer {
  private lv = new Float32Array(RING_COUNT)
  private gen = -1
  private colors: string[] = []

  draw(f: Frame): void {
    const { g, grid, gap, pal, a } = f
    const { dotCols, dotRows } = dotDims(grid)
    if (this.gen !== f.gen) {
      this.gen = f.gen
      this.colors = cssLut([pal.rgb.accent, mixRgb(pal.rgb.accent, pal.rgb.accent2, 0.5), pal.rgb.accent2], RING_COUNT)
    }
    resample(a.bands, BANDS, this.lv, RING_COUNT)
    const cx = (dotCols - 1) / 2
    const cy = (dotRows - 1) / 2
    const maxR = Math.min(dotCols / 2, dotRows / 2) * 0.92
    const scale = 1 + 0.15 * f.pulse
    for (let r = 0; r < RING_COUNT; r++) {
      const base = (maxR * (r + 1)) / RING_COUNT
      const level = this.lv[r]
      const radius = (base * 0.4 + base * 0.6 * level) * scale
      const steps = Math.max(24, Math.ceil(radius * 2 * Math.PI))
      g.fillStyle = this.colors[r]
      g.beginPath()
      for (let s = 0; s < steps; s++) {
        const ang = (2 * Math.PI * s) / steps
        const gx = Math.round(cx + Math.cos(ang) * radius)
        const gy = Math.round(cy + Math.sin(ang) * radius)
        if (gx < 0 || gy < 0 || gx >= dotCols || gy >= dotRows) continue
        const d = dotRect(grid, gx, gy, gap)
        g.rect(d[0], d[1], d[2], d[3])
      }
      g.fill()
    }
  }
}

/** Terrain: scrolling spectrum history as stacked ridge lines in perspective, nearer lines hide farther ones. */
export class TerrainRenderer implements Renderer {
  private xs = new Float32Array(0)
  private ys = new Float32Array(0)
  private lv = new Float32Array(0)
  private gen = -1
  private colors: string[] = []

  draw(f: Frame): void {
    const { g, grid, pal, a, px } = f
    const { cols, rows, cw, ch, ox, oy } = grid
    const n = cols
    if (this.xs.length !== n) {
      this.xs = new Float32Array(n)
      this.ys = new Float32Array(n)
      this.lv = new Float32Array(n)
      for (let i = 0; i < n; i++) this.xs[i] = ox + i * cw + cw / 2
    }
    if (this.gen !== f.gen) {
      this.gen = f.gen
      const r = pal.rgb
      const stops: Rgb[] = [r.border, mixRgb(r.border, r.accent, 0.6), r.accent, r.warn]
      this.colors = cssLut(stops, HIST_ROWS)
      for (let i = 0; i < n; i++) this.xs[i] = ox + i * cw + cw / 2
    }
    const gh = rows * ch
    const depth = Math.min(a.histCount, Math.max(2, rows))
    if (depth < 1) return
    const horizon = oy + gh * 0.15
    const bottom = oy + gh
    const dh = ch / 4
    const lw = Math.max(1, Math.round(px * 1.5))
    g.lineWidth = lw
    g.lineJoin = 'round'
    for (let d = 0; d < depth; d++) {
      const ratio = depth > 1 ? d / (depth - 1) : 0
      const baseY = horizon + (bottom - horizon) * ratio
      const scale = 0.1 + 0.9 * ratio
      const row = a.histRow(d)
      if (row < 0) break
      resample(a.hist, BANDS, this.lv, n, row)
      for (let i = 0; i < n; i++) {
        let y = baseY - this.lv[i] * gh * 0.32 * scale
        y = oy + snap(y - oy, dh)
        this.ys[i] = y < oy ? oy : y > bottom ? bottom : y
      }
      // Hide what is behind this ridge.
      g.globalCompositeOperation = 'destination-out'
      g.beginPath()
      g.moveTo(this.xs[0], this.ys[0])
      for (let i = 1; i < n; i++) g.lineTo(this.xs[i], this.ys[i])
      g.lineTo(this.xs[n - 1], bottom)
      g.lineTo(this.xs[0], bottom)
      g.closePath()
      g.fillStyle = '#000'
      g.fill()
      g.globalCompositeOperation = 'source-over'
      g.strokeStyle = this.colors[Math.min(HIST_ROWS - 1, Math.round(ratio * (HIST_ROWS - 1)))]
      g.beginPath()
      g.moveTo(this.xs[0], this.ys[0])
      for (let i = 1; i < n; i++) g.lineTo(this.xs[i], this.ys[i])
      g.stroke()
    }
  }
}
