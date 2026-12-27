// The flow field behind the liquid feedback Visualizers (vortex, mandala): an intensity image that each frame takes from the
// last one through a warp (zoom and turn that may vary with the distance from the middle), fades, and gets new strokes painted
// on top, then is coloured through a Theme gradient. Finer than the dot grid (3x6 samples per cell, user 2026-12-27: "even less
// pixel") and sampled bilinearly, so trails flow smoothly; still drawn on the cell grid, nearest-neighbour, no blur.
// Allocation happens only in `ensure` (on a resize or Theme change); a frame allocates nothing.
import { mixRgb, packAbgr, type Rgb } from './color'
import { CellImage } from './draw-kit'

export class Flow {
  w = 0
  h = 0
  a = new Float32Array(0)
  b = new Float32Array(0)
  /** Each sample's offset from the middle, divided by the half-size: -1..1 on the short side. Folded by `fold` when given. */
  dx = new Float32Array(0)
  dy = new Float32Array(0)
  /** Each sample's distance from the middle, 0 at the centre, 1 at the short side's edge. */
  r = new Float32Array(0)
  readonly img = new CellImage()

  /**
   * Size the field (`w` x `h` samples). `fold` maps an unfolded offset to the one sampled (a kaleidoscope folds every angle
   * into one wedge); it runs here once per size, never per frame. True when the buffers were made anew.
   */
  ensure(w: number, h: number, fold?: (x: number, y: number, out: Float32Array) => void): boolean {
    if (w === this.w && h === this.h) return false
    this.w = w
    this.h = h
    const n = w * h
    this.a = new Float32Array(n)
    this.b = new Float32Array(n)
    this.dx = new Float32Array(n)
    this.dy = new Float32Array(n)
    this.r = new Float32Array(n)
    this.img.ensure(w, h)
    const half = Math.min(w, h) / 2
    const tmp = new Float32Array(2)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        let ux = (x - (w - 1) / 2) / half
        let uy = (y - (h - 1) / 2) / half
        if (fold) {
          fold(ux, uy, tmp)
          ux = tmp[0]
          uy = tmp[1]
        }
        this.dx[i] = ux
        this.dy[i] = uy
        this.r[i] = Math.sqrt(ux * ux + uy * uy)
      }
    }
    return true
  }

  /**
   * One step: every sample takes the old value from where the flow came from and fades by `decay`. The source point is the
   * sample's offset scaled by `zoom + zoomR * r` (below 1 the picture grows outwards) and turned by `turn + turnR * (1 - r)`
   * radians (a swirl when `turnR` is set). The turn per frame is small, so cos and sin are taken to second order: no trig per
   * sample. Bilinear sampling keeps slow flows smooth.
   */
  step(zoom: number, zoomR: number, turn: number, turnR: number, decay: number): void {
    const { w, h, a: src, b: dst, dx, dy, r } = this
    const half = Math.min(w, h) / 2
    const cx = (w - 1) / 2
    const cy = (h - 1) / 2
    const n = w * h
    for (let i = 0; i < n; i++) {
      const ri = r[i]
      const z = (zoom + zoomR * ri) * half
      const t = turn + turnR * (1 - ri)
      const c = 1 - t * t * 0.5
      const s = t
      const fx = cx + (dx[i] * c - dy[i] * s) * z
      const fy = cy + (dx[i] * s + dy[i] * c) * z
      const x0 = fx | 0
      const y0 = fy | 0
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) {
        dst[i] = 0
        continue
      }
      const ax = fx - x0
      const ay = fy - y0
      const k = y0 * w + x0
      const top = src[k] + (src[k + 1] - src[k]) * ax
      const bot = src[k + w] + (src[k + w + 1] - src[k + w]) * ax
      dst[i] = (top + (bot - top) * ay) * decay
    }
    this.a = dst
    this.b = src
  }

  /** Paint a soft dot at (x, y) in samples: the brighter value wins, with a half-strength ring around it. */
  plot(x: number, y: number, v: number): void {
    const { w, h, a } = this
    const xi = x | 0
    const yi = y | 0
    if (xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) return
    const i = yi * w + xi
    if (a[i] < v) a[i] = v
    const v2 = v * 0.5
    if (a[i - 1] < v2) a[i - 1] = v2
    if (a[i + 1] < v2) a[i + 1] = v2
    if (a[i - w] < v2) a[i - w] = v2
    if (a[i + w] < v2) a[i + w] = v2
  }

  /** A line of soft dots from (x0, y0) to (x1, y1), about one per sample. */
  line(x0: number, y0: number, x1: number, y1: number, v: number): void {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
    for (let k = 0; k <= steps; k++) this.plot(x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps, v)
  }

  /**
   * Colour the field and draw it over the grid. `table` holds `levels` rows of `hues` colours: the intensity picks the row
   * (how bright), and the hue walks round the Theme's colours, offset by the intensity and by `shift` (colour cycling).
   */
  draw(g: CanvasRenderingContext2D, table: Uint32Array, levels: number, hues: number, shift: number, x: number, y: number, dw: number, dh: number): void {
    const px = this.img.px32
    const a = this.a
    const top = levels - 1
    const off = ((Math.floor(shift) % hues) + hues) % hues
    for (let i = 0; i < this.w * this.h; i++) {
      let lv = (a[i] * top) | 0
      if (lv > top) lv = top
      px[i] = table[lv * hues + ((lv + off) % hues)]
    }
    this.img.blit(g, x, y, dw, dh)
  }
}

/**
 * The colour table for `Flow.draw`: row L (0..levels-1) is the hue ring (`ring`, the Theme's colours in a loop) mixed toward
 * `bg` as the intensity falls, so dark samples stay the background and bright ones glow in the cycling colour.
 */
export function flowTable(bg: Rgb, ring: readonly Rgb[], levels: number, hues: number): Uint32Array {
  const out = new Uint32Array(levels * hues)
  for (let L = 0; L < levels; L++) {
    const t = L / (levels - 1)
    for (let h = 0; h < hues; h++) {
      const p = (h / hues) * ring.length
      const i = Math.floor(p)
      const c = mixRgb(ring[i % ring.length]!, ring[(i + 1) % ring.length]!, p - i)
      // Brightness rises steeply: the trails stay readable, the background stays dark.
      out[L * hues + h] = packAbgr(mixRgb(bg, c, Math.min(1, t * 1.4)))
    }
  }
  return out
}
