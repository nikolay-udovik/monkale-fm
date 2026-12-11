// "digital-rain": an original pixel-art scene for the Matrix Theme. Columns of glyphs fall down a near-black screen: each falling
// column has a bright head and a trail that fades through the Theme's greens back into the background, and a dim, still field of
// glyphs sits behind them like an old phosphor screen. The glyphs are this file's own 3x5 pixel font (digits and simple symbols):
// no lettering from any film or font. Colours come from the Theme (bg, accent, accent2, fg), so it works for any palette.
// Motion is a pure function of t, like the other scenes: drop positions and glyph changes come from t alone, and glyphs change in
// steps (never eased). t = 0 is the still frame, which reduced motion shows. The columns live in preallocated typed
// arrays and the colour ramp is built once: drawing a frame allocates nothing.
import { Raster, bayer, hash2, makeRng, mixRgb as mx, type Rgb } from '../raster'
import { WHITE, rgb } from './kit'
import { defineScene } from './types'

/** One glyph cell: 3x5 pixels plus a 1 px gap to the right and below. */
export const CELL_W = 4
export const CELL_H = 6

/** The glyphs, 3x5, one row per string ('#' lit). Digits and a few plain symbols. */
const FONT: readonly (readonly string[])[] = [
  ['###', '#.#', '#.#', '#.#', '###'], // 0
  ['.#.', '##.', '.#.', '.#.', '###'], // 1
  ['##.', '..#', '.#.', '#..', '###'], // 2
  ['##.', '..#', '.#.', '..#', '##.'], // 3
  ['#.#', '#.#', '###', '..#', '..#'], // 4
  ['###', '#..', '##.', '..#', '##.'], // 5
  ['.##', '#..', '###', '#.#', '###'], // 6
  ['###', '..#', '.#.', '.#.', '.#.'], // 7
  ['###', '#.#', '.#.', '#.#', '###'], // 8
  ['###', '#.#', '###', '..#', '##.'], // 9
  ['#.#', '.#.', '#.#', '.#.', '#.#'], // lattice
  ['###', '..#', '.##', '..#', '..#'], // hook
  ['#..', '###', '#..', '#..', '.##'], // step
  ['.#.', '###', '.#.', '.#.', '.#.'], // cross
  ['###', '.#.', '.#.', '.#.', '#..'], // bend
  ['#.#', '###', '#.#', '#.#', '#.#'], // gate
  ['..#', '.##', '#.#', '..#', '..#'], // flag
  ['###', '#..', '###', '#..', '#..'], // fork
]

/** The font as bit masks (bit 0 is the top-left pixel, row by row), so drawing a glyph needs no string work. */
const MASKS: Uint16Array = (() => {
  const out = new Uint16Array(FONT.length)
  FONT.forEach((g, i) => {
    let m = 0
    for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (g[y]![x] === '#') m |= 1 << (y * 3 + x)
    out[i] = m
  })
  return out
})()

/** Fade steps from the head of a trail to the background. */
export const RAMP = 18

/** Draw glyph `gi` with its top-left at (x, y). */
function glyph(r: Raster, x: number, y: number, gi: number, c: Rgb): void {
  const m = MASKS[gi % MASKS.length]!
  for (let k = 0; k < 15; k++) if (m & (1 << k)) r.set(x + (k % 3), y + ((k / 3) | 0), c)
}

const wrap = (v: number, m: number): number => v - Math.floor(v / m) * m

export default defineScene({
  id: 'digital-rain',
  label: 'digital rain',
  create({ w, h, seed, tokens }) {
    const rng = makeRng(seed ^ 0x5eed)
    const BG = rgb(tokens.bg)
    const ACC = rgb(tokens.accent)
    const ACC2 = rgb(tokens.accent2)
    const FG = rgb(tokens.fg)
    const cols = Math.max(1, Math.ceil(w / CELL_W))
    const rows = Math.max(1, Math.ceil(h / CELL_H))

    // ---------- the still picture: a dark screen with a faint vertical falloff and a dim glyph field ----------
    const base = new Raster(w, h)
    const top = mx(BG, ACC, 0.1)
    const mid = BG
    const bot = mx(BG, ACC2, 0.12)
    const LEVELS = 16
    const shades: Rgb[] = []
    for (let i = 0; i < LEVELS; i++) {
      const p = i / (LEVELS - 1)
      shades.push(p < 0.5 ? mx(top, mid, p * 2) : mx(mid, bot, (p - 0.5) * 2))
    }
    for (let y = 0; y < h; y++) {
      const level = (y / Math.max(1, h - 1)) * (LEVELS - 1)
      const lo = Math.floor(level)
      for (let x = 0; x < w; x++) base.set(x, y, shades[Math.min(LEVELS - 1, lo + (level - lo > bayer(x, y) ? 1 : 0))]!)
    }
    // Dim glyphs left on the screen, in twelve faint greens. About a third of the cells hold one.
    const GHOSTS = 12
    const ghost: Rgb[] = []
    for (let i = 0; i < GHOSTS; i++) ghost.push(mx(BG, i & 1 ? ACC2 : ACC, 0.06 + i * 0.018))
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const v = hash2(cx, cy, seed + 3)
        if (v < 0.34) glyph(base, cx * CELL_W, cy * CELL_H, Math.floor(hash2(cx, cy, seed + 4) * MASKS.length), ghost[Math.min(GHOSTS - 1, Math.floor((v / 0.34) * GHOSTS))]!)
      }
    }

    // ---------- the colour ramps: three families, so the columns are not all one green ----------
    // ramp[f * RAMP + 0] is the head (near white), then the trail fades through the family's green into bg.
    const families: Rgb[] = [ACC, ACC2, mx(ACC, FG, 0.5)]
    const ramp = new Int32Array(families.length * RAMP)
    families.forEach((c, f) => {
      ramp[f * RAMP] = mx(c, WHITE, 0.7)
      for (let i = 1; i < RAMP; i++) ramp[f * RAMP + i] = mx(c, BG, Math.pow(i / RAMP, 0.85) * 0.92)
    })

    // ---------- the falling columns, preallocated ----------
    // Some columns are empty, so the rain stays sparse and the centre readable.
    const n = cols
    const active = new Uint8Array(n)
    const y0 = new Float32Array(n)
    const speed = new Float32Array(n)
    const len = new Uint8Array(n)
    const loop = new Float32Array(n)
    const fam = new Uint8Array(n)
    const swap = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      active[i] = rng() < 0.42 ? 1 : 0
      len[i] = 6 + Math.floor(rng() * 13)
      loop[i] = rows + len[i] + 4 + Math.floor(rng() * rows * 0.8) // a pause off screen between two falls
      y0[i] = rng() * loop[i]
      speed[i] = 2.2 + rng() * 4.5 // cells a second
      fam[i] = rng() < 0.7 ? 0 : rng() < 0.6 ? 1 : 2
      swap[i] = 1.5 + rng() * 4 // glyph changes a second, per cell
    }

    return {
      w,
      h,
      animated: true,
      frame(r, t) {
        r.copyFrom(base)
        for (let i = 0; i < n; i++) {
          if (!active[i]) continue
          const head = Math.floor(wrap(y0[i]! + speed[i]! * t, loop[i]!)) - len[i]!
          const x = i * CELL_W
          const f = fam[i]! * RAMP
          const L = len[i]!
          for (let k = 0; k < L; k++) {
            const cy = head + L - 1 - k // k = 0 is the head, at the bottom of the trail
            if (cy < 0 || cy >= rows) continue
            const step = Math.floor(t * swap[i]! + hash2(i, cy, seed + 9) * 8)
            const gi = Math.floor(hash2(i * 131 + cy, step, seed + 11) * MASKS.length)
            const shade = Math.min(RAMP - 1, Math.floor((k * RAMP) / L))
            const y = cy * CELL_H
            // clear the dim glyph underneath so the trail reads cleanly
            r.rect(x, y, 3, 5, base.get(Math.min(w - 1, x + 3), Math.min(h - 1, y + 5)))
            glyph(r, x, y, gi, ramp[f + shade]!)
          }
        }
      },
    }
  },
})
