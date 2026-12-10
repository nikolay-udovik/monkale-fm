// Small drawing helpers shared by the wallpaper scenes: ordered-dither gradients and glows, polygons, ASCII sprites and a blit that
// skips transparent pixels. Pure and canvas-free, like Raster. Everything is deterministic: the same call draws the same pixels.
import { Raster, bayer, mixRgb, type Rgb } from '../raster'

export const BLACK = 0x000000
export const WHITE = 0xffffff

export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
export const clampN = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
export const mod = (v: number, m: number): number => ((v % m) + m) % m
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** Parse a colour written like 0xRRGGBB. Kept as a function so palettes read as hex strings. */
export function rgb(hex: string): Rgb {
  return parseInt(hex.replace('#', ''), 16) & 0xffffff
}

/** The perceived brightness of a colour, 0..1. */
export function lum(c: Rgb): number {
  return (0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)) / 255
}

/** Blend `c` over the pixel that is already at (x, y). */
export function blendPx(r: Raster, x: number, y: number, c: Rgb, a: number): void {
  if (a <= 0) return
  r.set(x, y, a >= 1 ? c : mixRgb(r.get(x, y), c, a))
}

/**
 * A vertical gradient over rows y0..y1-1 and columns x0..x1-1 made of `levels` flat bands. Between two bands the colour is dithered with
 * a 4x4 ordered pattern across the middle of the seam, so the bands stay calm and the seams soft (the same look as the sakura sky).
 */
export function skyGradient(r: Raster, x0: number, x1: number, y0: number, y1: number, stops: [number, Rgb][], levels: number): void {
  const cols: Rgb[] = []
  for (let i = 0; i < levels; i++) {
    const p = levels === 1 ? 0 : i / (levels - 1)
    let k = 1
    while (k < stops.length - 1 && stops[k][0] < p) k++
    const [p0, c0] = stops[k - 1]
    const [p1, c1] = stops[k]
    cols.push(mixRgb(c0, c1, clamp01((p - p0) / (p1 - p0 || 1))))
  }
  const span = Math.max(1, y1 - y0)
  for (let y = y0; y < y1; y++) {
    const level = ((y - y0) / span) * (levels - 1)
    const lo = Math.floor(level)
    const f = clamp01((level - lo - 0.2) / 0.6)
    for (let x = x0; x < x1; x++) r.set(x, y, cols[Math.min(levels - 1, lo + (f > bayer(x, y) ? 1 : 0))])
  }
}

/**
 * A soft glow: an ellipse where `c` is blended over what is already drawn, strongest in the middle. The strength is quantised to
 * `steps` levels and dithered (or, with `dither` off, cut into clean concentric bands), so it reads as pixel-art light and not as a
 * smooth gradient.
 */
export function glow(r: Raster, cx: number, cy: number, rx: number, ry: number, c: Rgb, strength: number, steps = 4, power = 1.6, dither = true): void {
  const x0 = Math.max(0, Math.floor(cx - rx))
  const x1 = Math.min(r.w - 1, Math.ceil(cx + rx))
  const y0 = Math.max(0, Math.floor(cy - ry))
  const y1 = Math.min(r.h - 1, Math.ceil(cy + ry))
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry)
      if (d >= 1) continue
      const v = Math.pow(1 - d, power) * strength * steps
      const lo = Math.floor(v)
      const lvl = dither ? lo + (v - lo > bayer(x, y) ? 1 : 0) : Math.floor(v + 0.35)
      if (lvl > 0) blendPx(r, x, y, c, Math.min(1, lvl / steps))
    }
  }
}

/** A filled ellipse. */
export function ellipse(r: Raster, cx: number, cy: number, rx: number, ry: number, c: Rgb): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx
      const dy = (y - cy) / ry
      if (dx * dx + dy * dy <= 1) r.set(x, y, c)
    }
  }
}

/** A filled polygon (even-odd scanline fill). Points are in pixels; pixel centres are sampled at +0.5. */
export function fillPoly(r: Raster, pts: readonly (readonly [number, number])[], c: Rgb | ((x: number, y: number) => Rgb)): void {
  let lo = Infinity
  let hi = -Infinity
  for (const p of pts) {
    lo = Math.min(lo, p[1])
    hi = Math.max(hi, p[1])
  }
  const col = typeof c === 'number' ? () => c : c
  for (let y = Math.max(0, Math.floor(lo)); y <= Math.min(r.h - 1, Math.ceil(hi)); y++) {
    const xs: number[] = []
    const sy = y + 0.5
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % pts.length]
      if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy)) xs.push(a[0] + ((sy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
    }
    xs.sort((p, q) => p - q)
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let x = Math.round(xs[i]); x < Math.round(xs[i + 1]); x++) r.set(x, y, col(x, y))
    }
  }
}

/** Draw an ASCII sprite. Each character maps to a colour in `pal`; any character that is not in `pal` is transparent. */
export function sprite(r: Raster, x: number, y: number, rows: readonly string[], pal: Readonly<Record<string, Rgb>>, flip = false): void {
  for (let j = 0; j < rows.length; j++) {
    const row = rows[j]
    for (let i = 0; i < row.length; i++) {
      const c = pal[row[flip ? row.length - 1 - i : i]]
      if (c !== undefined) r.set(x + i, y + j, c)
    }
  }
}

/** Copy the opaque pixels of `src` onto `dst` at (dx, dy). */
export function blit(dst: Raster, src: Raster, dx: number, dy: number): void {
  for (let y = 0; y < src.h; y++) {
    const ty = y + dy
    if (ty < 0 || ty >= dst.h) continue
    for (let x = 0; x < src.w; x++) {
      const tx = x + dx
      if (tx < 0 || tx >= dst.w) continue
      const i = (y * src.w + x) * 4
      if (src.data[i + 3] === 0) continue
      const o = (ty * dst.w + tx) * 4
      dst.data[o] = src.data[i]
      dst.data[o + 1] = src.data[i + 1]
      dst.data[o + 2] = src.data[i + 2]
      dst.data[o + 3] = 255
    }
  }
}

/** A line of 1 px: Bresenham, so it stays crisp (Raster.line is made of round dots). */
export function line1(r: Raster, x0: number, y0: number, x1: number, y1: number, c: Rgb): void {
  x0 = Math.round(x0)
  y0 = Math.round(y0)
  x1 = Math.round(x1)
  y1 = Math.round(y1)
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (let n = 0; n < 4096; n++) {
    r.set(x0, y0, c)
    if (x0 === x1 && y0 === y1) break
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x0 += sx
    }
    if (e2 <= dx) {
      err += dx
      y0 += sy
    }
  }
}
