// Pure frequency-response maths for the EQ tab curve: the same filter layout as the audio graph
// (low shelf, 8 peaking bands at Q 1.1, high shelf), so the curve is right without a live graph.
import { EQ_BANDS } from '../core/types'

const PEAK_Q = 1.1

interface Biquad {
  b0: number
  b1: number
  b2: number
  a0: number
  a1: number
  a2: number
}

/** RBJ cookbook coefficients; shelf slope S = 1 like Web Audio. */
function coefficients(type: 'lowshelf' | 'highshelf' | 'peaking', f0: number, gainDb: number, fs: number): Biquad {
  const A = Math.pow(10, gainDb / 40)
  const w0 = (2 * Math.PI * Math.min(f0, fs * 0.49)) / fs
  const cos = Math.cos(w0)
  const sin = Math.sin(w0)
  if (type === 'peaking') {
    const alpha = sin / (2 * PEAK_Q)
    return { b0: 1 + alpha * A, b1: -2 * cos, b2: 1 - alpha * A, a0: 1 + alpha / A, a1: -2 * cos, a2: 1 - alpha / A }
  }
  const alpha = (sin / 2) * Math.SQRT2
  const k = 2 * Math.sqrt(A) * alpha
  if (type === 'lowshelf') {
    return {
      b0: A * (A + 1 - (A - 1) * cos + k),
      b1: 2 * A * (A - 1 - (A + 1) * cos),
      b2: A * (A + 1 - (A - 1) * cos - k),
      a0: A + 1 + (A - 1) * cos + k,
      a1: -2 * (A - 1 + (A + 1) * cos),
      a2: A + 1 + (A - 1) * cos - k,
    }
  }
  return {
    b0: A * (A + 1 + (A - 1) * cos + k),
    b1: -2 * A * (A - 1 + (A + 1) * cos),
    b2: A * (A + 1 + (A - 1) * cos - k),
    a0: A + 1 - (A - 1) * cos + k,
    a1: 2 * (A - 1 - (A + 1) * cos),
    a2: A + 1 - (A - 1) * cos - k,
  }
}

function magnitude(c: Biquad, f: number, fs: number): number {
  const w = (2 * Math.PI * f) / fs
  const c1 = Math.cos(w)
  const s1 = Math.sin(w)
  const c2 = Math.cos(2 * w)
  const s2 = Math.sin(2 * w)
  const nr = c.b0 + c.b1 * c1 + c.b2 * c2
  const ni = -(c.b1 * s1 + c.b2 * s2)
  const dr = c.a0 + c.a1 * c1 + c.a2 * c2
  const di = -(c.a1 * s1 + c.a2 * s2)
  return Math.sqrt((nr * nr + ni * ni) / (dr * dr + di * di))
}

/** Frequencies, log-spaced from `lo` to `hi` Hz. */
export function logFreqs(n: number, lo = 20, hi = 20000): number[] {
  const out: number[] = []
  for (let i = 0; i < n; i++) out.push(lo * Math.pow(hi / lo, n === 1 ? 0 : i / (n - 1)))
  return out
}

/** Combined response in dB of the 10 bands (gains in dB per EQ_BANDS) plus preamp, at each frequency. */
export function curveDb(gains: readonly number[], preampDb: number, freqs: readonly number[], fs = 48000): number[] {
  const filters = EQ_BANDS.map((f, i) =>
    coefficients(i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking', f, gains[i] ?? 0, fs),
  )
  return freqs.map((f) => {
    let db = preampDb
    for (const c of filters) db += 20 * Math.log10(magnitude(c, f, fs))
    return db
  })
}

/**
 * Touch sliders: the gain (whole dB) under a finger. `y` is the distance from the top of the slider, `height` its
 * pixel height and `rows` its text rows (odd): row 0 is +range, the middle row 0 dB, the last row -range.
 */
export function gainAtY(y: number, height: number, rows: number, range = 12): number {
  if (!(height > 0) || rows < 2) return 0
  const row = (Math.min(Math.max(y, 0), height) / height) * rows - 0.5
  const g = range - ((2 * range) / (rows - 1)) * row
  return Math.round(Math.min(range, Math.max(-range, g)))
}
