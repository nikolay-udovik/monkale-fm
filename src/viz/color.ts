// Colour helpers for the Visualizers. Pure; palettes arrive as hex strings.

export type Rgb = [number, number, number]

const FALLBACK: Rgb = [230, 0, 122]

export function parseColor(s: string): Rgb {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim())
  if (!m) return [FALLBACK[0], FALLBACK[1], FALLBACK[2]]
  let h = m[1]
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]
  const n = parseInt(h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t < 0 ? 0 : t > 1 ? 1 : t
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

/** Sample a multi-stop gradient at 0..1. */
export function sampleStops(stops: readonly Rgb[], t: number): Rgb {
  if (stops.length === 0) return [0, 0, 0]
  if (t <= 0 || stops.length === 1) return stops[0]
  if (t >= 1) return stops[stops.length - 1]
  const x = t * (stops.length - 1)
  const i = Math.floor(x)
  return mixRgb(stops[i], stops[i + 1], x - i)
}

export function rgbCss(c: Rgb, alpha = 1): string {
  const r = Math.round(c[0])
  const g = Math.round(c[1])
  const b = Math.round(c[2])
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`
}

/** Pack to the ImageData byte order of a little-endian Uint32Array view (ABGR). */
export function packAbgr(c: Rgb, alpha = 1): number {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
  return (
    ((a << 24) | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0])) >>> 0
  )
}

/** Build an n-entry packed colour table. `alphaFn` maps 0..1 to alpha 0..1 (default opaque). */
export function gradientLut(stops: readonly Rgb[], n: number, alphaFn?: (t: number) => number) {
  const out = new Uint32Array(n)
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0
    out[i] = packAbgr(sampleStops(stops, t), alphaFn ? alphaFn(t) : 1)
  }
  return out
}

/** Build an n-entry CSS colour table. */
export function cssLut(stops: readonly Rgb[], n: number): string[] {
  const out: string[] = new Array(n)
  for (let i = 0; i < n; i++) out[i] = rgbCss(sampleStops(stops, n > 1 ? i / (n - 1) : 0))
  return out
}
