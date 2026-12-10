// Pixel-art covers. Pure: RGBA arrays in, RGBA arrays out, no DOM. Spec §10 and §18.
// Pipeline: area-average the picture down to a small square grid (32 to 80 cells a side by size), stretch the contrast,
// sharpen a little on the large grids so faces and logos read, pull a 16 or 24-colour palette out of the picture itself
// (median cut, then a few k-means passes), nudge that palette a little toward the Theme, and map every cell to its
// nearest palette colour with a very light Bayer 2x2 dither. Fully deterministic.
import { hexToRgb } from '../themes/palette'

export type RGB = readonly [number, number, number]

export interface PixelSource {
  data: Uint8ClampedArray | Uint8Array | number[]
  width: number
  height: number
}

/** A finished square pixel image. */
export interface PixelArt {
  size: number
  /** size * size * 4 bytes, opaque. */
  rgba: Uint8ClampedArray
  /** The palette actually used, dark to light. */
  palette: RGB[]
}

export type CoverSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

/** Grid cells per side: xs 32 (the player bar stays chunky), sm 40, md 64, lg and xl 80. */
export function gridFor(size: CoverSize): number {
  return size === 'xs' ? 32 : size === 'sm' ? 40 : size === 'md' ? 64 : 80
}

/** Palette colours for the compact grids (xs, sm). */
export const PALETTE_SIZE = 16
/** Palette colours for the detailed grids (md, lg, xl: 64 cells a side and up). */
export const PALETTE_SIZE_DETAIL = 24
/** From this many cells a side the picture gets the larger palette and the light sharpen. */
export const DETAIL_GRID = 64

/** 16 colours up to 63 cells a side, 24 from 64. */
export function paletteSizeFor(grid: number): number {
  return grid >= DETAIL_GRID ? PALETTE_SIZE_DETAIL : PALETTE_SIZE
}
/** The most a palette colour may move toward the nearest Theme colour. */
export const THEME_NUDGE = 0.12
/** Bayer amplitude in colour units (0..255). Small on purpose: it only shows where two palette colours meet. */
export const DITHER_AMPLITUDE = 14

export interface ThemeColors {
  bg: string
  fg: string
  accent: string
}

const BAYER2 = [
  [0, 2],
  [3, 1],
] as const

const clamp = (v: number, lo = 0, hi = 255) => (v < lo ? lo : v > hi ? hi : v)

/** Perceptual-ish distance: green counts most. */
function dist(a: RGB, b: RGB): number {
  const dr = a[0] - b[0]
  const dg = a[1] - b[1]
  const db = a[2] - b[2]
  return 3 * dr * dr + 4 * dg * dg + 2 * db * db
}

export function luma(c: RGB): number {
  return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]
}

/**
 * Centre-crop the source to a square and average it into `grid` x `grid` cells by exact area coverage (not point
 * sampling), compositing translucent pixels over `bg`. Returns opaque RGBA.
 */
export function areaAverage(src: PixelSource, grid: number, bg: RGB = [0, 0, 0]): Uint8ClampedArray {
  const { width: w, height: h, data } = src
  const out = new Uint8ClampedArray(grid * grid * 4)
  if (w <= 0 || h <= 0 || grid <= 0) return out
  const side = Math.min(w, h)
  const ox = (w - side) / 2
  const oy = (h - side) / 2
  const step = side / grid
  for (let gy = 0; gy < grid; gy++) {
    const y0 = oy + gy * step
    const y1 = y0 + step
    for (let gx = 0; gx < grid; gx++) {
      const x0 = ox + gx * step
      const x1 = x0 + step
      let r = 0
      let g = 0
      let b = 0
      let wt = 0
      for (let sy = Math.floor(y0); sy < Math.ceil(y1) && sy < h; sy++) {
        const wy = Math.min(y1, sy + 1) - Math.max(y0, sy)
        if (wy <= 0) continue
        for (let sx = Math.floor(x0); sx < Math.ceil(x1) && sx < w; sx++) {
          const wx = Math.min(x1, sx + 1) - Math.max(x0, sx)
          if (wx <= 0) continue
          const i = (sy * w + sx) * 4
          const a = (data[i + 3] ?? 255) / 255
          const k = wx * wy
          r += ((data[i] ?? 0) * a + bg[0] * (1 - a)) * k
          g += ((data[i + 1] ?? 0) * a + bg[1] * (1 - a)) * k
          b += ((data[i + 2] ?? 0) * a + bg[2] * (1 - a)) * k
          wt += k
        }
      }
      const o = (gy * grid + gx) * 4
      if (wt > 0) {
        out[o] = Math.round(r / wt)
        out[o + 1] = Math.round(g / wt)
        out[o + 2] = Math.round(b / wt)
      }
      out[o + 3] = 255
    }
  }
  return out
}

/**
 * A contrast stretch on luminance: the 1st to 99th percentile is spread toward 0..255, blended at `strength`.
 * The span never counts as narrower than 110, so a deliberately dark or pale cover stays dark or pale.
 */
export function stretchContrast(rgba: Uint8ClampedArray, strength = 0.7): void {
  const n = rgba.length >> 2
  if (n === 0) return
  const ys = new Float32Array(n)
  for (let i = 0; i < n; i++) ys[i] = luma([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]])
  const sorted = Float32Array.from(ys).sort()
  let lo = sorted[Math.floor((n - 1) * 0.01)]
  let hi = sorted[Math.ceil((n - 1) * 0.99)]
  if (hi - lo < 110) {
    const mid = (hi + lo) / 2
    lo = mid - 55
    hi = mid + 55
  }
  const span = hi - lo
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const v = rgba[i * 4 + c]
      const stretched = clamp(((v - lo) * 255) / span)
      rgba[i * 4 + c] = Math.round(v + (stretched - v) * strength)
    }
  }
}

/**
 * Unsharp mask (3x3 box blur) on all three channels, in place. On 64+ cell grids the area average softens edges that
 * make a face or a logo recognisable; a little of the lost detail is put back. `amount` 0 leaves the grid alone.
 */
export function sharpen(rgba: Uint8ClampedArray, grid: number, amount = 0.45): void {
  if (amount <= 0 || grid < 3) return
  const src = Uint8ClampedArray.from(rgba)
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy < 0 ? 0 : y + dy >= grid ? grid - 1 : y + dy
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx < 0 ? 0 : x + dx >= grid ? grid - 1 : x + dx
            sum += src[(yy * grid + xx) * 4 + c]
          }
        }
        const i = (y * grid + x) * 4 + c
        rgba[i] = clamp(Math.round(src[i] + (src[i] - sum / 9) * amount))
      }
    }
  }
}

interface Bin {
  c: RGB
  n: number
}

/** Count-weighted mean of a set of bins. */
function mean(bins: readonly Bin[]): RGB {
  let r = 0
  let g = 0
  let b = 0
  let t = 0
  for (const x of bins) {
    r += x.c[0] * x.n
    g += x.c[1] * x.n
    b += x.c[2] * x.n
    t += x.n
  }
  return t ? [r / t, g / t, b / t] : [0, 0, 0]
}

function boxError(bins: readonly Bin[]): number {
  const m = mean(bins)
  let e = 0
  for (const x of bins) e += x.n * dist(x.c, m)
  return e
}

/**
 * Up to `n` distinct colours that stand for the picture: median cut on the colour histogram (splitting the box with
 * the most error at its weighted median), then three k-means passes to settle the centres. Deterministic.
 */
export function extractPalette(rgba: Uint8ClampedArray | Uint8Array | number[], n = PALETTE_SIZE): RGB[] {
  const hist = new Map<number, number>()
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const k = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]
    hist.set(k, (hist.get(k) ?? 0) + 1)
  }
  const bins: Bin[] = [...hist.entries()].map(([k, c]) => ({ c: [(k >> 16) & 255, (k >> 8) & 255, k & 255] as RGB, n: c }))
  if (bins.length === 0) return []
  let boxes: Bin[][] = [bins]
  while (boxes.length < n) {
    let pick = -1
    let best = 0
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].length < 2) continue
      const e = boxError(boxes[i])
      if (e > best) {
        best = e
        pick = i
      }
    }
    if (pick < 0) break
    const box = boxes[pick]
    // split along the channel with the greatest weighted spread
    const lo = [255, 255, 255]
    const hi = [0, 0, 0]
    for (const x of box) {
      for (let c = 0; c < 3; c++) {
        if (x.c[c] < lo[c]) lo[c] = x.c[c]
        if (x.c[c] > hi[c]) hi[c] = x.c[c]
      }
    }
    const wts = [3, 4, 2]
    let ch = 0
    for (let c = 1; c < 3; c++) if ((hi[c] - lo[c]) * wts[c] > (hi[ch] - lo[ch]) * wts[ch]) ch = c
    const sorted = [...box].sort((a, b) => a.c[ch] - b.c[ch] || a.c[0] - b.c[0] || a.c[1] - b.c[1] || a.c[2] - b.c[2])
    const total = sorted.reduce((s, x) => s + x.n, 0)
    let acc = 0
    let cut = 1
    for (let i = 0; i < sorted.length - 1; i++) {
      acc += sorted[i].n
      cut = i + 1
      if (acc >= total / 2) break
    }
    boxes = [...boxes.slice(0, pick), sorted.slice(0, cut), sorted.slice(cut), ...boxes.slice(pick + 1)]
  }
  let centres: RGB[] = boxes.map(mean)
  for (let pass = 0; pass < 3; pass++) {
    const groups: Bin[][] = centres.map(() => [])
    for (const x of bins) {
      let bi = 0
      let bd = Infinity
      for (let i = 0; i < centres.length; i++) {
        const d = dist(x.c, centres[i])
        if (d < bd) {
          bd = d
          bi = i
        }
      }
      groups[bi].push(x)
    }
    centres = centres.map((c, i) => (groups[i].length ? mean(groups[i]) : c))
  }
  const seen = new Set<number>()
  const out: RGB[] = []
  for (const c of centres) {
    const r = [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])] as const
    const k = (r[0] << 16) | (r[1] << 8) | r[2]
    if (!seen.has(k)) {
      seen.add(k)
      out.push(r)
    }
  }
  return out.sort((a, b) => luma(a) - luma(b) || a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
}

/** Move each palette colour a little (default 12%, never above 15%) toward the nearest of the anchors. */
export function nudgePalette(pal: readonly RGB[], anchors: readonly RGB[], amount = THEME_NUDGE): RGB[] {
  const t = Math.min(0.15, Math.max(0, amount))
  if (!anchors.length) return pal.map((c) => [...c] as unknown as RGB)
  return pal.map((c) => {
    let near = anchors[0]
    let bd = Infinity
    for (const a of anchors) {
      const d = dist(c, a)
      if (d < bd) {
        bd = d
        near = a
      }
    }
    return [Math.round(c[0] + (near[0] - c[0]) * t), Math.round(c[1] + (near[1] - c[1]) * t), Math.round(c[2] + (near[2] - c[2]) * t)] as RGB
  })
}

/** Map every cell to its nearest palette colour, after a faint Bayer 2x2 offset. Returns opaque RGBA. */
export function quantise(rgba: Uint8ClampedArray, grid: number, pal: readonly RGB[], amplitude = DITHER_AMPLITUDE): Uint8ClampedArray {
  const out = new Uint8ClampedArray(grid * grid * 4)
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const i = (y * grid + x) * 4
      const t = ((BAYER2[y & 1][x & 1] + 0.5) / 4 - 0.5) * amplitude
      const px: RGB = [clamp(rgba[i] + t), clamp(rgba[i + 1] + t), clamp(rgba[i + 2] + t)]
      let best = pal[0]
      let bd = Infinity
      for (const c of pal) {
        const d = dist(px, c)
        if (d < bd) {
          bd = d
          best = c
        }
      }
      out[i] = best[0]
      out[i + 1] = best[1]
      out[i + 2] = best[2]
      out[i + 3] = 255
    }
  }
  return out
}

/** The whole pipeline from an already-downsampled grid. */
export function pixelate(grid: Uint8ClampedArray, size: number, theme: ThemeColors): PixelArt {
  const work = new Uint8ClampedArray(grid)
  stretchContrast(work)
  if (size >= DETAIL_GRID) sharpen(work, size)
  const base = extractPalette(work, paletteSizeFor(size))
  const palette = nudgePalette(base, [hexToRgb(theme.bg), hexToRgb(theme.fg), hexToRgb(theme.accent)])
  return { size, rgba: quantise(work, size, palette), palette: [...palette].sort((a, b) => luma(a) - luma(b)) }
}

/** From a full-size picture: area-average to the grid, then {@link pixelate}. */
export function pixelateImage(src: PixelSource, size: number, theme: ThemeColors): PixelArt {
  return pixelate(areaAverage(src, size, hexToRgb(theme.bg)), size, theme)
}

// ---- caches ----

const CACHE_MAX = 60
const artCache = new Map<string, PixelArt>()

/** Pixelated result per image URL, grid size and Theme colours. The picture's grid is `raw`, from {@link areaAverage}. */
export function pixelateCached(url: string, size: number, raw: Uint8ClampedArray, theme: ThemeColors): PixelArt {
  const key = `${url}|${size}|${theme.bg}${theme.fg}${theme.accent}`
  const hit = artCache.get(key)
  if (hit) {
    artCache.delete(key)
    artCache.set(key, hit)
    return hit
  }
  const art = pixelate(raw, size, theme)
  if (artCache.size >= CACHE_MAX) artCache.delete(artCache.keys().next().value as string)
  artCache.set(key, art)
  return art
}

export function clearPixelCache(): void {
  artCache.clear()
}
