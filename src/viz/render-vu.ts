// Mono VU meter: two segmented rows, RMS on top, held sample peak below.
import type { Frame, Renderer } from './types'
import { rgbCss } from './color'

export class VuRenderer implements Renderer {
  private gen = -1
  private grad: CanvasGradient | null = null
  private ghost = ''

  draw(f: Frame): void {
    const { g, grid, gap, pal, a } = f
    const { cols, rows, cw, ch, ox, oy } = grid
    if (this.gen !== f.gen || !this.grad) {
      this.gen = f.gen
      const gr = g.createLinearGradient(ox, 0, ox + cols * cw, 0)
      gr.addColorStop(0, pal.accent2)
      gr.addColorStop(0.65, pal.accent2)
      gr.addColorStop(0.82, pal.warn)
      gr.addColorStop(1, pal.error)
      this.grad = gr
      this.ghost = rgbCss(pal.rgb.border, 0.45)
    }
    const bw = Math.max(1, cw - gap)
    const bh = Math.max(1, ch - gap)
    const lit = Math.round(Math.min(1, a.vu) * cols)
    const peak = Math.min(cols - 1, Math.round(Math.min(1, a.vuPeak) * cols))
    const rowsUsed = Math.min(rows, 2)
    g.fillStyle = this.ghost
    g.beginPath()
    for (let r = 0; r < rowsUsed; r++) for (let c = 0; c < cols; c++) g.rect(ox + c * cw, oy + r * ch, bw, bh)
    g.fill()
    g.fillStyle = this.grad
    g.beginPath()
    for (let c = 0; c < lit; c++) g.rect(ox + c * cw, oy, bw, bh)
    if (rowsUsed > 1 && peak > 0) for (let c = 0; c <= peak; c++) g.rect(ox + c * cw, oy + ch, bw, bh)
    g.fill()
    if (a.vuPeak > 0.02) {
      g.fillStyle = pal.fg
      g.fillRect(ox + peak * cw, oy, bw, bh)
    }
  }
}
