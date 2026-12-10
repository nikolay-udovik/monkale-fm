// "sakura-dusk": an original pixel-art scene. A pastel dusk sky with a moon and stars, a far city skyline with a few lit windows,
// a cherry-blossom tree on the left and a few petals drifting down. Everything is drawn in code from the Theme's colours.
// Calm on purpose: the only motion is slow petals and a few twinkling stars, so it is cheap at 12 fps and fine as one still frame.
import { luminance } from '../../../themes/palette'
import { Raster, bayer, hash2, hexToRgb, makeRng, mixRgb, type Rgb } from '../raster'
import { defineScene, type SceneOptions } from './types'

const BLACK = 0x000000
const WHITE = 0xffffff
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

interface Star {
  x: number
  y: number
  /** 0 dim, 1 mid, 2 bright */
  level: number
  /** Twinkle: how fast, where in the cycle, and whether it twinkles at all. */
  speed: number
  phase: number
  twinkle: boolean
  /** A plus-shaped sparkle instead of a dot. */
  cross: boolean
}

interface Petal {
  x0: number
  y0: number
  vx: number
  vy: number
  amp: number
  freq: number
  phase: number
  near: boolean
}

interface Puff {
  x: number
  y: number
  r: number
}

function skyColours(t: SceneOptions['tokens']) {
  const bg = hexToRgb(t.bg)
  const muted = hexToRgb(t.muted)
  // A light Theme still gets a dusk: the base is a dark shade of its muted colour.
  const dark = luminance(t.bg) < 0.3
  const base = dark ? bg : mixRgb(muted, BLACK, 0.62)
  const pink = hexToRgb(t.accent)
  const cyan = hexToRgb(t.accent2)
  const warm = hexToRgb(t.warn)
  const light = dark ? hexToRgb(t.fg) : 0xfff2f6
  return { base, lav: muted, pink, cyan, warm, light }
}

export default defineScene({
  id: 'sakura-dusk',
  label: 'cherry-blossom dusk',
  create({ w, h, seed, tokens }) {
    const c = skyColours(tokens)
    const u = Math.min(w, h) / 180 // one unit = one pixel of the 320x180 reference
    const rng = makeRng(seed ^ 0x5a4b3c2d)

    // ---------- layout ----------
    const groundTop = Math.round(h - clampN(h * 0.17, 24, 36 * u))
    const cityBase = groundTop + Math.round(4 * u)
    const portrait = h > w
    const treeX = Math.round(w * (portrait ? 0.24 : 0.2))
    const treeH = Math.min(h * 0.66, 140 * u)
    const moonX = Math.round(w * (portrait ? 0.72 : 0.75))
    const moonY = Math.round(portrait ? h * 0.14 : h * 0.22)
    const moonR = Math.round(10 * u)

    // ---------- palette ----------
    const sky = {
      top: mixRgb(c.base, BLACK, 0.3),
      a: mixRgb(c.base, c.lav, 0.2),
      b: mixRgb(c.base, c.lav, 0.5),
      c: mixRgb(mixRgb(c.lav, c.pink, 0.5), c.base, 0.35),
      d: mixRgb(mixRgb(c.pink, c.warm, 0.3), c.base, 0.28),
      e: mixRgb(mixRgb(c.warm, c.pink, 0.4), c.base, 0.12),
    }
    const stops: [number, Rgb][] = [
      [0, sky.top],
      [0.3, sky.a],
      [0.55, sky.b],
      [0.76, sky.c],
      [0.91, sky.d],
      [1, sky.e],
    ]
    const NL = 11
    const levels: Rgb[] = []
    for (let i = 0; i < NL; i++) {
      const p = i / (NL - 1)
      let k = 1
      while (k < stops.length - 1 && stops[k][0] < p) k++
      const [p0, c0] = stops[k - 1]
      const [p1, c1] = stops[k]
      levels.push(mixRgb(c0, c1, clamp01((p - p0) / (p1 - p0))))
    }
    const horizonGlow = levels[NL - 1]
    const moonCol = mixRgb(mixRgb(c.light, c.warm, 0.3), WHITE, 0.2)
    const moonShade = mixRgb(moonCol, sky.b, 0.3)
    const farCity = mixRgb(horizonGlow, c.base, 0.5)
    const nearCity = mixRgb(c.base, BLACK, 0.4)
    const nearEdge = mixRgb(nearCity, c.lav, 0.18)
    const ground1 = mixRgb(mixRgb(c.base, c.lav, 0.14), BLACK, 0.38)
    const ground2 = mixRgb(mixRgb(c.base, c.lav, 0.08), BLACK, 0.55)
    const bark = mixRgb(c.base, BLACK, 0.42)
    const barkLit = mixRgb(bark, c.pink, 0.25)
    const bloomDark = mixRgb(mixRgb(c.pink, c.lav, 0.35), c.base, 0.5)
    const bloomMid = mixRgb(c.pink, c.base, 0.12)
    const bloomLight = mixRgb(c.pink, WHITE, 0.45)
    const bloomWhite = mixRgb(c.pink, WHITE, 0.75)
    const winWarm = mixRgb(c.warm, c.light, 0.2)
    const winCyan = mixRgb(c.cyan, c.light, 0.3)
    const petalCol = mixRgb(c.pink, WHITE, 0.5)
    const petalFar = mixRgb(c.pink, c.lav, 0.45)
    const starCols = [mixRgb(sky.b, c.light, 0.45), mixRgb(sky.b, c.light, 0.72), c.light]

    const base = new Raster(w, h)

    // ---------- sky ----------
    for (let y = 0; y < cityBase; y++) {
      const level = (y / cityBase) * (NL - 1)
      const lo = Math.floor(level)
      // Dither only across the middle of each band: calm bands, soft seams.
      const f = clamp01((level - lo - 0.2) / 0.6)
      for (let x = 0; x < w; x++) {
        const k = Math.min(NL - 1, lo + (f > bayer(x, y) ? 1 : 0))
        base.set(x, y, levels[k])
      }
    }

    // ---------- moon ----------
    for (const [r, density] of [
      [moonR + 7 * u, 0.12],
      [moonR + 3.5 * u, 0.3],
    ] as const) {
      for (let y = Math.floor(moonY - r); y <= moonY + r; y++) {
        for (let x = Math.floor(moonX - r); x <= moonX + r; x++) {
          if (Math.hypot(x - moonX, y - moonY) <= r && bayer(x, y) < density) base.set(x, y, mixRgb(base.get(x, y), moonCol, 0.22))
        }
      }
    }
    base.disc(moonX, moonY, moonR, moonCol)
    // Craters and the shaded limb (the light comes from the upper right, so the shadow sits lower left).
    for (const [dx, dy, r] of [
      [-0.35, -0.2, 0.28],
      [0.2, 0.35, 0.2],
      [-0.05, 0.55, 0.14],
      [0.4, -0.35, 0.13],
    ] as const) {
      base.disc(moonX + dx * moonR, moonY + dy * moonR, Math.max(1, r * moonR), moonShade)
    }
    for (let y = moonY - moonR; y <= moonY + moonR; y++) {
      for (let x = moonX - moonR; x <= moonX + moonR; x++) {
        const d = Math.hypot(x - moonX, y - moonY)
        if (d > moonR - 2 && d <= moonR && x - moonX + (moonY - y) < -moonR * 0.55 && bayer(x, y) < 0.55) base.set(x, y, moonShade)
      }
    }

    // ---------- stars ----------
    const stars: Star[] = []
    const nStars = Math.round((w * h) / 800)
    const starZone = cityBase * 0.62
    for (let i = 0; i < nStars * 4 && stars.length < nStars; i++) {
      const x = Math.floor(rng() * w)
      const y = Math.floor(rng() * starZone)
      // Keep clear of the moon and its glow.
      if (Math.hypot(x - moonX, y - moonY) < moonR + 9 * u) continue
      // More stars high up, fewer low in the glow.
      if (rng() > 1.15 - y / starZone) continue
      const level = rng() < 0.12 ? 2 : rng() < 0.45 ? 1 : 0
      stars.push({
        x,
        y,
        level,
        speed: 0.9 + rng() * 1.6,
        phase: rng() * Math.PI * 2,
        twinkle: rng() < 0.4,
        cross: level === 2 && rng() < 0.55,
      })
    }
    const starLevel = (s: Star, t: number): number => {
      if (!s.twinkle) return s.level
      // Mostly at its own level; for a moment each cycle it dims by one or two steps.
      const v = Math.sin(t * s.speed + s.phase)
      return Math.max(0, s.level - (v > 0.92 ? 2 : v > 0.7 ? 1 : 0))
    }
    const drawStar = (r: Raster, s: Star, t: number) => {
      const lv = starLevel(s, t)
      const col = starCols[lv]
      r.set(s.x, s.y, col)
      if (s.cross && lv >= 1) {
        const arm = lv === 2 ? mixRgb(sky.b, c.light, 0.4) : mixRgb(sky.b, c.light, 0.25)
        r.set(s.x - 1, s.y, arm)
        r.set(s.x + 1, s.y, arm)
        r.set(s.x, s.y - 1, arm)
        r.set(s.x, s.y + 1, arm)
      }
    }
    for (const s of stars) drawStar(base, s, 0)

    // ---------- far skyline ----------
    const farTop = new Int32Array(w).fill(cityBase)
    {
      let x = -4
      while (x < w) {
        const bw = Math.round((5 + rng() * 8) * u)
        const bh = Math.round((14 + rng() * 20) * u)
        const top = cityBase - bh
        base.rect(x, top, bw, bh + 1, farCity)
        if (rng() < 0.35) base.rect(x + 1, top - 2, Math.max(1, bw - 3), 2, farCity) // a setback
        if (rng() < 0.22) base.rect(x + (bw >> 1), top - Math.round(5 * u), 1, Math.round(5 * u), farCity) // an antenna
        for (let i = Math.max(0, x); i < Math.min(w, x + bw); i++) farTop[i] = Math.min(farTop[i], top)
        x += bw + (rng() < 0.3 ? 1 : 0)
      }
    }
    // A slim lattice tower, hazy like the far layer.
    {
      const tx = Math.round(w * (portrait ? 0.55 : 0.58))
      const th = Math.round(66 * u)
      for (let i = 0; i <= th; i++) {
        const half = Math.max(0, Math.round(((th - i) / th) * 7 * u))
        const y = cityBase - i
        base.set(tx - half, y, farCity)
        base.set(tx + half, y, farCity)
        if (i % Math.max(5, Math.round(7 * u)) === 0) for (let k = -half; k <= half; k++) base.set(tx + k, y, farCity)
      }
      base.rect(tx - 4, cityBase - Math.round(th * 0.55), 9, 3, farCity)
      base.rect(tx - 2, cityBase - Math.round(th * 0.8), 5, 2, farCity)
      base.rect(tx, cityBase - th - 6, 1, 7, farCity)
      base.set(tx, cityBase - th - 7, mixRgb(c.pink, c.base, 0.1))
    }

    // ---------- near skyline, with a few lit windows ----------
    {
      let x = Math.round(-6 * u)
      while (x < w) {
        const bw = Math.round((8 + rng() * 12) * u)
        const bh = Math.round((14 + rng() * 26) * u)
        const top = cityBase - bh
        base.rect(x, top, bw, bh + 2, nearCity)
        base.rect(x, top, bw, 1, nearEdge) // a lit roof edge
        if (rng() < 0.4) base.rect(x + 2, top - 3, Math.max(2, bw - 5), 3, nearCity)
        if (rng() < 0.3) base.rect(x + Math.round(bw * 0.7), top - Math.round(7 * u), 1, Math.round(7 * u), nearCity)
        // Windows: 2x2 cells every 4 px, a few of them lit.
        for (let wy = top + 4; wy < cityBase - 2; wy += 4) {
          for (let wx = x + 2; wx < x + bw - 2; wx += 4) {
            const hv = hash2(wx, wy, seed)
            if (hv < 0.075) base.rect(wx, wy, 2, 2, winWarm)
            else if (hv < 0.095) base.rect(wx, wy, 2, 2, winCyan)
          }
        }
        x += bw + Math.round((rng() < 0.55 ? 6 + rng() * 22 : 1) * u)
      }
    }
    // The skyline settles into the horizon glow.
    for (let y = cityBase - 7; y < cityBase; y++) {
      for (let x = 0; x < w; x++) {
        if (bayer(x, y) < ((y - (cityBase - 7)) / 7) * 0.5) base.set(x, y, mixRgb(base.get(x, y), horizonGlow, 0.3))
      }
    }

    // ---------- ground ----------
    const ridge = (x: number) => groundTop + 2 * Math.sin(x * 0.031) + 1.5 * Math.sin(x * 0.083 + 1.3)
    for (let x = 0; x < w; x++) {
      const gy = Math.round(ridge(x))
      for (let y = gy; y < h; y++) base.set(x, y, ground1)
      // The second, darker hill in front.
      const fy = Math.round(groundTop + 11 * u + 2.4 * Math.sin(x * 0.02 + 2.1) + Math.sin(x * 0.07))
      for (let y = fy; y < h; y++) base.set(x, y, ground2)
      if (hash2(x, 7, seed) < 0.16) base.set(x, gy - 1, mixRgb(ground1, c.cyan, 0.12)) // grass tips
    }

    // ---------- tree ----------
    const treeBaseY = h
    const puffs: Puff[] = []
    const limbs: [number, number, number, number, number][] = []
    const grow = (x: number, y: number, ang: number, len: number, thick: number, depth: number) => {
      let cx = x
      let cy = y
      let a = ang
      const seg = 3
      for (let k = 0; k < seg; k++) {
        a += (rng() - 0.5) * 0.42
        const nx = cx + (Math.cos(a) * len) / seg
        const ny = cy + (Math.sin(a) * len) / seg
        limbs.push([cx, cy, nx, ny, thick * (1 - (k * 0.12) / seg)])
        cx = nx
        cy = ny
      }
      const high = cy < treeBaseY - treeH * 0.5
      if (high && (depth >= 4 || (depth >= 2 && rng() < 0.45))) puffs.push({ x: cx, y: cy, r: (depth >= 4 ? 12 : 10) * u * (0.8 + rng() * 0.4) })
      if (depth >= 4) return
      const kids = depth === 0 ? 3 : rng() < 0.7 ? 2 : 3
      for (let i = 0; i < kids; i++) {
        let na = a + (i - (kids - 1) / 2) * (0.4 + rng() * 0.25) + (rng() - 0.5) * 0.25
        // Branches fan out within about 55 degrees of straight up.
        na = Math.max(-Math.PI / 2 - 0.95, Math.min(-Math.PI / 2 + 0.95, na))
        grow(cx, cy, na, len * (depth === 0 ? 0.85 : 0.7 + rng() * 0.08), thick * 0.66, depth + 1)
      }
    }
    grow(treeX, treeBaseY, -Math.PI / 2 + 0.12, treeH * 0.4, 7.6 * u, 0)

    for (const [x0, y0, x1, y1, th] of limbs) base.line(x0, y0, x1, y1, Math.max(0.5, th * 0.58), bark)
    for (const [x0, y0, x1, y1, th] of limbs) if (th >= 2.6) base.line(x0 + 1, y0, x1 + 1, y1, 0.5, barkLit)

    // Canopy: one dark silhouette across all puffs, then the mid tone and the highlights, so clusters merge into one mass.
    const cloud: Puff[] = []
    for (const p of puffs) {
      const n = 5
      for (let i = 0; i < n; i++) {
        const a = rng() * Math.PI * 2
        const d = rng() * p.r * 0.75
        cloud.push({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d * 0.8, r: p.r * (0.5 + rng() * 0.3) })
      }
    }
    cloud.forEach((p, i) => base.disc(p.x, p.y, p.r, bloomDark, 1.4, seed + i))
    cloud.forEach((p, i) => base.disc(p.x + 1, p.y - 1, p.r * 0.84, bloomMid, 1.4, seed + 977 + i))
    cloud.forEach((p, i) => base.disc(p.x + 2 * u, p.y - 2.4 * u, p.r * 0.5, bloomLight, 1.2, seed + 1999 + i))
    // Blossom speckle and a few stray flowers around the rim.
    for (const p of cloud) {
      for (let i = 0; i < 5; i++) {
        const a = rng() * Math.PI * 2
        const d = rng() * p.r * 0.8
        const x = Math.round(p.x + Math.cos(a) * d)
        const y = Math.round(p.y + Math.sin(a) * d)
        const col = rng() < 0.3 ? bloomWhite : rng() < 0.85 ? bloomLight : bloomDark
        base.set(x, y, col)
      }
    }
    for (const p of puffs) {
      for (let i = 0; i < 5; i++) {
        const a = rng() * Math.PI * 2
        const d = p.r * (1.0 + rng() * 0.6)
        base.set(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, rng() < 0.5 ? bloomMid : bloomLight)
      }
    }
    // Fallen petals under the tree, thinning out with distance.
    for (let i = 0; i < Math.round(60 * u); i++) {
      const x = Math.round(treeX + (rng() + rng() + rng() - 1.5) * 90 * u)
      const y = Math.round(groundTop + 3 + rng() * (h - groundTop - 3))
      if (x < 0 || x >= w || y >= h) continue
      base.set(x, y, rng() < 0.4 ? petalCol : petalFar)
      if (rng() < 0.3) base.set(x + 1, y, petalFar)
    }

    // Stars hidden by the skyline, the moon or the tree stay out of the animation.
    const live = stars.filter((s) => s.twinkle || s.cross).filter((s) => base.get(s.x, s.y) === starCols[starLevel(s, 0)])

    // ---------- petals ----------
    const petals: Petal[] = []
    const nPetals = Math.max(12, Math.round((w * h) / 1400))
    const loopW = w + 24
    const loopH = h + 24
    for (let i = 0; i < nPetals; i++) {
      const near = rng() < 0.3
      // Most petals start around the tree and drift right with the breeze.
      const x0 = rng() < 0.6 ? treeX + (rng() - 0.3) * 120 * u : rng() * loopW
      petals.push({
        x0,
        y0: rng() * loopH,
        vx: (near ? 5 : 3) + rng() * 4,
        vy: (near ? 9 : 5) + rng() * 5,
        amp: 2 + rng() * 5,
        freq: 0.3 + rng() * 0.45,
        phase: rng() * Math.PI * 2,
        near,
      })
    }
    const mod = (v: number, m: number) => ((v % m) + m) % m
    const drawPetal = (r: Raster, p: Petal, t: number) => {
      const x = Math.round(mod(p.x0 + p.vx * t + p.amp * Math.sin(p.freq * t + p.phase), loopW) - 12)
      const y = Math.round(mod(p.y0 + p.vy * t, loopH) - 12)
      if (x < 0 || y < 0 || x >= w || y >= h || y >= groundTop + 14) return
      const flip = Math.floor(t * 1.1 + p.phase) & 1
      const col = p.near ? petalCol : petalFar
      r.set(x, y, col)
      if (p.near) {
        r.set(flip ? x : x + 1, flip ? y + 1 : y, col)
        if (flip) r.set(x + 1, y + 1, mixRgb(col, c.pink, 0.4))
      } else if (flip) r.set(x + 1, y, mixRgb(col, c.base, 0.3))
    }

    return {
      w,
      h,
      animated: true,
      frame(r, t) {
        r.copyFrom(base)
        if (t === 0) {
          for (const p of petals) drawPetal(r, p, 0)
          return
        }
        for (const s of live) drawStar(r, s, t)
        for (const p of petals) drawPetal(r, p, t)
      },
    }
  },
})

function clampN(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}
