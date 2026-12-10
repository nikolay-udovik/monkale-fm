// Bar-style Visualizers: spectrum, mirror, flame. Segmented blocks quantised to the text cell grid.
import { BANDS, resample } from './analysis'
import { barHeightPx } from './cells'
import { gradientLut, mixRgb, rgbCss } from './color'
import { CellImage, Rng, clearRowGaps } from './draw-kit'
import type { Frame, Renderer } from './types'

/** Vertical gradient: accent2 at the base, accent in the middle, warn at the top. */
function barGradient(f: Frame, y0: number, y1: number): CanvasGradient {
  const gr = f.g.createLinearGradient(0, y0, 0, y1)
  gr.addColorStop(0, f.pal.accent2)
  gr.addColorStop(0.55, f.pal.accent)
  gr.addColorStop(1, f.pal.warn)
  return gr
}

export class SpectrumRenderer implements Renderer {
  private lv = new Float32Array(0)
  private pk = new Float32Array(0)
  private gen = -1
  private grad: CanvasGradient | null = null
  private ghost = ''

  draw(f: Frame): void {
    const { g, grid, gap, pal, a } = f
    const { cols, rows, cw, ch, ox, oy } = grid
    if (this.lv.length !== cols) {
      this.lv = new Float32Array(cols)
      this.pk = new Float32Array(cols)
    }
    resample(a.bands, BANDS, this.lv, cols)
    resample(a.peaks, BANDS, this.pk, cols)
    const base = oy + rows * ch
    if (this.gen !== f.gen || !this.grad) {
      this.gen = f.gen
      this.grad = barGradient(f, base, oy)
      this.ghost = rgbCss(pal.rgb.border, 0.4)
    }
    const bw = Math.max(1, cw - gap)

    // Unlit segments.
    g.fillStyle = this.ghost
    g.beginPath()
    for (let i = 0; i < cols; i++) g.rect(ox + i * cw, oy, bw, rows * ch)
    g.fill()

    // Lit columns, then the gap strips cut them into segments.
    g.fillStyle = this.grad
    for (let i = 0; i < cols; i++) {
      const h = barHeightPx(this.lv[i], rows, ch)
      if (h > 0) g.fillRect(ox + i * cw, base - h, bw, h)
    }
    clearRowGaps(g, f, ox, cols * cw, oy, rows, true)

    // Peak-hold caps.
    const capH = Math.max(gap + 1, Math.round(ch * 0.22))
    g.fillStyle = pal.fg
    g.beginPath()
    for (let i = 0; i < cols; i++) {
      const p = this.pk[i]
      if (p < 0.02) continue
      const y = base - Math.round(p * rows * ch)
      g.rect(ox + i * cw, Math.max(oy, y), bw, capH)
    }
    g.fill()
  }
}

/** Bars for the mini Visualizer: about 4 CSS px wide with a 1 CSS px gap, tiled exactly across the whole canvas. */
export function miniBarCount(wDev: number, px: number, lite: boolean): number {
  const gap = Math.max(1, Math.round(px))
  const bar = Math.max(2, Math.round(4 * px))
  const n = Math.min(BANDS, Math.max(6, Math.floor(wDev / (bar + gap))))
  return lite ? Math.max(6, n >> 1) : n
}

/** Left edge and width of bar `i` of `n` across `w` device px: whole pixels, no overlap, the last bar ends at `w`. */
export function miniBarRect(i: number, n: number, w: number, gap: number): [number, number] {
  const x0 = Math.round((i * w) / n)
  const x1 = Math.round(((i + 1) * w) / n) - (i === n - 1 ? 0 : gap)
  return [x0, Math.max(1, x1 - x0)]
}

/** Spectrum for the small box: crisp whole-pixel bars that fill the canvas edge to edge, peak caps, no cell snapping. */
export class MiniBarsRenderer implements Renderer {
  private lv = new Float32Array(0)
  private pk = new Float32Array(0)
  private gen = -1
  private grad: CanvasGradient | null = null
  private ghost = ''

  draw(f: Frame): void {
    const { g, W, H, gap, px, pal, a } = f
    const n = miniBarCount(W, px, f.lite)
    if (this.lv.length !== n) {
      this.lv = new Float32Array(n)
      this.pk = new Float32Array(n)
    }
    resample(a.bands, BANDS, this.lv, n)
    resample(a.peaks, BANDS, this.pk, n)
    if (this.gen !== f.gen || !this.grad) {
      this.gen = f.gen
      this.grad = barGradient(f, H, 0)
      this.ghost = rgbCss(pal.rgb.border, 0.35)
    }
    const capH = Math.max(gap + 1, Math.round(2 * px))
    g.fillStyle = this.ghost
    g.beginPath()
    for (let i = 0; i < n; i++) {
      const [x, w] = miniBarRect(i, n, W, gap)
      g.rect(x, 0, w, H)
    }
    g.fill()
    g.fillStyle = this.grad
    for (let i = 0; i < n; i++) {
      const h = Math.round(this.lv[i] * H)
      if (h <= 0) continue
      const [x, w] = miniBarRect(i, n, W, gap)
      g.fillRect(x, H - h, w, h)
    }
    g.fillStyle = pal.fg
    g.beginPath()
    for (let i = 0; i < n; i++) {
      if (this.pk[i] < 0.02) continue
      const [x, w] = miniBarRect(i, n, W, gap)
      const y = Math.min(H - capH, H - Math.round(this.pk[i] * H))
      g.rect(x, Math.max(0, y), w, capH)
    }
    g.fill()
  }
}

export class MirrorRenderer implements Renderer {
  private lv = new Float32Array(0)
  private pk = new Float32Array(0)
  private gen = -1
  private gradUp: CanvasGradient | null = null
  private gradDn: CanvasGradient | null = null
  private ghost = ''

  draw(f: Frame): void {
    const { g, grid, gap, pal, a } = f
    const { cols, rows, cw, ch, ox, oy } = grid
    if (this.lv.length !== cols) {
      this.lv = new Float32Array(cols)
      this.pk = new Float32Array(cols)
    }
    resample(a.bands, BANDS, this.lv, cols)
    resample(a.peaks, BANDS, this.pk, cols)
    const top = Math.max(1, rows >> 1)
    const bot = Math.max(1, rows - top)
    const mid = oy + top * ch
    if (this.gen !== f.gen || !this.gradUp) {
      this.gen = f.gen
      this.gradUp = barGradient(f, mid, mid - top * ch)
      this.gradDn = barGradient(f, mid, mid + bot * ch)
      this.ghost = rgbCss(pal.rgb.border, 0.4)
    }
    const bw = Math.max(1, cw - gap)

    g.fillStyle = this.ghost
    g.beginPath()
    for (let i = 0; i < cols; i++) {
      g.rect(ox + i * cw, mid - top * ch, bw, top * ch)
      g.rect(ox + i * cw, mid, bw, bot * ch)
    }
    g.fill()

    g.fillStyle = this.gradUp!
    for (let i = 0; i < cols; i++) {
      const h = barHeightPx(this.lv[i], top, ch)
      if (h > 0) g.fillRect(ox + i * cw, mid - h, bw, h)
    }
    g.globalAlpha = 0.55
    g.fillStyle = this.gradDn!
    for (let i = 0; i < cols; i++) {
      const h = barHeightPx(this.lv[i], bot, ch)
      if (h > 0) g.fillRect(ox + i * cw, mid, bw, h)
    }
    g.globalAlpha = 1
    clearRowGaps(g, f, ox, cols * cw, mid - top * ch, top, true)
    clearRowGaps(g, f, ox, cols * cw, mid, bot, false)

    const capH = Math.max(gap + 1, Math.round(ch * 0.22))
    g.fillStyle = pal.fg
    g.beginPath()
    for (let i = 0; i < cols; i++) {
      const p = this.pk[i]
      if (p < 0.02) continue
      g.rect(ox + i * cw, Math.max(oy, mid - Math.round(p * top * ch)), bw, capH)
    }
    g.fill()
  }
}

const FLAME_H = 256

/** Flame: heat per half-cell, driven by the bands with flicker, drawn through a cell-resolution ImageData. */
export class FlameRenderer implements Renderer {
  private readonly img = new CellImage()
  private readonly rng = new Rng()
  private lv = new Float32Array(0)
  private heat = new Float32Array(0)
  private lut: Uint32Array = new Uint32Array(FLAME_H)
  private gen = -1

  constructor() {
    this.rng.seed(0x9e3779b9)
  }

  draw(f: Frame): void {
    const { g, grid, pal, a } = f
    const { cols, rows, cw, ch, ox, oy } = grid
    const h2 = rows * 2
    if (this.img.ensure(cols, h2) || this.heat.length !== cols * h2) {
      this.heat = new Float32Array(cols * h2)
      this.lv = new Float32Array(cols)
    }
    if (this.gen !== f.gen) {
      this.gen = f.gen
      const r = pal.rgb
      const stops = [mixRgb(r.error, r.bg, 0.7), r.error, r.warn, r.fg]
      this.lut = gradientLut(stops, FLAME_H, (t) => Math.min(1, t * 3.5))
    }
    resample(a.bands, BANDS, this.lv, cols)
    const heat = this.heat
    const px = this.img.px32
    const lut = this.lut
    const rng = this.rng
    // Hotter on beats.
    const boost = 1 + f.pulse * 0.25
    for (let c = 0; c < cols; c++) {
      const barH = Math.min(1, this.lv[c] * 1.05) * h2
      for (let d = 0; d < h2; d++) {
        const idx = (h2 - 1 - d) * cols + c
        let target = 0
        if (d < barH) target = ((1 - d / barH) * 0.9 + 0.1) * 0.9 + (rng.next() - 0.5) * 0.3
        target = target < 0 ? 0 : target * boost
        const v = heat[idx] * 0.5 + target * 0.5
        heat[idx] = v
        const li = (v * (FLAME_H - 1)) | 0
        px[idx] = lut[li < 0 ? 0 : li > FLAME_H - 1 ? FLAME_H - 1 : li]
      }
    }
    this.img.blit(g, ox, oy, cols * cw, rows * ch)
  }
}
