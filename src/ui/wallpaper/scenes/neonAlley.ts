// "neon-alley": an original pixel-art scene. A rainy cyberpunk alley at night in one-point perspective: two walls with fire escapes and
// neon signs made of abstract glyph shapes (no words, no brands), a hazy skyline slot at the far end, and a wet street that mirrors the
// neon (a flat mirror about each wall's base line, so the reflections slant with the walls). One light story: hot pink on the left, cyan
// on the right, violet in between. Motion is rain, ripples, steam and one flickering glyph.
import { Raster, bayer, hash2, makeRng, mixRgb, type Rgb } from '../raster'
import { BLACK, blendPx, clamp01, glow, line1, lum, mod, rgb, skyGradient } from './kit'
import { defineScene } from './types'

// Abstract 5x7 glyphs: shapes, not letters.
const GLYPHS: Record<string, string[]> = {
  ring: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  diamond: ['..#..', '.#.#.', '#...#', '#...#', '.#.#.', '..#..', '.....'],
  bars: ['#.#.#', '#.#.#', '#.#.#', '#.#.#', '#.#.#', '#.#.#', '#.#.#'],
  chev: ['#....', '.#...', '..#..', '...#.', '..#..', '.#...', '#....'],
  cross: ['..#..', '..#..', '#####', '..#..', '..#..', '..#..', '..#..'],
  tri: ['..#..', '..#..', '.###.', '.###.', '#####', '#####', '.....'],
  box: ['#####', '#...#', '#.#.#', '#...#', '#####', '.....', '.....'],
  arrow: ['..#..', '...#.', '#####', '...#.', '..#..', '.....', '.....'],
  dots: ['#.#.#', '.....', '#.#.#', '.....', '#.#.#', '.....', '#.#.#'],
  zag: ['###..', '..#..', '..#..', '.#...', '.#...', '#....', '#....'],
  half: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
}

const PINK = rgb('ff2d95')
const PINK_HOT = rgb('ff9ccf')
const CYAN = rgb('27e4ff')
const CYAN_HOT = rgb('b4f7ff')
const VIOLET = rgb('9050ff')
const VIOLET_HOT = rgb('d5b8ff')
const AMBER = rgb('ffb056')

/** Add `k` of colour `b` to `a` (light on a dark surface). */
function add(a: Rgb, b: Rgb, k: number): Rgb {
  const r = Math.min(255, ((a >> 16) & 255) + ((b >> 16) & 255) * k)
  const g = Math.min(255, ((a >> 8) & 255) + ((b >> 8) & 255) * k)
  const bl = Math.min(255, (a & 255) + (b & 255) * k)
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl)
}

type Side = 'L' | 'R'

/** A sign painted on a wall plane: z is the world depth (1 / s), h the height above the street. */
interface WallSign {
  side: Side
  z0: number
  z1: number
  h0: number
  h1: number
  glyphs: string[]
  col: Rgb
  hot: Rgb
  flicker: number
}

interface Blade {
  side: Side
  s: number
  h0: number
  glyphs: string[]
  col: Rgb
  hot: Rgb
  flicker: number
}

export default defineScene({
  id: 'neon-alley',
  label: 'rainy neon alley',
  create({ w, h, seed }) {
    const portrait = h > w
    const rng = makeRng(seed ^ 0x2e0a11)

    // ---------- the camera: one-point perspective ----------
    // screen x = cx -/+ L*s, screen y = vy + (G - height)*s, with s = 1 at the screen edge and 1 / s the depth.
    const cx = w / 2
    const vy = Math.round(h * (portrait ? 0.46 : 0.5))
    const L = cx
    const G = Math.round(h * (portrait ? 0.4 : 0.36))
    const sTop = portrait ? 0.52 : 0.6
    const H = vy / sTop
    const sF = 0.3
    const SW = 20 // sidewalk width, world units
    const xfL = cx - L * sF
    const xfR = cx + L * sF
    const backTop = Math.round(vy - H * sF)
    const backBase = Math.round(vy + G * sF)
    const FH = 24
    const H0 = 34 // top of the shopfronts

    // ---------- palette ----------
    const skyTop = rgb('04050d')
    const skyMid = rgb('0a0d2c')
    const skyLow = rgb('311068')
    const skyGlow = rgb('8a2f98')
    const haze = rgb('4a1a7a')
    const wallA = rgb('0b0f27')
    const wallB = rgb('0f1536')
    const winDark = rgb('050712')
    const frameC = rgb('1b2158')
    const iron = rgb('03040a')
    const asphalt = rgb('0a0e24')
    const sidewalk = rgb('121839')
    const curb = rgb('2b3678')

    const base = new Raster(w, h)

    // ---------- sky and the far skyline ----------
    skyGradient(base, 0, w, 0, backBase, [[0, skyTop], [0.4, skyMid], [0.75, skyLow], [1, skyGlow]], 12)
    for (let i = 0; i < Math.round(w / 9); i++) {
      base.set(Math.floor(rng() * w), Math.floor(rng() * backTop * 0.7), mixRgb(skyMid, VIOLET_HOT, 0.3 + rng() * 0.3))
    }
    const towers = (col: Rgb, baseY: number, minH: number, maxH: number, wMin: number, wMax: number, lit: Rgb, litP: number) => {
      let x = Math.round(xfL) - 10
      while (x < xfR + 10) {
        const bw = Math.round(wMin + rng() * (wMax - wMin))
        const bh = Math.round(minH + rng() * (maxH - minH))
        base.rect(x, baseY - bh, bw, bh + 1, col)
        base.rect(x, baseY - bh, bw, 1, mixRgb(col, VIOLET_HOT, 0.2))
        if (rng() < 0.3) base.rect(x + 2, baseY - bh - 3, Math.max(1, bw - 5), 3, col)
        if (rng() < 0.3) base.rect(x + (bw >> 1), baseY - bh - 8, 1, 8, col)
        for (let wy = baseY - bh + 3; wy < baseY - 2; wy += 3) {
          for (let wx = x + 2; wx < x + bw - 1; wx += 3) if (hash2(wx, wy, seed) < litP) base.set(wx, wy, lit)
        }
        x += bw + (rng() < 0.4 ? 1 : 0)
      }
    }
    const reach = (backBase - 4) * 0.62
    towers(rgb('34206e'), backBase, reach * 0.5, reach * 0.9, 9, 17, rgb('7a55e0'), 0.08)
    towers(rgb('241552'), backBase, reach * 0.3, reach * 0.7, 8, 15, rgb('3fb6d0'), 0.07)

    // The far tower with the big pink billboard: the hero light.
    const towerW = portrait ? 24 : 30
    const towerTop = backTop - 30
    base.rect(Math.round(cx - towerW / 2), towerTop, towerW, backBase - towerTop, rgb('170d3e'))
    base.rect(Math.round(cx - towerW / 2), towerTop, towerW, 1, mixRgb(skyGlow, PINK, 0.6))
    base.rect(Math.round(cx), towerTop - 10, 1, 10, rgb('170d3e'))
    base.set(Math.round(cx), towerTop - 11, PINK_HOT)

    // ---------- helpers for the plane geometry ----------
    const sx = (side: Side, s: number) => (side === 'L' ? cx - L * s : cx + L * s)
    const sy = (hh: number, s: number) => vy + (G - hh) * s
    const baseLine = (x: number) => {
      if (x < xfL) return vy + (G * (cx - x)) / L
      if (x >= xfR) return vy + (G * (x - cx)) / L
      return backBase
    }
    const fogAt = (s: number, x: number, y: number) => {
      const f = clamp01((1 - s) * 0.95 - 0.04)
      return Math.floor(f * 6 + (x + y > 0 ? 0 : 0)) / 6
    }

    // ---------- signs on the wall planes ----------
    const keys = Object.keys(GLYPHS)
    const pick = (n: number) => {
      const out: string[] = []
      while (out.length < n) {
        const k = keys[Math.floor(rng() * keys.length)]
        if (!out.includes(k)) out.push(k)
      }
      return out
    }
    const wallSigns: WallSign[] = [
      { side: 'L', z0: 1.28, z1: 1.62, h0: H0 + 52, h1: H0 + 66, glyphs: pick(4), col: VIOLET, hot: VIOLET_HOT, flicker: -1 },
      { side: 'L', z0: 1.85, z1: 2.18, h0: H0 + 14, h1: H0 + 26, glyphs: pick(3), col: PINK, hot: PINK_HOT, flicker: 1 },
      { side: 'R', z0: 1.35, z1: 1.8, h0: H0 + 30, h1: H0 + 44, glyphs: pick(4), col: CYAN, hot: CYAN_HOT, flicker: -1 },
      { side: 'R', z0: 2.1, z1: 2.5, h0: H0 + 70, h1: H0 + 82, glyphs: pick(3), col: VIOLET, hot: VIOLET_HOT, flicker: -1 },
      { side: 'R', z0: 1.1, z1: 1.28, h0: 12, h1: 26, glyphs: pick(2), col: PINK, hot: PINK_HOT, flicker: -1 },
    ]
    // Doorways on the shopfronts.
    const doors: { side: Side; z0: number; z1: number; col: Rgb }[] = [
      { side: 'L', z0: 1.35, z1: 1.52, col: VIOLET },
      { side: 'R', z0: 1.5, z1: 1.68, col: CYAN },
    ]
    // The sign is a bitmap of 6 columns per glyph and 9 rows, stretched over the wall rectangle (so it foreshortens with the wall).
    const signPixel = (s: WallSign, z: number, hh: number, offGlyph: number): Rgb | -1 => {
      if (z < s.z0 || z >= s.z1 || hh < s.h0 || hh >= s.h1) return -1
      const cols = s.glyphs.length * 6 + 1
      const rows = 9
      const c = Math.floor(((z - s.z0) / (s.z1 - s.z0)) * cols)
      const r = Math.floor(((s.h1 - hh) / (s.h1 - s.h0)) * rows)
      if (c === 0 || c === cols - 1 || r === 0 || r === rows - 1) return mixRgb(s.col, BLACK, r === rows - 1 || c === cols - 1 ? 0.65 : 0.45)
      const gi = Math.floor((c - 1) / 6)
      const gc = (c - 1) % 6
      const gr = r - 1
      if (gc < 5 && gr >= 0 && gr < 7 && GLYPHS[s.glyphs[gi]][gr][gc] === '#') {
        if (gi === offGlyph) return mixRgb(s.col, BLACK, 0.6)
        // a hot core with the saturated tube colour on the lower edge of each stroke
        const below = gr < 6 ? GLYPHS[s.glyphs[gi]][gr + 1][gc] : '.'
        return below === '#' ? s.hot : s.col
      }
      return rgb('0a0618')
    }

    // ---------- one wall pixel ----------
    const wallColour = (side: Side, x: number, y: number, s: number, hh: number): Rgb => {
      const z = 1 / s
      let c = wallA
      const fh = (hh - H0) / FH
      const ch = Math.floor(fh)
      const uh = fh - ch
      if (hh < H0) {
        // shopfront: shutters, and a lit doorway
        const sh = Math.floor(z / 0.07)
        c = sh & 1 ? wallA : mixRgb(wallA, wallB, 0.8)
        if (hh > H0 - 3) c = mixRgb(c, VIOLET, 0.18)
        for (const d of doors) {
          if (d.side !== side || z < d.z0 || z >= d.z1) continue
          if (hh >= 1 && hh < 27) {
            c = mixRgb(d.col, BLACK, hh > 14 ? 0.45 : 0.6)
            if (hh > 24 || z < d.z0 + 0.012 || z > d.z1 - 0.012) c = mixRgb(d.col, BLACK, 0.2)
          }
        }
      } else {
        const fz = z / 0.13
        const cz = Math.floor(fz)
        const uz = fz - cz
        if (uh < 0.07) c = wallB
        else if (uz > 0.2 && uz < 0.8 && uh > 0.26 && uh < 0.84) {
          const v = hash2(cz, ch, side === 'L' ? seed : seed + 77)
          const lit = v < 0.14 ? (side === 'L' ? CYAN : PINK) : v < 0.25 ? VIOLET : v < 0.31 ? AMBER : 0
          if (uz < 0.28 || uz > 0.72 || uh < 0.32 || uh > 0.78) c = frameC
          else if (lit) {
            c = mixRgb(lit, BLACK, 0.5)
            if (uh > 0.55) c = mixRgb(c, lit, 0.35)
            if (Math.abs(uz - 0.5) < 0.04 || Math.abs(uh - 0.55) < 0.05) c = mixRgb(c, BLACK, 0.5)
          } else {
            c = winDark
            if (uz + uh * 0.5 > 0.9 && uz + uh * 0.5 < 1.0) c = mixRgb(winDark, VIOLET, 0.16)
          }
        }
      }
      for (const sg of wallSigns) {
        if (sg.side !== side) continue
        const p = signPixel(sg, z, hh, -1)
        if (p !== -1) return p
      }
      // fog: farther walls sink into the violet haze
      const f = fogAt(s, x, y)
      return f > 0 ? mixRgb(c, haze, f * 0.8) : c
    }

    // ---------- the walls and the end of the alley ----------
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x < xfL || x >= xfR) {
          const side: Side = x < xfL ? 'L' : 'R'
          const s = (side === 'L' ? cx - x : x - cx) / L
          if (s <= 0 || s > 1.0001) continue
          const hh = G - (y - vy) / s
          if (hh >= 0 && hh <= H) base.set(x, y, wallColour(side, x, y, s, hh))
        } else if (y >= backTop && y < backBase) {
          // the back wall: flat, far, mostly in the haze
          const u = (x - xfL) / (xfR - xfL)
          const v = (backBase - y) / (backBase - backTop)
          const cwx = Math.floor(u * 15)
          const cwy = Math.floor(v * 11)
          const fu = u * 15 - cwx
          const fv = v * 11 - cwy
          let c = rgb('1b0f45')
          if (fu > 0.3 && fu < 0.7 && fv > 0.3 && fv < 0.7) {
            const hv = hash2(cwx, cwy, seed + 5)
            c = hv < 0.14 ? mixRgb(VIOLET, rgb('1b0f45'), 0.5) : hv < 0.2 ? mixRgb(CYAN, rgb('1b0f45'), 0.55) : rgb('140a35')
          }
          if (y === backTop) c = mixRgb(c, PINK, 0.3)
          base.set(x, y, c)
        }
      }
    }
    // The billboard on the far tower, then the lit doorway at the foot of the back wall.
    {
      const bw = 11
      const bx = Math.round(cx - bw / 2)
      const by = towerTop + 8
      const glyphs = pick(4)
      const bh = glyphs.length * 9 + 3
      glow(base, bx + bw / 2, by + bh / 2, 36, bh * 0.7 + 8, PINK, 0.34, 4, 2.2)
      base.rect(bx, by, bw, bh, rgb('09061a'))
      for (let i = 0; i < bw; i++) {
        base.set(bx + i, by, mixRgb(PINK, BLACK, 0.45))
        base.set(bx + i, by + bh - 1, mixRgb(PINK, BLACK, 0.7))
      }
      for (let j = 0; j < bh; j++) {
        base.set(bx, by + j, mixRgb(PINK, BLACK, 0.5))
        base.set(bx + bw - 1, by + j, mixRgb(PINK, BLACK, 0.7))
      }
      glyphs.forEach((k, i) => {
        for (let j = 0; j < 7; j++) for (let q = 0; q < 5; q++) if (GLYPHS[k][j][q] === '#') base.set(bx + 3 + q, by + 2 + i * 9 + j, q === 0 || (j + q) % 3 === 0 ? PINK : PINK_HOT)
      })
      const dw = 10
      const dx = Math.round(cx - dw / 2)
      base.rect(dx, backBase - 14, dw, 14, mixRgb(AMBER, BLACK, 0.55))
      base.rect(dx + 1, backBase - 13, dw - 2, 5, mixRgb(AMBER, BLACK, 0.2))
      glow(base, cx, backBase - 6, 16, 12, AMBER, 0.34, 4, 2.2)
    }

    // ---------- the ground: street, sidewalks, curbs ----------
    const manhole = { X: 28, z: 1.7 }
    // world X, world z, radius X, radius z
    const puddlesW: [number, number, number, number][] = [
      [-34, 1.45, 30, 0.12],
      [20, 1.3, 36, 0.1],
      [-6, 2.1, 24, 0.14],
      [44, 1.9, 22, 0.1],
      [-60, 2.2, 14, 0.12],
    ]
    const inPuddle = (X: number, z: number) => puddlesW.some(([px, pz, rx, rz]) => ((X - px) / rx) ** 2 + ((z - pz) / rz) ** 2 <= 1)
    const groundColour = (x: number, y: number): Rgb => {
      const s = (y - vy) / G
      const X = (x - cx) / s
      const z = 1 / s
      const aX = Math.abs(X)
      let c: Rgb
      if (aX > L - SW) {
        // sidewalk slabs
        c = sidewalk
        // a seam is the row where the slab index changes (a 1 px line, never aliased)
        if (Math.floor(z / 0.1) !== Math.floor(G / Math.max(0.5, y - 1 - vy) / 0.1)) c = mixRgb(sidewalk, asphalt, 0.5)
        if (aX < L - SW + 2.2) c = curb
      } else {
        c = asphalt
        // the centre dashes
        if (aX < 1 && Math.floor(z / 0.07) % 3 === 0) c = mixRgb(asphalt, rgb('4a5488'), 0.5)
        // a manhole
        const mx = (X - manhole.X) / 9
        const mz = (z - manhole.z) / 0.045
        const md = mx * mx + mz * mz
        if (md < 1) c = md > 0.62 ? mixRgb(asphalt, curb, 0.6) : mixRgb(asphalt, BLACK, 0.4)
      }
      const f = fogAt(s, x, y)
      return f > 0 ? mixRgb(c, haze, f * 0.6) : c
    }
    for (let y = vy + 1; y < h; y++) {
      for (let x = 0; x < w; x++) if (y >= baseLine(x)) base.set(x, y, groundColour(x, y))
    }

    // ---------- fire escapes, pipes, an AC unit: dark silhouettes with a rim of neon ----------
    const poly = (pts: [number, number][], c: Rgb) => {
      let lo = Infinity
      let hi = -Infinity
      for (const p of pts) {
        lo = Math.min(lo, p[1])
        hi = Math.max(hi, p[1])
      }
      for (let y = Math.max(0, Math.floor(lo)); y <= Math.min(h - 1, Math.ceil(hi)); y++) {
        const xs: number[] = []
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i]
          const b = pts[(i + 1) % pts.length]
          if ((a[1] <= y + 0.5 && b[1] > y + 0.5) || (b[1] <= y + 0.5 && a[1] > y + 0.5)) xs.push(a[0] + ((y + 0.5 - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
        }
        xs.sort((p, q) => p - q)
        for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.round(xs[i]); x < Math.round(xs[i + 1]); x++) base.set(x, y, c)
      }
    }
    const fireEscape = (side: Side, sA: number, sB: number, floors: number, rim: Rgb, firstFloor: number, e: number) => {
      const sgn = side === 'L' ? 1 : -1
      const out = (s: number) => sx(side, s) + sgn * e * s
      const rimC = mixRgb(rim, BLACK, 0.4)
      for (let k = 0; k < floors; k++) {
        const hp = H0 + FH * (firstFloor + k) - 2
        const yA = sy(hp, sA)
        const yB = sy(hp, sB)
        poly(
          [
            [sx(side, sA), yA],
            [sx(side, sB), yB],
            [out(sB), yB + 2.4 * sB],
            [out(sA), yA + 2.4 * sA],
          ],
          iron,
        )
        line1(base, out(sA), yA - 0.5 * sA, out(sB), yB - 0.5 * sB, rimC)
        // railing
        const rA = sy(hp + 9, sA)
        const rB = sy(hp + 9, sB)
        line1(base, out(sA), rA, out(sB), rB, iron)
        line1(base, sx(side, sA), rA, sx(side, sB), rB, iron)
        const n = 9
        for (let i = 0; i <= n; i++) {
          const s = sA + ((sB - sA) * i) / n
          line1(base, out(s), sy(hp, s), out(s), sy(hp + 9, s), iron)
        }
        // stairs up to the next platform, alternating ends
        if (k < floors - 1) {
          const from = k % 2 === 0 ? sA : sB
          const to = k % 2 === 0 ? sB : sA
          const sa = from + (to - from) * 0.08
          const sb = from + (to - from) * 0.92
          const y0 = sy(hp, sa)
          const y1 = sy(hp + FH, sb)
          line1(base, out(sa), y0, out(sb), y1, iron)
          line1(base, out(sa), y0 - 1, out(sb), y1 - 1, rimC)
          line1(base, out(sa), sy(hp + 9, sa), out(sb), sy(hp + FH + 9, sb), iron)
          for (let i = 1; i < 6; i++) {
            const t = i / 6
            const s = sa + (sb - sa) * t
            line1(base, out(s), sy(hp + FH * t, s), out(s), sy(hp + FH * t + 9, s), iron)
          }
        }
      }
    }
    fireEscape('L', 0.92, 0.55, 4, PINK, 0, 11)
    fireEscape('R', 0.82, 0.46, 4, CYAN, 1, 10)

    // pipes down the walls and conduits along them
    const pipe = (side: Side, s: number, c: Rgb) => {
      const x = Math.round(sx(side, s))
      for (let y = 0; y < h; y++) if (y < baseLine(x) + 1) base.set(x, y, c)
    }
    pipe('L', 0.97, iron)
    pipe('L', 0.4, rgb('080b1c'))
    pipe('R', 0.95, iron)
    pipe('R', 0.36, rgb('080b1c'))
    for (const [side, hh] of [['L', 118], ['R', 104]] as const) line1(base, sx(side, 1), sy(hh, 1), sx(side, sF + 0.02), sy(hh, sF + 0.02), iron)
    // an AC unit on the right wall
    {
      const side: Side = 'R'
      const sA = 0.7
      const sB = 0.62
      const hh0 = H0 + FH * 2 + 6
      poly(
        [
          [sx(side, sA), sy(hh0 + 10, sA)],
          [sx(side, sB), sy(hh0 + 10, sB)],
          [sx(side, sB), sy(hh0, sB)],
          [sx(side, sA), sy(hh0, sA)],
        ],
        iron,
      )
      for (let i = 0; i < 4; i++) {
        const s = sA - ((sA - sB) * (i + 0.5)) / 4
        line1(base, sx(side, s), sy(hh0 + 8, s), sx(side, s), sy(hh0 + 2, s), mixRgb(wallB, CYAN, 0.2))
      }
    }

    // ---------- blade signs, hung out from the walls (front-facing, like the glyphs they are) ----------
    const blades: Blade[] = [
      { side: 'L', s: portrait ? 0.78 : 0.74, h0: H0 + FH * 3 + 8, glyphs: pick(5), col: PINK, hot: PINK_HOT, flicker: 2 },
      { side: 'R', s: portrait ? 0.6 : 0.58, h0: H0 + FH * 3 + 4, glyphs: pick(4), col: CYAN, hot: CYAN_HOT, flicker: -1 },
    ]
    const bladePos = (b: Blade) => {
      const bw = 11
      const bh = b.glyphs.length * 9 + 3
      const x = b.side === 'L' ? Math.round(sx('L', b.s) + 2) : Math.round(sx('R', b.s) - 2 - bw)
      const y = Math.round(sy(b.h0, b.s) - bh)
      return { x, y, bw, bh }
    }
    const drawBlade = (r: Raster, b: Blade, offGlyph: number) => {
      const { x, y, bw, bh } = bladePos(b)
      r.rect(x, y, bw, bh, rgb('09061a'))
      for (let i = 0; i < bw; i++) {
        r.set(x + i, y, mixRgb(b.col, BLACK, 0.45))
        r.set(x + i, y + bh - 1, mixRgb(b.col, BLACK, 0.7))
      }
      for (let j = 0; j < bh; j++) {
        r.set(x, y + j, mixRgb(b.col, BLACK, 0.5))
        r.set(x + bw - 1, y + j, mixRgb(b.col, BLACK, 0.7))
      }
      b.glyphs.forEach((k, i) => {
        for (let j = 0; j < 7; j++) {
          for (let q = 0; q < 5; q++) {
            if (GLYPHS[k][j][q] !== '#') continue
            if (i === offGlyph) r.set(x + 3 + q, y + 2 + i * 9 + j, mixRgb(b.col, BLACK, 0.6))
            else r.set(x + 3 + q, y + 2 + i * 9 + j, q === 0 || (j + q) % 3 === 0 ? b.col : b.hot)
          }
        }
      })
    }
    // Light first, so it does not wash the signs: the blades glow, then every wall sign.
    for (const b of blades) {
      const { x, y, bw, bh } = bladePos(b)
      glow(base, x + bw / 2, y + bh / 2, 26, bh * 0.6 + 6, b.col, 0.34, 4, 2.2)
    }
    for (const sg of wallSigns) {
      const s = 1 / ((sg.z0 + sg.z1) / 2)
      glow(base, sx(sg.side, s), sy((sg.h0 + sg.h1) / 2, s), 10 + 14 * s, 8 + 10 * s, sg.col, 0.34, 4, 2.2)
    }
    // re-draw the wall signs over their own glow
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x >= xfL && x < xfR) continue
        const side: Side = x < xfL ? 'L' : 'R'
        const s = (side === 'L' ? cx - x : x - cx) / L
        if (s <= sF - 0.01 || s > 1) continue
        const hh = G - (y - vy) / s
        if (hh < 0 || hh > H) continue
        for (const sg of wallSigns) {
          if (sg.side !== side) continue
          const p = signPixel(sg, 1 / s, hh, -1)
          if (p !== -1) base.set(x, y, p)
        }
      }
    }
    for (const b of blades) {
      const { x, y } = bladePos(b)
      line1(base, b.side === 'L' ? x - 2 : x + 12, y + 3, b.side === 'L' ? x : x + 11, y + 3, iron)
      drawBlade(base, b, -1)
    }

    // ---------- street furniture: a lamp, a dumpster, bags ----------
    const proj = (X: number, z: number) => {
      const s = 1 / z
      return { x: cx + X * s, y: vy + G * s, s }
    }
    {
      const p = proj(-(L - 6), 1.55)
      const top = Math.round(p.y - 64 * p.s)
      base.rect(Math.round(p.x), top, 2, Math.round(p.y - top), iron)
      base.rect(Math.round(p.x), top, 9, 2, iron)
      glow(base, p.x + 8, top + 4, 20, 18, CYAN, 0.34, 4, 2.2)
      base.rect(Math.round(p.x) + 6, top + 2, 4, 2, CYAN_HOT)
      glow(base, p.x + 8, p.y + 3, 20, 5, CYAN, 0.34, 4, 2.2)
    }
    {
      const p = proj(L - 18, 1.36)
      const dw = Math.round(30 * p.s)
      const dh = Math.round(15 * p.s)
      const x0 = Math.round(p.x - dw / 2)
      const y0 = Math.round(p.y - dh)
      base.rect(x0, y0, dw, dh, rgb('070a1a'))
      base.rect(x0 - 1, y0 - 2, dw + 2, 3, rgb('0b1128'))
      base.rect(x0 - 1, y0 - 2, dw + 2, 1, mixRgb(CYAN, BLACK, 0.3))
      for (let i = 0; i < 4; i++) base.rect(x0 + 3 + i * Math.round(dw / 4.5), y0 + 3, 1, dh - 5, rgb('040613'))
      base.rect(x0 + dw + 1, y0 + dh - 4, 5, 4, rgb('0a0e22'))
      base.set(x0 + dw + 3, y0 + dh - 4, mixRgb(PINK, BLACK, 0.4))
    }
    {
      const p = proj(-(L - 14), 1.28)
      base.rect(Math.round(p.x), Math.round(p.y - 9), 10, 9, rgb('0b1028'))
      base.rect(Math.round(p.x), Math.round(p.y - 9), 10, 1, mixRgb(PINK, BLACK, 0.4))
      base.rect(Math.round(p.x) + 12, Math.round(p.y - 5), 7, 5, rgb('0a0e22'))
      base.set(Math.round(p.x) + 14, Math.round(p.y - 6), mixRgb(PINK, BLACK, 0.5))
    }

    // ---------- wires across the alley ----------
    const wire = (y0: number, y1: number, sag: number, x0: number, x1: number) => {
      let px = x0
      let py = y0
      for (let x = x0; x <= x1; x++) {
        const t = (x - x0) / (x1 - x0)
        const y = Math.round(y0 + (y1 - y0) * t + sag * 4 * t * (1 - t))
        line1(base, px, py, x, y, iron)
        px = x
        py = y
      }
    }
    const wx0 = Math.round(sx('L', 0.62))
    const wx1 = Math.round(sx('R', 0.62))
    wire(Math.round(sy(H0 + FH * 5, 0.62)), Math.round(sy(H0 + FH * 5 - 6, 0.62)), 9, wx0, wx1)
    wire(Math.round(sy(H0 + FH * 4, 0.62)), Math.round(sy(H0 + FH * 4 - 4, 0.62)), 11, wx0, wx1)

    // ---------- wet street: reflections ----------
    const upper = new Raster(w, h)
    upper.copyFrom(base)
    for (let y = vy + 1; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const b = baseLine(x)
        if (y < b) continue
        const s = (y - vy) / G
        const X = (x - cx) / s
        const wet = inPuddle(X, 1 / s)
        const walk = Math.abs(X) > L - SW
        const depth = y - b
        const jx = Math.round(Math.sin(y * 0.8 + x * 0.05) * (wet ? 0.9 : 1.2))
        const ys = Math.round(2 * b - y)
        if (ys < 0 || depth > 90) continue
        const src = upper.get(x + jx, ys)
        const under = base.get(x, y)
        if (wet) {
          base.set(x, y, mixRgb(under, src, 0.78))
        } else {
          // light only: the brighter the source, the stronger the streak, so dark wall texture leaves no stipple on the road
          const k = clamp01((lum(src) - 0.18) / 0.3) * (walk ? 0.3 : 0.95) * (1 - depth / 130)
          if (k > 0.05) base.set(x, y, add(under, src, k))
        }
      }
    }
    // the sheen on a puddle's rim
    for (const [px, pz, rx, rz] of puddlesW) {
      for (let a = 0; a < 40; a++) {
        const th = (a / 40) * Math.PI * 2
        const p = proj(px + Math.cos(th) * rx, pz + Math.sin(th) * rz)
        if (bayer(Math.round(p.x), Math.round(p.y)) < 0.45) blendPx(base, Math.round(p.x), Math.round(p.y), VIOLET_HOT, 0.22)
      }
    }

    // ---------- the flicker, steam, rain, splashes ----------
    const flickerBlade = blades[0]
    const flickerWall = wallSigns.findIndex((s) => s.flicker >= 0)
    const steamP = proj(manhole.X, manhole.z)
    const steam = Array.from({ length: 6 }, (_, i) => ({ phase: i / 6, drift: (rng() - 0.5) * 8 }))
    const drawSteam = (r: Raster, t: number) => {
      for (const sp of steam) {
        const p = mod(t * 0.2 + sp.phase, 1)
        const x = steamP.x + sp.drift * p + Math.sin(p * 6 + sp.phase * 9) * 2
        const y = steamP.y - 2 - p * 30
        const rad = 2 + p * 5
        for (let yy = -rad; yy <= rad; yy++) {
          for (let xx = -rad; xx <= rad; xx++) {
            if (xx * xx + yy * yy > rad * rad) continue
            const X = Math.round(x + xx)
            const Y = Math.round(y + yy)
            if (bayer(X, Y) < (1 - p) * 0.4) blendPx(r, X, Y, rgb('c2b4ff'), 0.4)
          }
        }
      }
    }
    interface Drop {
      x: number
      y: number
      v: number
      len: number
      far: boolean
    }
    const drops: Drop[] = []
    const nDrops = Math.round((w * h) / 260)
    for (let i = 0; i < nDrops; i++) {
      const far = rng() < 0.6
      drops.push({ x: rng() * (w + 60), y: rng() * (h + 10), v: far ? 70 + rng() * 30 : 120 + rng() * 40, len: far ? 3 + Math.floor(rng() * 2) : 5 + Math.floor(rng() * 4), far })
    }
    const slope = 0.3
    const rainCol = rgb('b9c6ff')
    const drawDrop = (r: Raster, d: Drop, t: number) => {
      const p = mod(d.y + d.v * t, h + 10 + d.len)
      const x = d.x - slope * p
      for (let i = 0; i < d.len; i++) {
        const a = (d.far ? 0.2 : 0.4) * (0.5 + (0.5 * (i + 1)) / d.len)
        blendPx(r, mod(Math.round(x - slope * i), w), Math.round(p - d.len + i), rainCol, a)
      }
    }
    const splashes = Array.from({ length: Math.round(w / 14) }, () => {
      const z = 1.1 + rng() * 1.3
      const X = (rng() - 0.5) * (L - SW) * 1.8
      return { ...proj(X, z), rate: 0.9 + rng() * 0.9, phase: rng() }
    })
    const drawSplash = (r: Raster, s: (typeof splashes)[number], t: number) => {
      const p = mod(t * s.rate + s.phase, 1)
      if (p > 0.55) return
      const rad = (0.8 + p * 5) * (0.6 + s.s * 0.4)
      for (let a = 0; a < 10; a++) {
        const th = (a / 10) * Math.PI * 2
        blendPx(r, Math.round(s.x + Math.cos(th) * rad), Math.round(s.y + Math.sin(th) * rad * 0.35), rainCol, 0.5 * (1 - p / 0.55))
      }
    }

    // the flickering wall sign: re-draw its pixels with one glyph dimmed
    const redrawWallSign = (r: Raster, idx: number, off: number) => {
      const sg = wallSigns[idx]
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (x >= xfL && x < xfR) continue
          const side: Side = x < xfL ? 'L' : 'R'
          if (side !== sg.side) continue
          const s = (side === 'L' ? cx - x : x - cx) / L
          if (s <= 0 || s > 1) continue
          const p = signPixel(sg, 1 / s, G - (y - vy) / s, off)
          if (p !== -1) r.set(x, y, p)
        }
      }
    }

    return {
      w,
      h,
      animated: true,
      frame(r, t) {
        r.copyFrom(base)
        drawSteam(r, t)
        if (t > 0) {
          // the pink blade's third glyph blinks twice every ~9 s, and a wall sign now and then
          const c = mod(t, 9.3)
          if ((c > 6.1 && c < 6.3) || (c > 6.6 && c < 6.75)) drawBlade(r, flickerBlade, flickerBlade.flicker)
          const c2 = mod(t + 4, 13.1)
          if ((c2 > 9.2 && c2 < 9.35) || (c2 > 9.5 && c2 < 9.6)) redrawWallSign(r, flickerWall, wallSigns[flickerWall].flicker)
        }
        for (const s of splashes) drawSplash(r, s, t)
        for (const d of drops) drawDrop(r, d, t)
      },
    }
  },
})
