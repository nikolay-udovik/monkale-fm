// "snowfall": an original pixel-art scene. A snowy winter night: a deep blue sky with a moon and stars, dark pines on the horizon, a small
// village with snow-covered roofs and warm amber windows, and a decorated Christmas tree in the foreground whose lights twinkle cell by
// cell. Falling snow in three parallax layers. Everything is drawn in code from the Theme's colours (night blue from bg, snow white
// from fg, amber from warn, red from error, green from accent2). No words, no logos, no people.
// Composition: the sky is quiet, the tree is at the left edge and the houses and pines sit low, so the centre stays readable under panels.
// Motion, like sakura-dusk, is a pure function of t: snow positions and light states come from t alone. t = 0 is the still frame
// (the snow hangs in the air), which is also what reduced motion and a phone show. The snow lives in a preallocated pool of typed
// arrays (`makeSnow`): drawing a frame allocates nothing.
import { Raster, bayer, hash2, makeRng, mixRgb as mx, type Rgb } from '../raster'
import { BLACK, WHITE, blendPx, ellipse, fillPoly, glow, rgb, skyGradient } from './kit'
import { defineScene } from './types'

export interface SnowPool {
  /** Number of flakes. Fixed for the life of the pool. */
  readonly n: number
  readonly x0: Float32Array
  readonly y0: Float32Array
  readonly vy: Float32Array
  readonly vx: Float32Array
  readonly amp: Float32Array
  readonly freq: Float32Array
  readonly phase: Float32Array
  readonly layer: Uint8Array
}

/** How many flakes a w x h scene gets: about one per 330 px in all, split 60 / 28 / 12 % over the layers (far / mid / near). */
export function snowCount(w: number, h: number): number {
  return Math.max(24, Math.round((w * h) / 330))
}

/** Allocate the pool once and fill it from a seeded generator. */
export function makeSnow(w: number, h: number, rng: () => number): SnowPool {
  const n = snowCount(w, h)
  const pool: SnowPool = {
    n,
    x0: new Float32Array(n),
    y0: new Float32Array(n),
    vy: new Float32Array(n),
    vx: new Float32Array(n),
    amp: new Float32Array(n),
    freq: new Float32Array(n),
    phase: new Float32Array(n),
    layer: new Uint8Array(n),
  }
  for (let i = 0; i < n; i++) {
    const p = i / n
    const layer = p < 0.6 ? 0 : p < 0.88 ? 1 : 2
    pool.layer[i] = layer
    pool.x0[i] = rng() * (w + 16)
    pool.y0[i] = rng() * (h + 8)
    pool.vy[i] = [6 + rng() * 4, 12 + rng() * 6, 24 + rng() * 10][layer]
    pool.vx[i] = [0.8, 1.6, 3.2][layer] + rng()
    pool.amp[i] = [1 + rng() * 2, 2 + rng() * 3, 3 + rng() * 4][layer]
    pool.freq[i] = 0.4 + rng() * 0.6
    pool.phase[i] = rng() * Math.PI * 2
  }
  return pool
}

const wrap = (v: number, m: number): number => v - Math.floor(v / m) * m

/** Draw the snow at time `t`. Allocation free: only reads the pool and sets pixels. Flakes stop at `stop[layer]` (the ground). */
export function drawSnow(r: Raster, pool: SnowPool, t: number, w: number, h: number, stop0: number, stop1: number, stop2: number, c0: Rgb, c1: Rgb, c2: Rgb): void {
  const loopW = w + 16
  const loopH = h + 8
  for (let i = 0; i < pool.n; i++) {
    const x = Math.round(wrap(pool.x0[i] + pool.vx[i] * t + pool.amp[i] * Math.sin(pool.freq[i] * t + pool.phase[i]), loopW) - 8)
    const y = Math.round(wrap(pool.y0[i] + pool.vy[i] * t, loopH) - 4)
    const layer = pool.layer[i]
    if (x < 0 || y < 0 || x >= w || y >= h) continue
    if (layer === 0) {
      if (y < stop0) r.set(x, y, c0)
    } else if (layer === 1) {
      if (y < stop1) r.set(x, y, c1)
    } else if (y < stop2) {
      r.set(x, y, c2)
      r.set(x + 1, y, c2)
      r.set(x, y + 1, c2)
      r.set(x + 1, y + 1, c2)
    }
  }
}

export default defineScene({
  id: 'snowfall',
  label: 'snowy night village',
  create({ w, h, seed, tokens: tk }) {
    const u = Math.min(w, h) / 180
    const portrait = h > w
    const rng = makeRng(seed ^ 0x5a0f411)
    const cx = Math.round(w / 2)

    // ---------- palette ----------
    const BG = rgb(tk.bg)
    const MUT = rgb(tk.muted)
    const FG = rgb(tk.fg)
    const WARN = rgb(tk.warn)
    const ERR = rgb(tk.error)
    const GRN = rgb(tk.accent2)
    const night = mx(BG, BLACK, 0.3)
    const horizon = mx(BG, MUT, 0.34)
    const snow = mx(FG, MUT, 0.3)
    const snowShade = mx(snow, BG, 0.5)
    const snowBlue = mx(BG, MUT, 0.5)
    const pineFar = mx(BG, GRN, 0.1)
    const pineNear = mx(BG, BLACK, 0.35)
    const pineGreen = mx(GRN, BG, 0.7)
    const pineLit = mx(GRN, BG, 0.5)
    const wall = mx(BG, MUT, 0.26)
    const wallLit = mx(wall, WARN, 0.12)
    const amber = mx(WARN, WHITE, 0.1)
    const amberDim = mx(WARN, BG, 0.55)
    const bark = mx(WARN, BG, 0.78)
    const moonC = mx(mx(FG, WARN, 0.14), WHITE, 0.2)

    // ---------- layout ----------
    const groundTop = Math.round(h - Math.max(22, Math.min(h * 0.2, 36 * u)))
    const treeX = Math.round(w * (portrait ? 0.27 : 0.2))
    const treeH = Math.min(h * 0.64, 132 * u)
    const treeHW = Math.max(6, Math.round(treeH * 0.3))
    const moonX = Math.round(w * (portrait ? 0.72 : 0.76))
    const moonY = Math.round(portrait ? h * 0.13 : h * 0.2)
    const moonR = Math.max(3, Math.round(9 * u))

    const base = new Raster(w, h)

    // ---------- sky ----------
    skyGradient(base, 0, w, 0, groundTop + 4, [[0, night], [0.55, mx(night, horizon, 0.45)], [1, horizon]], 12)
    glow(base, moonX, moonY, moonR * 3.2, moonR * 3.2, moonC, 0.2, 4)
    ellipse(base, moonX, moonY, moonR, moonR, moonC)
    for (let y = moonY - moonR; y <= moonY + moonR; y++) {
      for (let x = moonX - moonR; x <= moonX + moonR; x++) {
        // a few craters: the disc is shaded on its lower left, dithered
        if (Math.hypot(x - moonX, y - moonY) <= moonR && (x - moonX) * -0.6 + (y - moonY) * 0.5 > moonR * 0.35 + bayer(x, y) * 2) base.set(x, y, mx(moonC, horizon, 0.3))
      }
    }

    // ---------- stars (some twinkle, stepped) ----------
    interface Star {
      x: number
      y: number
      sky: Rgb
      phase: number
    }
    const stars: Star[] = []
    const nStars = Math.max(6, Math.round((w * h) / 520))
    for (let i = 0; i < nStars; i++) {
      const x = Math.floor(rng() * w)
      const y = Math.floor(rng() * groundTop * 0.62)
      if (Math.hypot(x - moonX, y - moonY) < moonR * 2.2) continue
      const bright = rng() < 0.25
      const c = bright ? FG : mx(FG, BG, 0.55)
      const sky = base.get(x, y)
      base.set(x, y, c)
      if (bright) {
        base.set(x - 1, y, mx(c, sky, 0.6))
        base.set(x + 1, y, mx(c, sky, 0.6))
        base.set(x, y - 1, mx(c, sky, 0.6))
        base.set(x, y + 1, mx(c, sky, 0.6))
      }
      if (rng() < 0.5) stars.push({ x, y, sky, phase: rng() * 10 })
    }
    const starCol = mx(FG, BG, 0.55)

    // ---------- pines ----------
    /** A pine: stacked triangle tiers, `col` / `lit` for the left and right halves, optional snow on the lower edge of each tier. */
    const pine = (r: Raster, px: number, baseY: number, hgt: number, hwMax: number, col: Rgb, lit: Rgb, withSnow: boolean) => {
      const tiers = Math.max(3, Math.round(hgt / 22))
      for (let i = 0; i < tiers; i++) {
        const topY = baseY - hgt + (i * hgt) / (tiers + 0.7)
        const botY = i === tiers - 1 ? baseY - 3 : baseY - hgt + ((i + 1.7) * hgt) / (tiers + 0.7)
        const hw = hwMax * (0.35 + (0.65 * (i + 1)) / tiers)
        fillPoly(r, [[px, topY], [px + hw, botY], [px - hw, botY]], (x) => (x > px + 1 ? lit : col))
        if (withSnow) {
          for (let y = Math.round(botY) - 2; y <= Math.round(botY); y++) {
            const half = (hw * (y - topY)) / Math.max(1, botY - topY)
            for (let x = Math.round(px - half); x <= Math.round(px + half); x++) if (hash2(x, y, seed + 3) < (y === Math.round(botY) ? 0.7 : 0.4)) r.set(x, y, snow)
          }
          r.set(px, Math.round(topY) + 1, snow)
          r.set(px, Math.round(topY) + 2, snow)
        }
      }
      r.rect(px - 1, baseY - 3, 3, 4, bark)
    }
    // a far ridge of dark pines along the horizon, and one clump of tall ones at the right edge
    for (let x = -4; x < w + 6; x += Math.max(5, Math.round(7 * u))) {
      if (Math.abs(x - cx) < w * 0.12 && !portrait) continue // keep the middle of the horizon open
      pine(base, x, groundTop - 4, Math.round((12 + hash2(x, 1, seed) * 14) * u), Math.max(2, 4 * u), pineFar, pineFar, false)
    }
    // a far hill, and a row of tiny far houses on it
    const hillY = (x: number) => groundTop - 6 + Math.round(2 * Math.sin(x * 0.04 + 1) + 1.5 * Math.sin(x * 0.11))
    for (let x = 0; x < w; x++) for (let y = hillY(x); y < groundTop + 6; y++) base.set(x, y, (x + y) & 1 && y === hillY(x) ? snowBlue : mx(snowBlue, BG, 0.35))
    for (let i = 0; i < Math.round(w / 40); i++) {
      const hx = Math.round(w * 0.3 + (i * w * 0.7) / Math.max(1, Math.round(w / 40)) + hash2(i, 2, seed) * 12)
      const hy = hillY(hx)
      base.rect(hx, hy - 5, 7, 5, mx(BG, MUT, 0.16))
      fillPoly(base, [[hx - 1, hy - 5], [hx + 3.5, hy - 9], [hx + 8, hy - 5]], snowBlue)
      base.set(hx + 2, hy - 3, amberDim)
      if (hash2(i, 5, seed) < 0.6) base.set(hx + 5, hy - 3, amberDim)
    }

    // ---------- village: houses with snowy roofs and lit windows ----------
    const houseXs: number[] = []
    const startX = treeX + treeHW + Math.round(8 * u)
    let hx = startX
    while (hx < w - 6) {
      const hwid = Math.round((22 + rng() * 14) * u)
      const wallH = Math.round((13 + rng() * 9) * u)
      const roofH = Math.round((9 + rng() * 6) * u)
      const by = groundTop + 3
      const top = by - wallH
      base.rect(hx, top, hwid, wallH, wall)
      base.rect(hx, top, hwid, 1, mx(wall, MUT, 0.3))
      // a chimney with a snow cap
      const chX = hx + Math.round(hwid * (rng() < 0.5 ? 0.25 : 0.7))
      base.rect(chX, top - roofH + 2, 4, roofH - 2, mx(wall, BLACK, 0.2))
      base.rect(chX - 1, top - roofH + 1, 6, 2, snow)
      // the roof, covered in snow, with a shaded underside
      fillPoly(base, [[hx - 2, top], [hx + hwid / 2, top - roofH], [hx + hwid + 2, top]], snow)
      for (let x = hx - 2; x < hx + hwid + 2; x++) {
        base.set(x, top, snowShade)
        if (hash2(x, top + 1, seed) < 0.4) base.set(x, top + 1, mx(snowShade, wall, 0.5)) // icicle shadows
      }
      // windows, mostly lit
      const nWin = Math.max(1, Math.round(hwid / 11))
      for (let k = 0; k < nWin; k++) {
        const wx = hx + 3 + Math.round(((k + 0.5) * (hwid - 6)) / nWin) - 2
        const wy = top + 3
        const lit = hash2(houseXs.length * 7 + k, 4, seed) < 0.85
        if (lit) glow(base, wx + 2, wy + 2, 7, 6, WARN, 0.3, 3)
        base.rect(wx, wy, 4, 4, lit ? amber : amberDim)
        base.rect(wx + 2, wy, 1, 4, wallLit) // mullion
        base.rect(wx - 1, wy + 4, 6, 1, snow) // snow on the sill
      }
      base.rect(hx + hwid - 7, by - 7, 4, 7, bark) // a door
      base.set(hx + hwid - 4, by - 3, amber)
      houseXs.push(hx)
      hx += hwid + Math.round((3 + rng() * 6) * u)
    }
    // a couple of near pines among the houses, and tall dark ones at the right edge
    if (!portrait) pine(base, Math.round(w * 0.62), groundTop + 4, Math.round(40 * u), Math.round(9 * u), pineNear, mx(pineNear, GRN, 0.12), true)
    pine(base, w - Math.round(10 * u), groundTop + 8, Math.round(70 * u), Math.round(14 * u), pineNear, mx(pineNear, GRN, 0.14), true)
    if (w > 400) pine(base, w - Math.round(34 * u), groundTop + 6, Math.round(52 * u), Math.round(11 * u), pineNear, mx(pineNear, GRN, 0.12), true)

    // ---------- the ground ----------
    const groundY = (x: number) => groundTop + Math.round(1.5 * Math.sin(x * 0.045 + 2) + Math.sin(x * 0.13))
    for (let x = 0; x < w; x++) {
      const gy = groundY(x)
      for (let y = gy; y < h; y++) {
        const depth = (y - gy) / Math.max(1, h - gy)
        let c = snow
        if (y === gy) c = FG
        else if (depth > bayer(x, y) * 0.9 + 0.05) c = mx(snow, snowShade, 0.6 + depth * 0.4)
        else if (hash2(x, y, seed + 9) < 0.06) c = FG
        base.set(x, y, c)
      }
    }
    // a footpath of shadow dips running into the village
    for (let i = 0; i < Math.round(w / 12); i++) {
      const x = Math.round(treeX + treeHW + i * 12 + hash2(i, 6, seed) * 4)
      const y = groundTop + 8 + Math.round(hash2(i, 7, seed) * Math.max(1, h - groundTop - 14))
      base.rect(x, y, 4, 1, snowShade)
      base.rect(x + 1, y + 1, 3, 1, mx(snow, snowShade, 0.5))
    }

    // ---------- the Christmas tree ----------
    const treeBase = groundTop + Math.round(10 * u)
    pine(base, treeX, treeBase, treeH, treeHW, pineGreen, pineLit, true)
    // a star on the top, with a little halo
    const sx = treeX
    const sy = treeBase - Math.round(treeH) - 2
    glow(base, sx, sy + 2, 9 * u + 3, 9 * u + 3, WARN, 0.4, 3)
    for (const [dx, dy] of [[0, -3], [0, -2], [-1, -1], [0, -1], [1, -1], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [-1, 2], [1, 2]] as const) base.set(sx + dx, sy + dy, amber)
    // garland strands and the ornaments
    const tiers = Math.max(3, Math.round(treeH / 22))
    const ornaments: [Rgb, Rgb][] = [[ERR, mx(ERR, WHITE, 0.5)], [WARN, mx(WARN, WHITE, 0.5)], [mx(ERR, WARN, 0.4), WHITE]]
    const lightX: number[] = []
    const lightY: number[] = []
    for (let i = 0; i < tiers; i++) {
      const botY = i === tiers - 1 ? treeBase - 3 : treeBase - treeH + ((i + 1.7) * treeH) / (tiers + 0.7)
      const hw = treeHW * (0.35 + (0.65 * (i + 1)) / tiers)
      // lights hang along a sagging strand across the tier
      const n = Math.max(2, Math.floor((hw * 2 - 4) / 7))
      for (let k = 0; k < n; k++) {
        const f = (k + 0.5) / n
        const half = hw * (0.88 * (f * 2 - 1))
        const y = botY - 4 - Math.round(Math.sin(f * Math.PI) * 3 * u) + (k & 1)
        lightX.push(Math.round(treeX + half))
        lightY.push(Math.round(y - 0.5))
      }
      // ornament balls near the tier edges
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1
        const ox = Math.round(treeX + side * hw * (0.55 + 0.25 * hash2(i, k, seed)))
        const oy = Math.round(botY - 6 - hash2(i, k + 4, seed) * 4)
        const [c, hi] = ornaments[(i + k) % ornaments.length]
        base.rect(ox, oy, 3, 3, c)
        base.set(ox, oy, hi)
      }
    }
    const nLights = lightX.length
    const lightCols: Rgb[] = [ERR, WARN, GRN, mx(FG, rgb('#6fa8ff'), 0.4)]
    const lightDim: Rgb[] = lightCols.map((c) => mx(c, BG, 0.62))
    // presents under the tree
    const gifts: [number, number, number, Rgb][] = [[treeHW * 0.3, 8, 7, ERR], [treeHW * 0.58, 6, 9, GRN], [treeHW * 0.1, 5, 5, WARN]]
    for (const [dx, gw, gh, c] of gifts) {
      const gx = Math.round(treeX + dx)
      base.rect(gx, treeBase - gh + 1, gw, gh, mx(c, BG, 0.15))
      base.rect(gx, treeBase - gh + 1, gw, 1, mx(c, WHITE, 0.3))
      base.rect(gx + Math.floor(gw / 2), treeBase - gh + 1, 1, gh, FG)
      base.rect(gx, treeBase - Math.floor(gh / 2) + 1, gw, 1, FG)
    }
    // snow heaped around the foot of the tree
    for (let x = treeX - treeHW * 0.7; x <= treeX + treeHW * 0.7; x++) {
      const k = 1 - Math.abs(x - treeX) / (treeHW * 0.7)
      for (let j = 0; j < Math.round(2 + 2 * k); j++) base.set(x, treeBase - j + 1, j === 0 ? snow : mx(snow, snowShade, 0.3))
    }

    // ---------- snow: preallocated pool ----------
    const pool = makeSnow(w, h, rng)
    const stopFar = groundTop + 2
    const stopMid = groundTop + 6
    const stopNear = h - 2
    const cFar = mx(FG, BG, 0.55)
    const cMid = mx(FG, BG, 0.15)

    return {
      w,
      h,
      animated: true,
      frame(r, t) {
        r.copyFrom(base)
        if (t > 0) {
          const step = Math.floor(t * 0.7)
          for (let i = 0; i < stars.length; i++) {
            const s = stars[i]
            if (hash2(i, Math.floor(step + s.phase), seed) < 0.4) r.set(s.x, s.y, s.sky) // off for a beat
            else r.set(s.x, s.y, starCol)
          }
        }
        // the tree's lights: each cell holds one state for 0.45 s, then jumps to the next (stepped, never eased)
        for (let i = 0; i < nLights; i++) {
          const k = Math.floor(t * 2.2 + i * 1.7)
          const v = hash2(i, k, seed + 21)
          const ci = (i + k + Math.floor(v * 4)) & 3
          const on = v > 0.22
          const lx = lightX[i]
          const ly = lightY[i]
          r.rect(lx, ly, 2, 2, on ? lightCols[ci] : lightDim[ci])
          if (on) {
            blendPx(r, lx - 1, ly, lightCols[ci], 0.3)
            blendPx(r, lx + 2, ly, lightCols[ci], 0.3)
            blendPx(r, lx, ly - 1, lightCols[ci], 0.3)
            blendPx(r, lx + 1, ly + 2, lightCols[ci], 0.3)
          }
        }
        // the star on the top blinks slowly, two states
        if (Math.floor(t * 0.5) & 1) r.set(sx, sy - 3, mx(amber, WHITE, 0.7))
        drawSnow(r, pool, t, w, h, stopFar, stopMid, stopNear, cFar, cMid, FG)
      },
    }
  },
})
