// Loads a cover for pixelating: a CORS-readable image, centre-cropped and averaged to the grid. DOM only here, the maths is in pixel.ts.
// Covers from iTunes, Cover Art Archive and Wikipedia send CORS headers; most Station favicons do not. When the image
// will not load with `crossOrigin=anonymous` (CORS error, CSP block, network error), the canvas is tainted, or nothing
// answers within LOAD_TIMEOUT_MS, the result is `null` and the caller draws seeded art.
import { areaAverage } from './pixel'

const MAX_ENTRIES = 80
/** A load that has not settled by then counts as failed. */
export const LOAD_TIMEOUT_MS = 3000
/** Pre-scale very large pictures so reading them back stays cheap. */
const READ_SIDE = 320

/** url|grid -> the averaged grid (RGBA), or null when the picture cannot be read. */
const done = new Map<string, Uint8ClampedArray | null>()
const pending = new Map<string, Promise<Uint8ClampedArray | null>>()

const keyOf = (url: string, grid: number) => `${url}|${grid}`

/** The cached grid: undefined = not loaded yet, null = cannot be pixelated, else the grid. */
export function peekGrid(url: string, grid: number): Uint8ClampedArray | null | undefined {
  return done.get(keyOf(url, grid))
}

function remember(key: string, v: Uint8ClampedArray | null): void {
  if (done.size >= MAX_ENTRIES) done.delete(done.keys().next().value as string)
  done.set(key, v)
}

function read(img: HTMLImageElement, grid: number, bg: readonly [number, number, number]): Uint8ClampedArray | null {
  const w = img.naturalWidth
  const h = img.naturalHeight
  if (!w || !h) return null
  const side = Math.min(w, h)
  const to = Math.min(side, READ_SIDE)
  const cv = document.createElement('canvas')
  cv.width = to
  cv.height = to
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, to, to)
  const px = ctx.getImageData(0, 0, to, to) // throws SecurityError when the canvas is tainted
  return areaAverage({ data: px.data, width: to, height: to }, grid, bg)
}

/** Load and average a cover; resolves null (never rejects) when it cannot be read. Each url+grid loads once. */
export function loadGrid(url: string, grid: number, bg: readonly [number, number, number] = [0, 0, 0]): Promise<Uint8ClampedArray | null> {
  const key = keyOf(url, grid)
  const have = done.get(key)
  if (have !== undefined) return Promise.resolve(have)
  const run = pending.get(key)
  if (run) return run
  const p = new Promise<Uint8ClampedArray | null>((resolve) => {
    const img = new Image()
    let settled = false
    const finish = (v: Uint8ClampedArray | null, cache = true) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      img.onload = img.onerror = null
      pending.delete(key)
      // a timeout is not remembered: the picture may only be slow, and a later render may try again
      if (cache) remember(key, v)
      resolve(v)
    }
    const timer = setTimeout(() => {
      img.src = '' // stop the request
      finish(null, false)
    }, LOAD_TIMEOUT_MS)
    img.onload = () => {
      try {
        finish(read(img, grid, bg))
      } catch {
        finish(null)
      }
    }
    img.onerror = () => finish(null)
    img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'
    img.decoding = 'async'
    img.src = url
  })
  pending.set(key, p)
  return p
}

export function clearGridCache(): void {
  done.clear()
}
