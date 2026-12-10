// Shared drawing helpers for the renderers.
import type { Frame } from './types'

/** Tiny xorshift32 PRNG: allocation-free, seedable. */
export class Rng {
  private s = 2463534242
  seed(v: number): void {
    this.s = (v >>> 0) || 2463534242
  }
  /** 0..1 */
  next(): number {
    let x = this.s
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    this.s = x
    return x / 4294967296
  }
}

/** A small offscreen image at cell resolution, scaled up without smoothing. */
export class CellImage {
  readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private img: ImageData
  px32: Uint32Array
  w = 0
  h = 0

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = 1
    this.canvas.height = 1
    this.ctx = this.canvas.getContext('2d')!
    this.img = this.ctx.createImageData(1, 1)
    this.px32 = new Uint32Array(this.img.data.buffer)
  }

  ensure(w: number, h: number): boolean {
    if (w === this.w && h === this.h) return false
    this.w = w
    this.h = h
    this.canvas.width = w
    this.canvas.height = h
    this.img = this.ctx.createImageData(w, h)
    this.px32 = new Uint32Array(this.img.data.buffer)
    return true
  }

  blit(g: CanvasRenderingContext2D, x: number, y: number, dw: number, dh: number): void {
    this.ctx.putImageData(this.img, 0, 0)
    g.imageSmoothingEnabled = false
    g.drawImage(this.canvas, 0, 0, this.w, this.h, x, y, dw, dh)
  }
}

/** Clear the 1-gap strips that turn solid columns into stacked segments. `top` edges of cells k = from..to-1 below `baseY`. */
export function clearRowGaps(g: CanvasRenderingContext2D, f: Frame, x: number, w: number, topY: number, rows: number, up: boolean): void {
  const { ch } = f.grid
  const gap = f.gap
  for (let k = 0; k < rows; k++) {
    // Up: cell k occupies [topY + (rows-k-1)*ch ...]; gap sits at its top edge. Down: cell k top edge = topY + k*ch.
    const y = up ? topY + (rows - k - 1) * ch : topY + k * ch
    g.clearRect(x, y, w, gap)
  }
}

/** Beat flash: a plain 1 px frame around the grid while the beat pulse is up. Flat on or off: no fade, no glow. */
export function drawBeatFrame(f: Pick<Frame, 'g' | 'px' | 'W' | 'H' | 'pal' | 'pulse'>): void {
  if (f.pulse < 0.3) return
  const g = f.g
  const lw = Math.max(1, Math.round(f.px))
  g.strokeStyle = f.pal.accent
  g.lineWidth = lw
  g.strokeRect(lw / 2, lw / 2, f.W - lw, f.H - lw)
}
