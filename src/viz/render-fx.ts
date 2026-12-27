// Effect Visualizers: laser, plasma (lightning is its own mode, lightning.viz.ts).
import { BANDS, resample } from './analysis'
import { snap } from './cells'
import { gradientLut, mixRgb } from './color'
import { CellImage } from './draw-kit'
import type { Frame, Renderer } from './types'

/** Laser: a beam sweeps the pane, bent by the waveform. One flat crisp line: no glow or bloom. */
export class LaserRenderer implements Renderer {
  private phase = 0
  private ys = new Float32Array(0)
  private gain = 1

  draw(f: Frame): void {
    const { g, grid, pal, a, px, dt } = f
    const { cols, rows, cw, ch, ox, oy } = grid
    if (this.ys.length !== cols) this.ys = new Float32Array(cols)
    const gh = rows * ch
    this.phase += dt * 3.6
    const want = Math.min(3, Math.max(1, 0.85 / Math.max(0.12, a.waveAmp)))
    this.gain += (want - this.gain) * 0.1
    const center = oy + (gh / 2) * (1 + 0.78 * Math.sin(this.phase * 0.5))
    const dh = ch / 4
    const len = a.waveLen
    for (let i = 0; i < cols; i++) {
      const v = len > 0 ? a.wave[a.waveStart + Math.floor((i * len) / cols)] : 0
      let y = center + v * this.gain * gh * 0.3
      y = oy + snap(y - oy, dh)
      this.ys[i] = y < oy ? oy : y > oy + gh ? oy + gh : y
    }
    const lw = Math.max(1, Math.round(px))
    g.lineJoin = 'miter'
    g.lineCap = 'butt'
    g.lineWidth = lw * 2
    g.strokeStyle = f.pulse > 0.3 ? pal.fg : pal.accent2 // a beat flips the colour, flat on or off
    g.beginPath()
    g.moveTo(ox + cw / 2, this.ys[0])
    for (let i = 1; i < cols; i++) g.lineTo(ox + i * cw + cw / 2, this.ys[i])
    g.stroke()
  }
}

const PLASMA_LUT = 256

/** Plasma: sine interference at half-cell resolution in a reused ImageData, scaled up unsmoothed. */
export class PlasmaRenderer implements Renderer {
  private readonly img = new CellImage()
  private lut: Uint32Array = new Uint32Array(PLASMA_LUT)
  private gen = -1
  private t = 0
  private s1 = 4
  private s2 = 5
  private s3 = 6
  private s4 = 3
  private bl = new Float32Array(4)

  draw(f: Frame): void {
    const { g, grid, pal, a, dt } = f
    const { cols, rows, cw, ch, ox, oy } = grid
    const h2 = rows * 2
    this.img.ensure(cols, h2)
    if (this.gen !== f.gen) {
      this.gen = f.gen
      const r = pal.rgb
      this.lut = gradientLut([mixRgb(r.bg, r.accent, 0.12), mixRgb(r.bg, r.accent, 0.55), r.accent, r.warn, r.fg], PLASMA_LUT)
    }
    resample(a.bands, BANDS, this.bl, 4)
    const energy = a.energy
    this.t += dt * 2.1 * (1 + energy * 0.8)
    // Band energy bends the pattern scales (smoothed so it does not jitter).
    this.s1 += (4 + 3 * this.bl[0] - this.s1) * 0.15
    this.s2 += (5 + 3 * this.bl[1] - this.s2) * 0.15
    this.s3 += (6 + 3 * this.bl[2] - this.s3) * 0.15
    this.s4 += (3 + 4 * this.bl[3] - this.s4) * 0.15
    const t = this.t
    const i1 = 1 / this.s1
    const i2 = 1 / this.s2
    const i3 = 1 / this.s3
    const i4 = 1 / this.s4
    const bright = 0.4 + 0.45 * Math.min(1, energy * 1.6) + f.pulse * 0.15
    const px = this.img.px32
    const lut = this.lut
    const t07 = t * 0.7
    const t13 = t * 1.3
    const t05 = t * 0.5
    for (let r = 0; r < h2; r++) {
      const y = r
      const sy = Math.sin(y * i2 + t07)
      const row = r * cols
      for (let c = 0; c < cols; c++) {
        const v =
          Math.sin(c * i1 + t) + sy + Math.sin((c + y) * i3 + t13) + Math.sin(Math.sqrt(c * c + y * y) * i4 + t05)
        let idx = (((v + 4) / 8) * bright * (PLASMA_LUT - 1)) | 0
        idx = idx < 0 ? 0 : idx > PLASMA_LUT - 1 ? PLASMA_LUT - 1 : idx
        px[row + c] = lut[idx]
      }
    }
    this.img.blit(g, ox, oy, cols * cw, rows * ch)
  }
}

