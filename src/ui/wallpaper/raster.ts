// A tiny RGBA pixel buffer for procedural pixel art. Pure and canvas-free, so scenes can be tested in Node and drawn with one putImageData.

/** A colour as 0xRRGGBB. */
export type Rgb = number

export function hexToRgb(s: string): Rgb {
  return parseInt(s.replace('#', ''), 16) & 0xffffff
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const ar = (a >> 16) & 255
  const ag = (a >> 8) & 255
  const ab = a & 255
  const r = Math.round(ar + (((b >> 16) & 255) - ar) * t)
  const g = Math.round(ag + (((b >> 8) & 255) - ag) * t)
  const bl = Math.round(ab + ((b & 255) - ab) * t)
  return (r << 16) | (g << 8) | bl
}

/** A 32-bit hash of a position and a seed, 0..1. Independent of draw order, so dithered edges do not depend on the loop. */
export function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)) | 0
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** A small seeded generator (mulberry32). */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 4x4 ordered-dither thresholds, 0..1. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
export function bayer(x: number, y: number): number {
  return (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16
}

export class Raster {
  readonly data: Uint8ClampedArray<ArrayBuffer>

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * 4)
  }

  set(x: number, y: number, c: Rgb): void {
    x = Math.round(x)
    y = Math.round(y)
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const i = (y * this.w + x) * 4
    this.data[i] = c >> 16
    this.data[i + 1] = (c >> 8) & 255
    this.data[i + 2] = c & 255
    this.data[i + 3] = 255
  }

  get(x: number, y: number): Rgb {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0
    const i = (y * this.w + x) * 4
    return (this.data[i] << 16) | (this.data[i + 1] << 8) | this.data[i + 2]
  }

  rect(x: number, y: number, w: number, h: number, c: Rgb): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c)
  }

  /** Copy every pixel of `o` (same size). */
  copyFrom(o: Raster): void {
    this.data.set(o.data)
  }

  /** A filled disc. With `soft`, the outermost ring is dithered by position, which gives a fluffy edge. */
  disc(cx: number, cy: number, r: number, c: Rgb, soft = 0, seed = 0): void {
    const x0 = Math.floor(cx - r - 1)
    const x1 = Math.ceil(cx + r + 1)
    const y0 = Math.floor(cy - r - 1)
    const y1 = Math.ceil(cy + r + 1)
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy)
        if (d <= r - soft) this.set(x, y, c)
        else if (soft > 0 && d <= r + 0.5 && hash2(x, y, seed) < 0.55) this.set(x, y, c)
      }
    }
  }

  /** A line of round dots, `radius` px wide on each side. */
  line(x0: number, y0: number, x1: number, y1: number, radius: number, c: Rgb): void {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5))
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const x = x0 + (x1 - x0) * t
      const y = y0 + (y1 - y0) * t
      if (radius <= 0.6) this.set(x, y, c)
      else this.disc(x, y, radius, c)
    }
  }
}
