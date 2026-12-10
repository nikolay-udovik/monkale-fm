// Seeded pixel-art covers for when a Station or a song has no usable picture. Pure and deterministic: the same
// seed, Theme and size always give the same pixels. The Station id fixes the Station's look (hues, plate corner);
// the normalised track title picks the scene, so each song gets its own art. A 2-letter monogram of the Station name
// sits in a reverse-video plate, set in a 3x5 pixel font defined here. Spec §10, §18.
// Sizes: 32 (player bar), 40, 64 and 80. Every motif is drawn at the requested grid, not upscaled: from 64 cells a side
// (DETAIL) it adds finer detail (window rows and antennas, cloud bands, grooves and label text, reels and label lines,
// dust and craters, bevelled emblem cells, a crisper monogram plate). The Station and the title fix motif, hues,
// palette order and plate corner, so one seed has one composition at every size.

export const MOTIFS = ['sun', 'skyline', 'waves', 'glitch', 'vinyl', 'cassette', 'planet', 'emblem'] as const
export type Motif = (typeof MOTIFS)[number]

/** The Theme colours the art is built from (hex strings). */
export interface ArtTheme {
  bg: string
  surface: string
  fg: string
  muted: string
  accent: string
  accent2: string
  warn: string
}

export interface SeedArtInput {
  /** Station uuid (or any stable id). */
  id: string
  /** Track title when known: changes the scene, not the Station's look. */
  title?: string
  /** Station name, for the monogram. */
  name: string
  theme: ArtTheme
  /** Grid cells per side, 32 to 80 (default 40). From 64 up the scenes add finer detail; the composition is the same at every size. */
  size?: number
}

export interface SeedArt {
  size: number
  /** size * size * 4 bytes, opaque. */
  rgba: Uint8ClampedArray
  motif: Motif
  /** The two plate characters. */
  monogram: string
  plate: { x: number; y: number; w: number; h: number }
}

// ---------------------------------------------------------------- hashing and randomness

/** FNV-1a with a final avalanche. */
export function hash32(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

interface Rng {
  f(): number
  i(n: number): number
  chance(p: number): boolean
  pick<T>(a: readonly T[]): T
}

function rng(seed: number): Rng {
  let a = seed >>> 0
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { f, i: (n) => Math.floor(f() * n), chance: (p) => f() < p, pick: (arr) => arr[Math.floor(f() * arr.length)] }
}

/** Lower case, accents stripped, non-alphanumerics dropped: "Artist – Track (Remix)" and "artist track remix" agree. */
export function normTitle(s: string | undefined): string {
  if (!s) return ''
  return s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** The scene for a Station and (optionally) a song. */
export function pickMotif(id: string, title?: string): Motif {
  const t = normTitle(title)
  return MOTIFS[hash32(`m|${id}|${t}`) % MOTIFS.length]
}

// ---------------------------------------------------------------- colour

const hexInt = (hex: string): number => {
  const h = hex.replace('#', '')
  return parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16) || 0
}
const R = (c: number) => (c >> 16) & 255
const G = (c: number) => (c >> 8) & 255
const B = (c: number) => c & 255
const pack = (r: number, g: number, b: number) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)

/** t=0 gives a, t=1 gives b. */
function mixc(a: number, b: number, t: number): number {
  return pack(R(a) + (R(b) - R(a)) * t, G(a) + (G(b) - G(a)) * t, B(a) + (B(b) - B(a)) * t)
}

function hsl(h: number, s: number, l: number): number {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return pack(f(0) * 255, f(8) * 255, f(4) * 255)
}

const lumaOf = (c: number) => 0.299 * R(c) + 0.587 * G(c) + 0.114 * B(c)

interface Pal {
  dark: boolean
  bg: number
  surf: number
  ink: number
  dim: number
  /** The strongest silhouette colour: near-black on dark Themes, near-ink on light ones. */
  deep: number
  lamp: number
  /** Accent pool: Theme accents plus seed hues. */
  pool: number[]
}

function buildPal(t: ArtTheme, hue: number): Pal {
  const bg = hexInt(t.bg)
  const ink = hexInt(t.fg)
  const dark = lumaOf(bg) < 128
  const s = dark ? 0.8 : 0.72
  const l = dark ? 0.62 : 0.42
  return {
    dark,
    bg,
    surf: hexInt(t.surface),
    ink,
    dim: hexInt(t.muted),
    deep: dark ? mixc(bg, 0, 0.35) : mixc(ink, bg, 0.12),
    lamp: dark ? 0xffd23f : 0xf2b705,
    pool: [hexInt(t.accent), hexInt(t.accent2), hsl(hue, s, l), hsl(hue + 130, s, l), hsl(hue + 230, s, l)],
  }
}

// ---------------------------------------------------------------- painter

const BAYER2 = [
  [0, 2],
  [3, 1],
]
const bayer = (x: number, y: number) => (BAYER2[y & 1][x & 1] + 0.5) / 4

class Canvas {
  readonly buf: Int32Array
  constructor(
    readonly n: number,
    fill: number,
  ) {
    this.buf = new Int32Array(n * n).fill(fill)
  }
  set(x: number, y: number, c: number): void {
    if (x >= 0 && y >= 0 && x < this.n && y < this.n) this.buf[y * this.n + x] = c
  }
  get(x: number, y: number): number {
    return this.buf[(y < 0 ? 0 : y >= this.n ? this.n - 1 : y) * this.n + (x < 0 ? 0 : x >= this.n ? this.n - 1 : x)]
  }
  /** Calls fn for every cell; a returned colour is painted. */
  each(fn: (x: number, y: number) => number | undefined): void {
    for (let y = 0; y < this.n; y++)
      for (let x = 0; x < this.n; x++) {
        const c = fn(x, y)
        if (c !== undefined) this.buf[y * this.n + x] = c
      }
  }
  /** Filled rect in unit coordinates (0..1). */
  rect(u0: number, v0: number, u1: number, v1: number, c: number): void {
    const x0 = Math.round(u0 * this.n)
    const y0 = Math.round(v0 * this.n)
    const x1 = Math.round(u1 * this.n)
    const y1 = Math.round(v1 * this.n)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.set(x, y, c)
  }
  /** Outline of a rect in unit coordinates, 1 cell thick. */
  frame(u0: number, v0: number, u1: number, v1: number, c: number): void {
    const x0 = Math.round(u0 * this.n)
    const y0 = Math.round(v0 * this.n)
    const x1 = Math.round(u1 * this.n) - 1
    const y1 = Math.round(v1 * this.n) - 1
    for (let x = x0; x <= x1; x++) {
      this.set(x, y0, c)
      this.set(x, y1, c)
    }
    for (let y = y0; y <= y1; y++) {
      this.set(x0, y, c)
      this.set(x1, y, c)
    }
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number): void {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)
    for (let i = 0; i <= steps; i++) this.set(Math.round(x0 + ((x1 - x0) * i) / steps), Math.round(y0 + ((y1 - y0) * i) / steps), c)
  }
  disc(cx: number, cy: number, rad: number, c: number): void {
    for (let y = Math.floor(cy - rad - 1); y <= cy + rad + 1; y++)
      for (let x = Math.floor(cx - rad - 1); x <= cx + rad + 1; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= rad * rad) this.set(x, y, c)
  }
}

/** A vertical gradient quantised to `steps` colours with a Bayer 2x2 dither between neighbouring steps. */
function vgrad(top: number, bottom: number, t: number, x: number, y: number, steps = 5): number {
  const p = Math.max(0, Math.min(1, t)) * (steps - 1)
  const lo = Math.floor(p)
  const idx = lo + (p - lo > bayer(x, y) ? 1 : 0)
  return mixc(top, bottom, Math.min(steps - 1, idx) / (steps - 1))
}

/** A child generator that costs the parent exactly one draw, so scene decisions after it do not depend on how much it is used (size-independent composition). */
function sub(r: Rng): Rng {
  return rng(Math.floor(r.f() * 4294967296))
}

function starfield(P: Canvas, r: Rng, pal: Pal, count: number, region: (y: number) => boolean = () => true): void {
  const n = P.n
  for (let k = 0; k < count; k++) {
    const x = r.i(n)
    const y = r.i(n)
    if (!region(y)) continue
    const bright = r.chance(0.25)
    P.set(x, y, bright ? pal.ink : mixc(pal.bg, pal.dim, 0.9))
    if (bright && r.chance(0.35)) {
      P.set(x - 1, y, mixc(pal.bg, pal.ink, 0.45))
      P.set(x + 1, y, mixc(pal.bg, pal.ink, 0.45))
      P.set(x, y - 1, mixc(pal.bg, pal.ink, 0.45))
      P.set(x, y + 1, mixc(pal.bg, pal.ink, 0.45))
    }
  }
}

// ---------------------------------------------------------------- scenes

/** Grid size from which scenes add finer detail. */
export const DETAIL = 64

/** `r` drives the composition (the same at every size); `fx` drives the extra fine detail. */
type Scene = (P: Canvas, pal: Pal, r: Rng, c: readonly [number, number, number], fx: Rng) => void

/** Retrowave: banded sky, a striped sun on the horizon, then a perspective grid or two mountain ridges. */
const sun: Scene = (P, pal, r, [c1, c2, c3], fx) => {
  const n = P.n
  const hi = n >= DETAIL
  const hz = Math.round(n * (0.64 + r.f() * 0.06))
  const skyTop = pal.bg
  const skyBot = mixc(pal.bg, c2, pal.dark ? 0.5 : 0.6)
  const sky = (x: number, y: number) => vgrad(skyTop, skyBot, y / hz, x, y, hi ? 9 : 6)
  P.each((x, y) => (y < hz ? sky(x, y) : undefined))
  starfield(P, sub(r), pal, Math.round(n * 0.5), (y) => y < hz * 0.45 && pal.dark)
  if (hi) starfield(P, fx, pal, Math.round(n * 0.7), (y) => y < hz * 0.55 && pal.dark)
  const rad = n * 0.31
  const cx = n / 2
  const cy = hz - rad * 0.22
  const startRow = Math.round(hz - rad * 0.85)
  P.each((x, y) => {
    if (y >= hz || (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > rad * rad) return undefined
    const j = y - startRow
    if (j >= 0 && (j % 4 === 3 || (j > rad * 0.45 && j % 4 === 2))) return sky(x, y)
    const t = (y - (cy - rad)) / (hz - (cy - rad))
    return mixc(pal.lamp, c1, Math.min(hi ? 5 : 3, Math.floor(t * (hi ? 6 : 4))) / (hi ? 5 : 3))
  })
  if (hi) {
    // cloud bands drifting across the sky, and a haze on the horizon
    for (let k = 0; k < 5; k++) {
      const y = Math.round(hz * (0.16 + k * 0.12))
      const len = Math.round(n * (0.16 + fx.f() * 0.3))
      const x0 = fx.i(n - len)
      for (let x = x0; x < x0 + len; x++) {
        const edge = Math.min(x - x0, x0 + len - 1 - x)
        if (edge < 2 && (x + y) % 2) continue
        P.set(x, y, mixc(sky(x, y), pal.dark ? c1 : pal.bg, 0.4))
        if (edge > 3 && k % 2 === 0) P.set(x, y + 1, mixc(sky(x, y + 1), c2, 0.25))
      }
    }
    for (let y = hz - 4; y < hz; y++) for (let x = 0; x < n; x++) if (bayer(x, y) < (y - (hz - 4) + 1) / 5) P.set(x, y, mixc(P.get(x, y), pal.lamp, 0.22))
  }
  if (r.chance(0.5)) {
    // perspective grid
    const gnd = mixc(pal.bg, c3, pal.dark ? 0.16 : 0.28)
    P.each((_x, y) => (y >= hz ? gnd : undefined))
    const lineC = mixc(gnd, c3, 0.9)
    const span = n - hz
    const hl = hi ? 8 : 5
    for (let k = 1; k <= hl; k++) P.line(0, hz + Math.round(span * (k / hl) ** 2.2) - 1, n - 1, hz + Math.round(span * (k / hl) ** 2.2) - 1, lineC)
    const rows = Math.max(1, span)
    for (let b = -1.2; b <= 2.201; b += hi ? 0.2 : 0.3) {
      for (let y = hz; y < n; y++) {
        const t = (y + 0.5 - hz) / rows
        const x = Math.round(n * (0.5 + (b - 0.5) * t) - 0.5)
        P.set(x, y, lineC)
      }
    }
    P.line(0, hz, n - 1, hz, c2)
  } else {
    // two mountain ridges
    const ridge = (amp: number, base: number, color: number, edge: number | null, rr: Rng = r) => {
      const pts: number[] = []
      for (let k = 0; k < 6; k++) pts.push(base + rr.f() * amp)
      for (let x = 0; x < n; x++) {
        const f = (x / (n - 1)) * 5
        const i = Math.min(4, Math.floor(f))
        const h = (pts[i] + (pts[i + 1] - pts[i]) * (f - i)) * n
        const top = Math.round(hz - h)
        for (let y = top; y < n; y++) P.set(x, y, color)
        if (edge !== null) P.set(x, top, edge)
      }
    }
    if (hi) ridge(0.12, 0.07, mixc(skyBot, pal.deep, 0.22), null, fx) // a far, hazy range
    ridge(0.1, 0.02, mixc(skyBot, pal.deep, 0.45), c2)
    ridge(0.06, 0.0, mixc(pal.bg, c3, pal.dark ? 0.3 : 0.5), null)
    P.each((x, y) => (y >= hz + 2 && P.get(x, y) === mixc(pal.bg, c3, pal.dark ? 0.3 : 0.5) ? mixc(pal.bg, c3, pal.dark ? 0.2 : 0.38) : undefined))
  }
}

/** A night city: dithered sky, a moon, two layers of towers with lit windows, one red-lit mast. */
const skyline: Scene = (P, pal, r, [c1, c2, c3], fx) => {
  const n = P.n
  const hi = n >= DETAIL
  const u = n / 40
  const top = pal.bg
  const bot = mixc(pal.bg, c1, pal.dark ? 0.55 : 0.6)
  P.each((x, y) => vgrad(top, bot, y / (n * 0.9), x, y, hi ? 9 : 6))
  starfield(P, sub(r), pal, Math.round(n * 0.4), (y) => y < n * 0.3 && pal.dark)
  if (hi) starfield(P, fx, pal, Math.round(n * 0.5), (y) => y < n * 0.4 && pal.dark)
  const moonX = n * (0.2 + r.f() * 0.55)
  const moon = mixc(pal.lamp, 0xffffff, 0.35)
  P.disc(moonX, n * 0.2, n * 0.085, moon)
  if (hi)
    for (let k = 0; k < 4; k++) P.disc(moonX + (fx.f() - 0.5) * n * 0.08, n * 0.2 + (fx.f() - 0.5) * n * 0.08, 1.1, mixc(moon, bot, 0.3)) // craters
  const far = mixc(bot, pal.deep, pal.dark ? 0.55 : 0.4)
  const near = pal.deep
  const towers = (color: number, hMin: number, hMax: number, wMin: number, wMax: number, lit: number, windows: boolean) => {
    const lr = sub(r) // one draw from the scene per layer, whatever the size
    let x = -lr.i(3)
    let tallest = { x: 0, y: n, w: 0 }
    while (x < n) {
      const w = Math.max(2, Math.round((wMin + lr.i(wMax - wMin + 1)) * u))
      const h = Math.round((hMin + lr.f() * (hMax - hMin)) * n)
      const y0 = n - h
      P.rect(x / n, y0 / n, Math.min(n, x + w) / n, 1, color)
      if (y0 < tallest.y) tallest = { x, y: y0, w }
      if (windows) {
        const unlit = mixc(color, c1, 0.2)
        for (let y = y0 + 2; y < n - 2; y += 2)
          for (let xx = x + 1; xx < Math.min(n, x + w) - 1; xx += 2) {
            if (lr.chance(lit)) P.set(xx, y, lr.chance(0.8) ? pal.lamp : c3)
            else if (hi) P.set(xx, y, unlit)
          }
      } else if (hi) {
        for (let y = y0 + 2; y < n - 2; y += 3) for (let xx = x + 1; xx < Math.min(n, x + w) - 1; xx += 2) if (fx.chance(0.1)) P.set(xx, y, mixc(color, pal.lamp, 0.4))
      }
      if (hi) {
        // roof edge, floor ledges and an antenna on some roofs
        for (let xx = x; xx < Math.min(n, x + w); xx++) P.set(xx, y0, mixc(color, pal.ink, windows ? 0.28 : 0.14))
        if (windows) for (let y = y0 + 8; y < n - 2; y += 8) for (let xx = x; xx < Math.min(n, x + w); xx++) P.set(xx, y, mixc(color, c1, 0.3))
        if (fx.chance(windows ? 0.4 : 0.25) && w >= 3) {
          const ax = x + Math.floor(w / 2)
          const ah = 3 + fx.i(5)
          P.line(ax, y0 - ah, ax, y0, color)
          P.set(ax, y0 - ah, windows ? c2 : mixc(color, c2, 0.5))
        }
      }
      x += w + (windows ? 0 : lr.i(2))
    }
    return tallest
  }
  towers(far, 0.3, 0.62, 3, 6, 0, false)
  const t = towers(near, 0.18, 0.5, 4, 7, 0.4, true)
  // mast on the tallest near tower, with a red lamp
  const mx = Math.min(n - 2, t.x + Math.floor(t.w / 2))
  P.line(mx, t.y - Math.round(5 * u), mx, t.y, near)
  P.set(mx, t.y - Math.round(5 * u), c2)
  P.line(0, n - 1, n - 1, n - 1, mixc(near, c1, 0.35))
}

/** A radio mast with ((( ))) waves spreading from its lamp. */
const waves: Scene = (P, pal, _r, [c1, c2, c3], fx) => {
  const n = P.n
  const hi = n >= DETAIL
  const u = n / 40
  const top = pal.bg
  const bot = mixc(pal.bg, c2, pal.dark ? 0.22 : 0.3)
  P.each((x, y) => vgrad(top, bot, y / n, x, y, hi ? 8 : 5))
  const cx = n / 2
  const cy = n * 0.4
  if (hi) for (let k = 0; k < n; k++) P.set(fx.i(n), fx.i(Math.round(n * 0.9)), mixc(bot, pal.dim, 0.5)) // static
  const rings = 4
  for (let k = 0; k < rings; k++) {
    const rad = n * (0.13 + k * 0.1)
    const col = mixc(k % 2 ? c2 : c1, bot, k * 0.2)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const dx = x + 0.5 - cx
        const dy = y + 0.5 - cy
        const d = Math.hypot(dx, dy)
        if (Math.abs(d - rad) > 0.62) continue
        // keep only the left and right arcs, within ~50 degrees of the horizontal
        if (Math.abs(dy) > Math.abs(dx) * 1.15) continue
        P.set(x, y, col)
      }
    if (hi) {
      // a dotted echo half way to the next ring
      const er = rad + n * 0.05
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const dx = x + 0.5 - cx
          const dy = y + 0.5 - cy
          if (Math.abs(Math.hypot(dx, dy) - er) > 0.55 || Math.abs(dy) > Math.abs(dx) * 1.15 || (x + y) % 2) continue
          P.set(x, y, mixc(col, bot, 0.45))
        }
    }
  }
  // mast: two legs and cross braces
  const baseY = Math.round(n * 0.92)
  const topY = Math.round(cy)
  const legs = n * 0.15
  for (let y = topY; y <= baseY; y++) {
    const t = (y - topY) / Math.max(1, baseY - topY)
    const hw = 0.5 + legs * t
    P.set(Math.round(cx - hw), y, pal.ink)
    P.set(Math.round(cx + hw - 1), y, pal.ink)
    const brace = Math.max(3, Math.round(4 * u))
    if ((y - topY) % brace === 0) {
      for (let x = Math.round(cx - hw); x <= Math.round(cx + hw - 1); x++) P.set(x, y, pal.dim)
      if (hi && y + brace <= baseY) {
        // diagonal braces between the cross bars
        const t2 = (y + brace - topY) / Math.max(1, baseY - topY)
        const hw2 = 0.5 + legs * t2
        P.line(Math.round(cx - hw) + 1, y, Math.round(cx + hw2 - 1) - 1, y + brace, pal.dim)
        P.line(Math.round(cx + hw - 1) - 1, y, Math.round(cx - hw2) + 1, y + brace, pal.dim)
      }
    }
  }
  if (hi) for (let x = 0; x < n; x += 2) P.set(x, baseY + 2, mixc(bot, pal.dim, 0.6)) // ground hatch
  P.line(0, baseY + 1, n - 1, baseY + 1, pal.dim)
  P.disc(cx, cy, n * 0.06, pal.lamp)
  P.disc(cx, cy, n * 0.03, pal.bg)
  P.set(Math.floor(cx), Math.floor(cy), c3)
}

/** A ring with a play triangle, ghosted in a second colour, then torn into shifted slices and stray blocks. */
const glitch: Scene = (P, pal, r, [c1, c2, c3], fx) => {
  const n = P.n
  const hi = n >= DETAIL
  const bgc = mixc(pal.bg, c3, pal.dark ? 0.12 : 0.18)
  P.each(() => bgc)
  const cx = n / 2
  const cy = n / 2
  const shape = (dx: number, col: number, tri: number) => {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const d = Math.hypot(x + 0.5 - dx - cx, y + 0.5 - cy)
        if (d <= n * 0.36 && d >= n * 0.26) P.set(x, y, col)
        {
          // play triangle pointing right
          const px = (x + 0.5 - dx - cx) / n
          const py = (y + 0.5 - cy) / n
          if (px >= -0.12 && px <= 0.2 && Math.abs(py) <= (0.2 - px) * 0.8) P.set(x, y, tri)
        }
      }
  }
  const o = Math.max(2, Math.round(n * 0.05))
  shape(-o, c3, c3)
  shape(0, c1, c2)
  if (hi) {
    // tick marks round the ring and a thin inner ring
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2
      P.set(Math.round(cx + Math.cos(a) * n * 0.42), Math.round(cy + Math.sin(a) * n * 0.42), k % 3 === 0 ? pal.ink : pal.dim)
    }
    for (let k = 0; k < 120; k++) {
      const a = (k / 120) * Math.PI * 2
      P.set(Math.round(cx + Math.cos(a) * n * 0.22), Math.round(cy + Math.sin(a) * n * 0.22), mixc(c1, bgc, 0.5))
    }
  }
  // slices
  const snap = Int32Array.from(P.buf)
  const slices = 3 + r.i(2) + (hi ? 3 : 0)
  for (let s = 0; s < slices; s++) {
    const src = s >= 5 ? fx : r // the extra slices of the detailed sizes leave the composition alone
    const y0 = src.i(n - 2)
    const h = 1 + src.i(2)
    const dx = (src.chance(0.5) ? -1 : 1) * (2 + src.i(Math.round(n * 0.08)))
    for (let y = y0; y < Math.min(n, y0 + h); y++)
      for (let x = 0; x < n; x++) P.set(x, y, snap[y * n + ((x - dx + n * 4) % n)])
  }
  // stray blocks
  for (let k = 0; k < 4; k++) {
    const bw = 2 + r.i(Math.round(n * 0.15))
    const bh = 1 + r.i(2)
    const x = r.i(n - bw)
    const y = r.i(n - bh)
    const col = r.pick([pal.ink, c2, c1, c3, pal.deep])
    for (let yy = y; yy < y + bh; yy++) for (let xx = x; xx < x + bw; xx++) P.set(xx, yy, col)
  }
  if (hi) {
    for (let k = 0; k < 10; k++) {
      const bw = 1 + fx.i(4)
      const x = fx.i(n - bw)
      const y = fx.i(n)
      P.rect(x / n, y / n, (x + bw) / n, (y + 1) / n, fx.pick([pal.ink, c2, c1, c3]))
    }
    for (let y = 1; y < n; y += 2) for (let x = 0; x < n; x++) P.set(x, y, mixc(P.get(x, y), pal.bg, 0.22)) // scanlines
  }
}

/** A record on a table: grooves, a sheen, a coloured label, and a tonearm. */
const vinyl: Scene = (P, pal, r, [c1, c2, c3], fx) => {
  const n = P.n
  const hi = n >= DETAIL
  const top = mixc(pal.bg, c3, pal.dark ? 0.0 : 0.0)
  const bot = mixc(pal.bg, c3, pal.dark ? 0.22 : 0.3)
  P.each((x, y) => vgrad(top, bot, y / n, x, y, hi ? 7 : 4))
  const cx = n * 0.46
  const cy = n * 0.54
  const rad = n * 0.4
  const body = pal.dark ? mixc(pal.bg, pal.ink, 0.1) : mixc(pal.ink, pal.bg, 0.1)
  const groove = mixc(body, pal.ink, pal.dark ? 0.16 : 0.2)
  const sheen = mixc(body, pal.ink, pal.dark ? 0.38 : 0.45)
  const tilt = r.f() * Math.PI
  P.each((x, y) => {
    const dx = x + 0.5 - cx
    const dy = y + 0.5 - cy
    const d = Math.hypot(dx, dy)
    if (d > rad) return undefined
    if (d > rad - 1) return pal.ink
    if (hi && d > rad - 2.2) return mixc(body, pal.ink, 0.5) // the lip of the record
    if (d < n * 0.17) return undefined
    const a = Math.atan2(dy, dx) - tilt
    const wedge = Math.cos(a * 2)
    if (wedge > 0.86 && d > n * 0.19) return (x + y) % 2 === 0 ? sheen : groove
    if (hi) {
      // fine grooves with a smooth gap between tracks
      const gap = Math.floor(((d - n * 0.19) / (rad - n * 0.19)) * 4)
      if (Math.abs(d - (n * 0.19 + ((gap + 1) / 4) * (rad - n * 0.19))) < 1.2 && gap < 3) return mixc(body, pal.bg, 0.25)
      return Math.floor(d) % 2 === 0 ? groove : body
    }
    return Math.floor(d) % 3 === 0 ? groove : body
  })
  if (hi)
    for (let k = 0; k < Math.round(n * 0.9); k++) {
      const a = fx.f() * Math.PI * 2
      const dd = n * 0.19 + fx.f() * (rad - n * 0.2)
      P.set(Math.round(cx + Math.cos(a) * dd), Math.round(cy + Math.sin(a) * dd), mixc(body, pal.ink, 0.55)) // dust
    }
  P.disc(cx, cy, n * 0.165, c1)
  P.disc(cx, cy, n * 0.1, c2)
  if (hi) {
    // label: a dotted rim and lines of tiny text, either side of the spindle
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2
      if (k % 2) P.set(Math.round(cx + Math.cos(a) * n * 0.14), Math.round(cy + Math.sin(a) * n * 0.14), pal.bg)
    }
    for (const dy of [-0.06, 0.055, 0.075]) {
      const len = Math.round(n * (0.05 + fx.f() * 0.05))
      for (let x = -len; x <= len; x++) if (fx.chance(0.75) && Math.hypot(x, dy * n) < n * 0.09) P.set(Math.round(cx + x), Math.round(cy + dy * n), pal.bg)
    }
  }
  P.disc(cx, cy, n * 0.02, pal.bg)
  // tonearm
  const px = n * 0.9
  const py = n * 0.12
  P.disc(px, py, n * 0.06, pal.dim)
  P.disc(px, py, n * 0.025, pal.ink)
  P.line(Math.round(px), Math.round(py), Math.round(cx + n * 0.2), Math.round(cy - n * 0.16), pal.ink)
  if (hi) {
    P.line(Math.round(px) - 1, Math.round(py), Math.round(cx + n * 0.2) - 1, Math.round(cy - n * 0.16), pal.dim)
    P.disc(px, py, n * 0.012, pal.bg)
  }
  P.rect((cx + n * 0.2) / n - 0.03, (cy - n * 0.16) / n - 0.01, (cx + n * 0.2) / n + 0.03, (cy - n * 0.16) / n + 0.04, pal.ink)
}

/** A cassette: coloured shell, paper label, two reels behind a window. */
const cassette: Scene = (P, pal, r, [c1, c2, c3], fx) => {
  const n = P.n
  const hi = n >= DETAIL
  P.each((x, y) => vgrad(pal.bg, mixc(pal.bg, c3, pal.dark ? 0.2 : 0.28), y / n, x, y, hi ? 7 : 4))
  const shell = c1
  const edge = pal.dark ? pal.ink : pal.deep
  P.rect(0.1, 0.24, 0.9, 0.76, shell)
  P.frame(0.1, 0.24, 0.9, 0.76, edge)
  if (hi) {
    P.rect(0.11, 0.25, 0.89, 0.26, mixc(shell, pal.ink, 0.3)) // lit top edge
    P.rect(0.11, 0.74, 0.89, 0.75, mixc(shell, pal.deep, 0.35)) // shaded bottom edge
  }
  // paper label
  P.rect(0.15, 0.29, 0.85, 0.47, pal.dark ? mixc(pal.ink, pal.bg, 0.12) : pal.bg)
  P.rect(0.15, 0.29, 0.85, 0.34, c2)
  const nl = hi ? 3 : P.n >= 40 ? 2 : 1
  for (let k = 0; k < nl; k++) P.rect(0.2, 0.39 + k * (hi ? 0.03 : 0.045), 0.2 + 0.3 + r.f() * 0.4, (hi ? 0.4 : 0.405) + k * (hi ? 0.03 : 0.045), pal.dim)
  if (hi) {
    P.rect(0.79, 0.35, 0.83, 0.44, mixc(c2, pal.bg, 0.3)) // a side box on the label
    for (let k = 0; k < 6; k++) P.set(Math.round(0.2 * n) + fx.i(Math.round(0.4 * n)), Math.round(0.455 * n), pal.dim)
  }
  // window and reels
  P.rect(0.27, 0.5, 0.73, 0.66, pal.deep)
  for (const rx of [0.4, 0.6]) {
    P.disc(rx * n, 0.58 * n, n * 0.07, pal.ink)
    P.disc(rx * n, 0.58 * n, n * 0.03, pal.deep)
    P.set(Math.round(rx * n), Math.round(0.58 * n) - 3, pal.ink)
    if (hi) {
      // reel spokes
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2
        P.line(Math.round(rx * n + Math.cos(a) * n * 0.012), Math.round(0.58 * n + Math.sin(a) * n * 0.012), Math.round(rx * n + Math.cos(a) * n * 0.05), Math.round(0.58 * n + Math.sin(a) * n * 0.05), pal.ink)
      }
      P.disc(rx * n, 0.58 * n, n * 0.012, pal.ink)
    }
  }
  if (hi) {
    P.line(Math.round(0.4 * n), Math.round(0.58 * n + n * 0.07), Math.round(0.6 * n), Math.round(0.58 * n + n * 0.07), pal.dim) // tape between the reels
    P.rect(0.27, 0.5, 0.73, 0.51, mixc(pal.deep, pal.ink, 0.2))
  }
  // base plate
  P.rect(0.2, 0.68, 0.8, 0.76, mixc(shell, pal.deep, 0.45))
  for (const sx of [0.3, 0.7]) P.disc(sx * n, 0.72 * n, n * 0.02, pal.bg)
  if (hi) for (let k = 0; k < 4; k++) P.set(Math.round((0.4 + k * 0.067) * n), Math.round(0.72 * n), pal.bg) // head slots
  for (const [sx, sy] of [
    [0.14, 0.28],
    [0.86, 0.28],
    [0.14, 0.72],
    [0.86, 0.72],
  ])
    P.set(Math.round(sx * n) - (sx > 0.5 ? 1 : 0), Math.round(sy * n), edge)
}

/** A lit planet in a starfield: dithered shading, bands or craters, sometimes a ring, and a moon. */
const planet: Scene = (P, pal, r, [c1, c2, c3], fx) => {
  const n = P.n
  const hi = n >= DETAIL
  const space = pal.dark ? pal.bg : mixc(pal.bg, pal.ink, 0.06)
  P.each(() => space)
  starfield(P, sub(r), pal, Math.round(n * 1.3))
  if (hi) starfield(P, fx, pal, Math.round(n * 1.6)) // a denser field with twinkles
  const cx = n * (0.5 + r.f() * 0.12)
  const cy = n * (0.46 + r.f() * 0.06)
  const rad = n * 0.24
  const lx = -0.6
  const ly = -0.65
  const lz = 0.45
  const len = Math.hypot(lx, ly, lz)
  const shades = [mixc(c1, pal.deep, 0.72), mixc(c1, pal.deep, 0.4), c1, mixc(c1, 0xffffff, 0.35)]
  const banded = r.chance(0.6)
  const tilt = (r.f() - 0.5) * 0.9
  const ringOn = r.chance(0.55)
  const ringCos = Math.cos(-0.35 + tilt)
  const ringSin = Math.sin(-0.35 + tilt)
  const inRing = (x: number, y: number) => {
    const dx = x + 0.5 - cx
    const dy = y + 0.5 - cy
    const rx = (dx * ringCos - dy * ringSin) / (rad * 1.85)
    const ry = (dx * ringSin + dy * ringCos) / (rad * 0.42)
    const q = rx * rx + ry * ry
    return q <= 1 && q >= 0.56 && !(hi && q > 0.74 && q < 0.8) ? ry : null // the detailed ring has a gap
  }
  const ringColor = mixc(c3, pal.ink, 0.15)
  const pass = (front: boolean) => {
    P.each((x, y) => {
      if (ringOn) {
        const ry = inRing(x, y)
        if (ry !== null && front === ry > 0) return ringColor
      }
      return undefined
    })
  }
  if (ringOn) pass(false)
  P.each((x, y) => {
    const dx = (x + 0.5 - cx) / rad
    const dy = (y + 0.5 - cy) / rad
    const d2 = dx * dx + dy * dy
    if (d2 > 1) return undefined
    const dz = Math.sqrt(1 - d2)
    const lam = Math.max(0, (dx * lx + dy * ly + dz * lz) / len)
    const p = lam * 3
    const lo = Math.floor(p)
    const level = Math.min(3, lo + (p - lo > bayer(x, y) ? 1 : 0))
    let col = shades[level]
    if (banded) {
      const band = Math.floor((dy + 1) * (hi ? 9 : 4.5))
      if (band % 3 === 0) col = mixc(col, c2, 0.55)
      else if (hi && band % 3 === 1) col = mixc(col, c3, 0.18)
      if (hi && (hash32(`d${x},${y}`) & 15) === 0) col = mixc(col, pal.ink, 0.25) // wisps in the bands
    } else {
      // craters: small dark pits
      const cell = hi ? 2 : 3
      const h = hash32(`c${Math.floor(x / cell)},${Math.floor(y / cell)}`)
      if (h % 11 === 0 && (x + y) % cell === 0) col = shades[Math.max(0, level - 1)]
      else if (hi && (hash32(`d${x},${y}`) & 15) === 0) col = mixc(col, pal.deep, 0.2) // dust
    }
    return d2 > 0.9 ? mixc(col, pal.deep, 0.3) : col
  })
  if (hi) {
    // thin atmosphere on the lit limb
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const dx = (x + 0.5 - cx) / rad
        const dy = (y + 0.5 - cy) / rad
        const d = Math.hypot(dx, dy)
        if (d > 1 && d < 1.07 && dx * lx + dy * ly > 0.3 && bayer(x, y) < 0.6) P.set(x, y, mixc(space, c2, 0.4))
      }
  }
  if (ringOn) pass(true)
  const mx = n * (r.chance(0.5) ? 0.18 : 0.86)
  const my = n * (0.2 + r.f() * 0.5)
  P.disc(mx, my, n * 0.05, mixc(pal.ink, space, 0.2))
  P.disc(mx - 0.8, my - 0.8, n * 0.02, pal.ink)
  if (hi) {
    P.disc(n * 0.12 + fx.f() * n * 0.1, n * 0.86 - fx.f() * n * 0.06, n * 0.022, mixc(pal.ink, space, 0.35)) // a second, smaller moon
    P.set(Math.round(mx + n * 0.02), Math.round(my + n * 0.01), mixc(pal.ink, space, 0.6))
  }
}

/** A symmetric pixel emblem inside a thin frame: mirrored left-right or in four quadrants. */
const emblem: Scene = (P, pal, r, [c1, c2, c3]) => {
  const n = P.n
  const hi = n >= DETAIL
  P.each((x, y) => vgrad(pal.bg, mixc(pal.bg, c3, pal.dark ? 0.2 : 0.3), y / n, x, y, hi ? 7 : 4))
  const g = 8 // logical cells per side at every size: one seed, one pattern (a cell is 4 to 10 grid cells wide)
  const cell = n / g
  const inner = g - 2
  const half = Math.ceil(inner / 2)
  const fourWay = r.chance(0.5)
  const bits: number[][] = []
  for (let y = 0; y < inner; y++) {
    bits.push([])
    for (let x = 0; x < half; x++) bits[y].push(r.chance(0.55) ? (r.chance(0.3) ? 2 : 1) : 0)
  }
  const at = (cx: number, cy: number): number => {
    const mx = cx < half ? cx : inner - 1 - cx
    const my = fourWay && cy >= Math.ceil(inner / 2) ? inner - 1 - cy : cy
    return bits[my]?.[mx] ?? 0
  }
  // keep the centre column busy so it reads as one object
  for (let y = 0; y < inner; y++) if (y > 0 && y < inner - 1) bits[y][half - 1] ||= r.chance(0.7) ? 1 : 0
  P.rect(1 / g, 1 / g, (g - 1) / g, (g - 1) / g, mixc(pal.bg, pal.deep, pal.dark ? 0.5 : 0.08))
  P.each((x, y) => {
    const cx = Math.floor(x / cell) - 1
    const cy = Math.floor(y / cell) - 1
    if (cx < 0 || cy < 0 || cx >= inner || cy >= inner) return undefined
    const v = at(cx, cy)
    if (v === 0) return undefined
    const base = v === 1 ? c1 : c2
    if (hi) {
      // bevelled cells: a light top-left edge and a shaded bottom-right edge, and a fine mosaic inside
      const ox = x - Math.round((cx + 1) * cell)
      const oy = y - Math.round((cy + 1) * cell)
      const t = cell >= 8 ? 2 : 1
      if (ox < t || oy < t) return mixc(base, 0xffffff, 0.32)
      if (ox >= cell - t || oy >= cell - t) return mixc(base, pal.deep, 0.38)
      if ((ox + oy) % 2 === 0 && v === 2) return mixc(base, 0xffffff, 0.12)
      if (ox === oy && ox > 2 && ox < cell - 3) return mixc(base, 0xffffff, 0.2)
    }
    return base
  })
  P.frame(0, 0, 1, 1, c3)
  P.frame(1 / g, 1 / g, (g - 1) / g, (g - 1) / g, pal.dim)
  if (hi) {
    P.frame(2 / n, 2 / n, 1 - 2 / n, 1 - 2 / n, mixc(pal.bg, c3, 0.5)) // a second hairline frame
    for (const [qx, qy] of [[3, 3], [n - 4, 3], [3, n - 4], [n - 4, n - 4]]) P.set(qx, qy, c1)
  }
}

const SCENES: Record<Motif, Scene> = { sun, skyline, waves, glitch, vinyl, cassette, planet, emblem }

// ---------------------------------------------------------------- monogram font

/** 3x5 pixel font for A-Z and 0-9. Each glyph is five rows of three cells, `X` lit. */
export const FONT_W = 3
export const FONT_H = 5
export const FONT: Readonly<Record<string, readonly string[]>> = {
  A: ['.X.', 'X.X', 'XXX', 'X.X', 'X.X'],
  B: ['XX.', 'X.X', 'XX.', 'X.X', 'XX.'],
  C: ['.XX', 'X..', 'X..', 'X..', '.XX'],
  D: ['XX.', 'X.X', 'X.X', 'X.X', 'XX.'],
  E: ['XXX', 'X..', 'XX.', 'X..', 'XXX'],
  F: ['XXX', 'X..', 'XX.', 'X..', 'X..'],
  G: ['.XX', 'X..', 'X.X', 'X.X', '.XX'],
  H: ['X.X', 'X.X', 'XXX', 'X.X', 'X.X'],
  I: ['XXX', '.X.', '.X.', '.X.', 'XXX'],
  J: ['..X', '..X', '..X', 'X.X', '.X.'],
  K: ['X.X', 'X.X', 'XX.', 'X.X', 'X.X'],
  L: ['X..', 'X..', 'X..', 'X..', 'XXX'],
  M: ['X.X', 'XXX', 'XXX', 'X.X', 'X.X'],
  N: ['XX.', 'X.X', 'X.X', 'X.X', 'X.X'],
  O: ['XXX', 'X.X', 'X.X', 'X.X', 'XXX'],
  P: ['XX.', 'X.X', 'XX.', 'X..', 'X..'],
  Q: ['XXX', 'X.X', 'X.X', 'XXX', '..X'],
  R: ['XX.', 'X.X', 'XX.', 'X.X', 'X.X'],
  S: ['.XX', 'X..', '.X.', '..X', 'XX.'],
  T: ['XXX', '.X.', '.X.', '.X.', '.X.'],
  U: ['X.X', 'X.X', 'X.X', 'X.X', 'XXX'],
  V: ['X.X', 'X.X', 'X.X', 'X.X', '.X.'],
  W: ['X.X', 'X.X', 'XXX', 'XXX', 'X.X'],
  X: ['X.X', 'X.X', '.X.', 'X.X', 'X.X'],
  Y: ['X.X', 'X.X', '.X.', '.X.', '.X.'],
  Z: ['XXX', '..X', '.X.', 'X..', 'XXX'],
  '0': ['.X.', 'X.X', 'X.X', 'X.X', '.X.'],
  '1': ['.X.', 'XX.', '.X.', '.X.', 'XXX'],
  '2': ['XX.', '..X', '.X.', 'X..', 'XXX'],
  '3': ['XX.', '..X', '.X.', '..X', 'XX.'],
  '4': ['X.X', 'X.X', 'XXX', '..X', '..X'],
  '5': ['XXX', 'X..', 'XX.', '..X', 'XX.'],
  '6': ['.XX', 'X..', 'XXX', 'X.X', 'XXX'],
  '7': ['XXX', '..X', '.X.', '.X.', '.X.'],
  '8': ['XXX', 'X.X', 'XXX', 'X.X', 'XXX'],
  '9': ['XXX', 'X.X', 'XXX', '..X', 'XX.'],
}

const GLYPHS = Object.keys(FONT)

/** Two characters for a Station name: initials of the first two words, else the first two letters. Stable fallbacks when the name has no A-Z or 0-9. */
export function monogramOf(name: string, id = ''): string {
  const ascii = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
  const words = ascii.split(/[^A-Z0-9]+/).filter(Boolean)
  let out = ''
  if (words.length >= 2) out = words[0][0] + words[1][0]
  else if (words.length === 1) out = words[0].slice(0, 2)
  if (out.length < 2) {
    const h = hash32(`mono|${id}|${name}`)
    const fill = [GLYPHS[h % 26], GLYPHS[(h >>> 8) % 26]]
    out = (out + fill.join('')).slice(0, 2)
  }
  return out
}

// ---------------------------------------------------------------- compose

/** Draw the art for a Station (and optionally a track) at `size` x `size` cells. */
export function seedArt(input: SeedArtInput): SeedArt {
  const n = input.size ?? 40
  const title = normTitle(input.title)
  const station = rng(hash32(`s|${input.id}`))
  const song = rng(hash32(`t|${input.id}|${title}`))
  const motif = pickMotif(input.id, input.title)
  const hue = station.f() * 360 + (title ? (song.f() - 0.5) * 50 : 0)
  const pal = buildPal(input.theme, hue)
  const order = [0, 1, 2, 3, 4]
  for (let i = order.length - 1; i > 0; i--) {
    const j = song.i(i + 1)
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  const c: [number, number, number] = [pal.pool[order[0]], pal.pool[order[1]], pal.pool[order[2]]]
  const P = new Canvas(n, pal.bg)
  SCENES[motif](P, pal, rng(hash32(`d|${input.id}|${title}`)), c, rng(hash32(`x|${input.id}|${title}`)))

  // monogram plate in reverse video, in a Station-chosen corner. From 64 cells the letters are drawn at twice the size
  // (6x10 cells each) with a one-cell shadow, so the plate stays crisp instead of shrinking to a speck.
  const mono = monogramOf(input.name, input.id)
  const hi = n >= DETAIL
  const sc = hi ? 2 : 1
  const pad = hi ? 3 : n >= 40 ? 2 : 1
  const margin = hi ? 3 : n >= 40 ? 2 : 1
  const w = FONT_W * sc * 2 + sc + pad * 2
  const h = FONT_H * sc + pad * 2
  const corner = station.i(4)
  const px = corner % 2 === 0 ? margin : n - margin - w
  const py = corner < 2 ? n - margin - h : margin
  if (hi) for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) if (x === w || y === h) P.set(px + x, py + y, pal.deep)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) P.set(px + x, py + y, pal.ink)
  for (let k = 0; k < 2; k++) {
    const g = FONT[mono[k]] ?? FONT.O
    for (let y = 0; y < FONT_H * sc; y++)
      for (let x = 0; x < FONT_W * sc; x++) if (g[Math.floor(y / sc)][Math.floor(x / sc)] === 'X') P.set(px + pad + k * (FONT_W * sc + sc) + x, py + pad + y, pal.bg)
  }

  const rgba = new Uint8ClampedArray(n * n * 4)
  for (let i = 0; i < n * n; i++) {
    const col = P.buf[i]
    rgba[i * 4] = R(col)
    rgba[i * 4 + 1] = G(col)
    rgba[i * 4 + 2] = B(col)
    rgba[i * 4 + 3] = 255
  }
  return { size: n, rgba, motif, monogram: mono, plate: { x: px, y: py, w, h } }
}

// ---------------------------------------------------------------- cache

const CACHE_MAX = 40
const cache = new Map<string, SeedArt>()

export function seedArtCached(input: SeedArtInput): SeedArt {
  const t = input.theme
  const key = `${input.id}|${normTitle(input.title)}|${input.name}|${input.size ?? 40}|${t.bg}${t.surface}${t.fg}${t.muted}${t.accent}${t.accent2}${t.warn}`
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const art = seedArt(input)
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string)
  cache.set(key, art)
  return art
}
