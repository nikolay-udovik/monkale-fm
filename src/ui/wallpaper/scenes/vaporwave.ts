// "vaporwave": an original pixel-art scene. A big striped sunset sun over a perspective grid floor that glides toward you, low wireframe
// mountains, two palm silhouettes, a classical marble bust in profile on a plinth and a few floating shapes. Pastel pink, teal,
// lavender and peach. The only motion is the grid, the bobbing shapes and a few twinkling stars. No words, no logos, no characters.
import { Raster, bayer, makeRng, mixRgb, type Rgb } from '../raster'
import { BLACK, WHITE, blit, clamp01, fillPoly, glow, line1, mod, rgb, skyGradient } from './kit'
import { defineScene } from './types'

const PINK = rgb('ff7fb8')
const PEACH = rgb('ffc9a3')
const TEAL = rgb('3ee6d4')
const TEAL_DIM = rgb('1b8f9c')
const LAV = rgb('c4a8ff')
const LAV_DEEP = rgb('7a5ad8')
const INK = rgb('150838')

/** The bust's profile, facing right, in a 44 x 74 box. */
const BUST: [number, number][] = [
  [13, 3], [19, 0.6], [25, 1], [29, 4], [31, 8], [32, 13], [33.6, 15.6], [32.4, 17.2], [34, 21], [36.6, 25.6], [34, 27.2], [35.2, 28.4], [33.6, 29.6],
  [34.8, 30.8], [33, 32.4], [33.8, 35.2], [32, 38.6], [27, 39.4], [26.6, 43], [27.4, 47.5], [31, 49.5], [36, 53.5], [38.5, 60], [38.5, 74], [3, 74],
  [3, 60], [5.5, 52], [10, 46.5], [11, 41], [7, 35.5], [3.5, 27.5], [2.5, 17], [5, 9.5], [8.5, 5],
]

export default defineScene({
  id: 'vaporwave',
  label: 'vaporwave sunset',
  create({ w, h, seed }) {
    const portrait = h > w
    const rng = makeRng(seed ^ 0x7a9017)
    const hy = Math.round(h * (portrait ? 0.55 : 0.58))
    const cx = Math.round(w / 2)
    const R = portrait ? 52 : 50
    const sunY = Math.round(hy - R * 0.3)

    const base = new Raster(w, h)

    // ---------- sky ----------
    skyGradient(base, 0, w, 0, hy, [[0, rgb('120838')], [0.3, rgb('2c1066')], [0.55, rgb('6a2fa6')], [0.75, rgb('c55bb8')], [0.9, rgb('ff8fae')], [1, rgb('ffc6a0')]], 16)
    const stars: { x: number; y: number; speed: number; phase: number; big: boolean }[] = []
    for (let i = 0; i < Math.round((w * hy) / 420); i++) {
      const y = Math.floor(rng() * hy * 0.62)
      const x = Math.floor(rng() * w)
      if (Math.hypot(x - cx, y - sunY) < R + 8) continue
      stars.push({ x, y, speed: 0.8 + rng() * 1.4, phase: rng() * 6.28, big: rng() < 0.18 })
    }
    const starCol = rgb('f7e2ff')
    for (const s of stars) base.set(s.x, s.y, mixRgb(rgb('6a2fa6'), starCol, s.big ? 0.95 : 0.6))

    // ---------- the sun: a halo, a gradient disc, and stripes that widen toward the horizon ----------
    glow(base, cx, sunY, R * 2.1, R * 1.7, PINK, 0.42, 5, 1.8)
    glow(base, cx, sunY, R * 1.4, R * 1.2, PEACH, 0.3, 4, 1.6)
    const sunStops: [number, Rgb][] = [[0, rgb('ffeab0')], [0.35, rgb('ffb98f')], [0.62, rgb('ff7fb0')], [1, rgb('d63fa6')]]
    const sunAt = (y: number) => {
      const p = clamp01((y - (sunY - R)) / (2 * R))
      let k = 1
      while (k < sunStops.length - 1 && sunStops[k][0] < p) k++
      const [p0, c0] = sunStops[k - 1]
      const [p1, c1] = sunStops[k]
      // four flat tones with a dither seam, not a smooth ramp
      const t = clamp01((p - p0) / (p1 - p0))
      return mixRgb(c0, c1, Math.floor(t * 4 + 0.5) / 4)
    }
    // stripes: gaps in the lower half, thicker toward the horizon
    const gaps: [number, number][] = []
    {
      let y = sunY - R * 0.32
      let gap = 1
      let step = 7
      while (y < hy) {
        gaps.push([Math.round(y), gap])
        y += step + gap
        gap = Math.min(5, gap + (gaps.length % 2 === 0 ? 1 : 0))
        step = Math.max(3, step - 0.7)
      }
    }
    for (let y = sunY - R; y <= Math.min(hy - 1, sunY + R); y++) {
      if (gaps.some(([gy, g]) => y >= gy && y < gy + g)) {
        // a stripe: the sky shows through, darker than the sun
        const half = Math.sqrt(Math.max(0, R * R - (y - sunY) * (y - sunY)))
        for (let x = Math.ceil(cx - half); x <= Math.floor(cx + half); x++) base.set(x, y, mixRgb(base.get(x, y), rgb('5a2290'), 0.78))
        continue
      }
      const half = Math.sqrt(Math.max(0, R * R - (y - sunY) * (y - sunY)))
      for (let x = Math.ceil(cx - half); x <= Math.floor(cx + half); x++) base.set(x, y, sunAt(y))
    }
    // the sun's lit rim on top
    for (let x = cx - 12; x <= cx + 12; x++) {
      const y = Math.round(sunY - Math.sqrt(Math.max(0, R * R - (x - cx) * (x - cx))))
      if (y >= 0 && Math.abs(x - cx) < 10) base.set(x, y, rgb('fff4cf'))
    }

    // ---------- wireframe mountains on the horizon ----------
    const mountain = (x0: number, x1: number, top: number, peakAt: number, col: Rgb, edge: Rgb) => {
      const px = x0 + (x1 - x0) * peakAt
      fillPoly(base, [[x0, hy], [px, hy - top], [x1, hy]], col)
      // ridge and a few strata lines in the edge colour
      line1(base, x0, hy, px, hy - top, edge)
      line1(base, px, hy - top, x1, hy, mixRgb(edge, BLACK, 0.35))
      for (let k = 1; k <= 3; k++) {
        const yy = hy - top + (top * k) / 4
        const xl = px - ((px - x0) * (yy - (hy - top))) / top
        const xr = px + ((x1 - px) * (yy - (hy - top))) / top
        for (let x = Math.round(xl); x <= xr; x += 2) base.set(x, Math.round(yy), mixRgb(col, edge, 0.4))
      }
    }
    const mtn = rgb('2a1160')
    if (portrait) {
      mountain(-10, 70, 26, 0.55, mtn, TEAL_DIM)
      mountain(110, 190, 22, 0.4, mtn, TEAL_DIM)
    } else {
      mountain(-20, 90, 28, 0.6, mtn, TEAL_DIM)
      mountain(60, 120, 15, 0.4, mixRgb(mtn, rgb('3b1a80'), 0.5), TEAL_DIM)
      mountain(215, 340, 32, 0.45, mtn, TEAL_DIM)
      mountain(190, 250, 14, 0.6, mixRgb(mtn, rgb('3b1a80'), 0.5), TEAL_DIM)
    }
    // the horizon line, a hot thin glow
    for (let x = 0; x < w; x++) base.set(x, hy, rgb('ffd4b0'))
    for (let x = 0; x < w; x++) if (bayer(x, hy - 1) < 0.5) base.set(x, hy - 1, rgb('ff9ab4'))

    // ---------- the floor ----------
    skyGradient(base, 0, w, hy + 1, h, [[0, rgb('3a1470')], [0.18, rgb('230d52')], [1, rgb('0d0528')]], 10)
    // the sun's light on the floor, and its broken reflection
    glow(base, cx, hy + 3, R * 1.5, 22, PINK, 0.34, 3, 1.8)
    // vertical grid lines: straight lines through the vanishing point
    const gx = portrait ? 20 : 24
    const nx = Math.ceil(w / gx) + 4
    for (let i = -nx; i <= nx; i++) {
      const xb = cx + i * gx * 2.4
      // fade from the horizon (faint lavender) to the viewer (teal)
      const steps = h - hy
      for (let k = 5; k <= steps; k++) {
        const y = hy + k
        const x = Math.round(cx + ((xb - cx) * k) / steps)
        const f = Math.pow(k / steps, 0.8)
        const c = mixRgb(rgb('7a5ad8'), TEAL, f)
        base.set(x, y, mixRgb(base.get(x, y), c, Math.min(1, 0.2 + f * 0.9)))
      }
    }

    // ---------- the front layer: palms, the bust and its plinth ----------
    const front = new Raster(w, h)

    const palm = (x0: number, y0: number, hgt: number, lean: number, fronds: number[], len: number, droop: number) => {
      const col = INK
      const cxp = x0 + lean
      const cyp = y0 - hgt
      const N = Math.ceil(hgt * 1.6)
      for (let i = 0; i <= N; i++) {
        const t = i / N
        // a gentle S-curve: the trunk first leans against the crown, then follows it
        const bx = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * (x0 + lean * 0.25) + t * t * cxp
        const by = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * (y0 - hgt * 0.5) + t * t * cyp
        front.disc(bx, by, 3.1 - 1.5 * t, col)
        // faint growth rings, a lighter notch every few pixels
        if (i % 9 === 0 && t < 0.95) {
          front.set(bx - 2, by, mixRgb(col, LAV_DEEP, 0.55))
          front.set(bx + 2, by, mixRgb(col, LAV_DEEP, 0.55))
        }
      }
      for (const deg of fronds) {
        const a = (deg * Math.PI) / 180
        let px = cxp
        let py = cyp
        const steps = Math.round(len)
        for (let i = 1; i <= steps; i++) {
          const u = i / steps
          const nx2 = cxp + Math.cos(a) * len * u
          const ny2 = cyp + Math.sin(a) * len * u * 0.5 + droop * len * u * u
          front.disc(nx2, ny2, u < 0.5 ? 1.1 : 0.6, col)
          // leaflets on both sides, drooping, filling the frond
          if (u > 0.1 && i % 2 === 0) {
            const ll = (1 - u * 0.5) * len * 0.26
            const tx = nx2 - px
            const ty = ny2 - py
            const tl = Math.hypot(tx, ty) || 1
            const nxn = -ty / tl
            const nyn = tx / tl
            line1(front, nx2, ny2, nx2 + nxn * ll * 0.7, ny2 + nyn * ll * 0.7 + ll * 0.85, col)
            line1(front, nx2, ny2, nx2 - nxn * ll * 0.7, ny2 - nyn * ll * 0.7 + ll * 0.85, col)
          }
          px = nx2
          py = ny2
        }
      }
      front.disc(cxp - 2, cyp + 3, 1.7, col)
      front.disc(cxp + 2, cyp + 4, 1.7, col)
    }
    if (portrait) {
      palm(20, h + 6, 268, 14, [188, 212, 240, 270, 300, 328, 352, 12, 165], 40, 0.7)
      palm(164, h + 6, 226, -12, [172, 148, 120, 90, 62, 34, 8, 192, 345], 36, 0.7)
    } else {
      palm(22, h + 10, 120, 14, [188, 212, 240, 270, 300, 328, 352, 12, 165], 36, 0.7)
      palm(302, h + 10, 100, -8, [172, 148, 120, 90, 62, 34, 8, 192, 345], 33, 0.7)
    }
    // rim light on the palms: the sun-facing edge catches pink
    {
      const rim = mixRgb(PINK, PEACH, 0.3)
      const keep: [number, number][] = []
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (front.get(x, y) === 0 && front.data[(y * w + x) * 4 + 3] === 0) continue
          const toSun = x < cx ? 1 : -1
          const nb = x + toSun
          if (nb < 0 || nb >= w || front.data[(y * w + nb) * 4 + 3] !== 0) continue
          // only the thick parts (trunk, crown, frond spines) catch the light, not every leaflet
          let n = 0
          for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (x + i >= 0 && x + i < w && y + j >= 0 && y + j < h && front.data[((y + j) * w + x + i) * 4 + 3] !== 0) n++
          if (n >= 5) keep.push([x, y])
        }
      }
      for (const [x, y] of keep) front.set(x, y, rim)
    }

    // The bust, shaded by the row: lit on the face side (toward the sun), shadow behind, teal bounce from the grid.
    {
      const bx = Math.round(portrait ? w * 0.3 : w * 0.3) - 22
      const plinthH = 20
      const feet = Math.round(hy + (h - hy) * (portrait ? 0.3 : 0.52))
      const by = feet - plinthH - 74 + 6
      const mask = new Raster(44, 74)
      fillPoly(mask, BUST, WHITE)
      const marble = [rgb('fff2f4'), rgb('e2d2f8'), rgb('b49ae8'), rgb('7a5ad8'), rgb('4d3a9a')]
      const hair = [rgb('d8c6f6'), rgb('a98fe4'), rgb('7a5ad8')]
      const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < 44 && y < 74 && mask.data[(y * 44 + x) * 4 + 3] !== 0
      for (let y = 0; y < 74; y++) {
        let xl = -1
        let xr = -1
        for (let x = 0; x < 44; x++) if (solid(x, y)) (xl < 0 && (xl = x), (xr = x))
        if (xl < 0) continue
        for (let x = xl; x <= xr; x++) {
          if (!solid(x, y)) continue
          const t = (x - xl) / Math.max(1, xr - xl)
          // the face side is lit; the back falls into shadow, with a dither at each step
          const v = Math.pow(t, 1.1) * 3.2 + (bayer(x, y) - 0.5) * 0.14
          let tone = v > 2.4 ? 0 : v > 1.5 ? 1 : v > 0.7 ? 2 : 3
          // the shoulder drape is a step darker toward the bottom (folds)
          if (y > 50) tone = Math.min(4, tone + (((x + y * 2) % 11 === 0 || (x - y) % 9 === 0) && v < 2.6 ? 1 : 0))
          front.set(bx + x, by + y, marble[tone])
          // teal bounce on the back edge
          if (!solid(x - 1, y) && x - xl <= 1) front.set(bx + x, by + y, mixRgb(marble[3], TEAL, 0.75))
        }
      }
      // hair: a flat cap over the skull and the back of the head, with a few curl marks
      for (let y = 0; y < 40; y++) {
        for (let x = 0; x < 44; x++) {
          if (!solid(x, y)) continue
          const inHair = (y < 14 && x < 29 - (y < 6 ? 0 : 0.4 * (y - 6))) || (x < 12 && y < 38 && y > 5)
          if (!inHair) continue
          const t = x / 29
          let c = t > 0.62 ? hair[0] : t > 0.3 ? hair[1] : hair[2]
          if ((x + y * 2) % 6 === 0 && x > 5) c = t > 0.62 ? hair[1] : hair[2]
          front.set(bx + x, by + y, c)
        }
      }
      // face: brow shadow, eye, lips, ear
      const sh = marble[2]
      for (const [x, y] of [[29, 16], [30, 16], [31, 16], [32, 16]] as const) front.set(bx + x, by + y, sh)
      front.set(bx + 29, by + 18, marble[3])
      front.set(bx + 30, by + 18, marble[3])
      front.set(bx + 31, by + 17, marble[2])
      front.set(bx + 33, by + 20, marble[2])
      front.set(bx + 33, by + 28, marble[2])
      front.set(bx + 32, by + 29, marble[3])
      front.set(bx + 31, by + 33, marble[2])
      for (const [x, y] of [[18, 22], [19, 22], [18, 23], [19, 24], [18, 25]] as const) front.set(bx + x, by + y, marble[3])
      front.set(bx + 17, by + 23, hair[1])
      // the drape: a diagonal fold line and a brooch
      line1(front, bx + 10, by + 52, bx + 30, by + 64, marble[3])
      line1(front, bx + 12, by + 50, bx + 32, by + 61, marble[2])
      // the plinth: a stepped block with flutes
      const px = bx + 1
      const pw = 40
      const py = by + 74
      front.rect(px - 2, py, pw + 4, 3, marble[0])
      front.rect(px - 2, py + 3, pw + 4, 1, marble[2])
      front.rect(px, py + 4, pw, plinthH - 7, marble[1])
      for (let x = px; x < px + pw; x++) {
        const t = (x - px) / pw
        for (let y = py + 4; y < py + plinthH - 3; y++) {
          const flute = (x - px) % 5
          front.set(x, y, flute === 0 ? marble[3] : t > 0.72 ? marble[0] : t > 0.38 ? marble[1] : marble[2])
        }
      }
      front.rect(px - 3, py + plinthH - 3, pw + 6, 3, marble[2])
      front.rect(px - 3, py + plinthH - 3, pw + 6, 1, marble[0])
      // its soft shadow and a teal glow on the grid at its foot
    }

    // ---------- floating shapes (dynamic: they bob) ----------
    interface Shape {
      kind: 'ring' | 'pyramid' | 'cube' | 'sphere' | 'plus'
      x: number
      y: number
      s: number
      phase: number
    }
    const shapes: Shape[] = portrait
      ? [
          { kind: 'ring', x: 128, y: 60, s: 15, phase: 0.4 },
          { kind: 'cube', x: 40, y: 96, s: 11, phase: 1.7 },
          { kind: 'pyramid', x: 120, y: 120, s: 13, phase: 2.6 },
          { kind: 'sphere', x: 52, y: 40, s: 9, phase: 3.3 },
          { kind: 'plus', x: 150, y: 20, s: 4, phase: 4.1 },
          { kind: 'plus', x: 24, y: 150, s: 3, phase: 5.2 },
        ]
      : [
          { kind: 'ring', x: 232, y: 36, s: 17, phase: 0.4 },
          { kind: 'cube', x: 270, y: 54, s: 11, phase: 1.7 },
          { kind: 'pyramid', x: 208, y: 70, s: 12, phase: 2.6 },
          { kind: 'sphere', x: 128, y: 28, s: 10, phase: 3.3 },
          { kind: 'plus', x: 196, y: 24, s: 4, phase: 4.1 },
          { kind: 'plus', x: 292, y: 40, s: 3, phase: 5.2 },
          { kind: 'plus', x: 30, y: 70, s: 3, phase: 6.0 },
        ]
    const drawShape = (r: Raster, sh: Shape, dy: number) => {
      const x = sh.x
      const y = sh.y + dy
      const s = sh.s
      if (sh.kind === 'ring') {
        // a torus seen from the front: a thick ring, lit from the top left
        for (let yy = -s; yy <= s; yy++) {
          for (let xx = -s; xx <= s; xx++) {
            const d = Math.hypot(xx, yy * 1.0)
            if (d > s || d < s * 0.52) continue
            const lit = (-xx - yy) / (s * 1.4)
            r.set(x + xx, y + yy, lit > 0.35 ? rgb('ffe1ec') : lit > -0.1 ? PINK : lit > -0.5 ? rgb('d63fa6') : rgb('7a2a8a'))
          }
        }
      } else if (sh.kind === 'pyramid') {
        // a faceted pyramid: two shaded faces and a lit outline
        fillPoly(r, [[x, y - s], [x, y + s * 0.7], [x - s, y + s * 0.7]], mixRgb(TEAL, INK, 0.5))
        fillPoly(r, [[x, y - s], [x + s, y + s * 0.7], [x, y + s * 0.7]], mixRgb(TEAL, INK, 0.72))
        line1(r, x, y - s, x - s, y + s * 0.7, TEAL)
        line1(r, x, y - s, x + s, y + s * 0.7, TEAL_DIM)
        line1(r, x - s, y + s * 0.7, x + s, y + s * 0.7, TEAL)
        line1(r, x, y - s, x + s * 0.25, y + s * 0.7, rgb('2bb5b8'))
        line1(r, x - s, y + s * 0.7, x + s * 0.25, y + s * 0.7 - 0, TEAL)
        r.set(x, y - s, rgb('d9fffb'))
      } else if (sh.kind === 'cube') {
        // an isometric cube: lit top, mid left face, dark right face
        const a = s
        const b = Math.round(s * 0.5)
        fillPoly(r, [[x, y - a], [x + a, y - b], [x, y], [x - a, y - b]], rgb('efe0ff'))
        fillPoly(r, [[x - a, y - b], [x, y], [x, y + a], [x - a, y + b]], LAV)
        fillPoly(r, [[x + a, y - b], [x, y], [x, y + a], [x + a, y + b]], LAV_DEEP)
        line1(r, x, y, x, y + a, rgb('5a40b8'))
      } else if (sh.kind === 'sphere') {
        // a striped pastel sphere
        for (let yy = -s; yy <= s; yy++) {
          for (let xx = -s; xx <= s; xx++) {
            const d = Math.hypot(xx, yy)
            if (d > s) continue
            const stripe = Math.floor((yy + s + xx * 0.4) / 3) % 2 === 0
            const lit = (-xx - yy) / (s * 1.3)
            const c = stripe ? (lit > 0.2 ? rgb('9ff7ee') : TEAL) : lit > 0.2 ? rgb('ffe1ec') : PINK
            r.set(x + xx, y + yy, lit < -0.5 ? mixRgb(c, rgb('2a1160'), 0.45) : c)
          }
        }
      } else {
        // a little sparkle
        for (let i = -s; i <= s; i++) {
          r.set(x + i, y, i === 0 ? WHITE : mixRgb(LAV, WHITE, 0.4))
          r.set(x, y + i, i === 0 ? WHITE : mixRgb(LAV, WHITE, 0.4))
        }
      }
    }

    // ---------- the gliding grid (dynamic) ----------
    const zN = 8
    const dz = 0.42
    const drawGrid = (r: Raster, t: number) => {
      const span = h - hy
      for (let n = 0; n < zN + 1; n++) {
        // depth in world units: 1 at the screen bottom; lines move toward the viewer, then wrap to the far end
        const z = 1 + mod(n * dz - t * 0.34, zN * dz)
        const y = Math.round(hy + span / z)
        if (y <= hy || y >= h) continue
        const f = clamp01((y - hy) / span)
        const c = mixRgb(rgb('9a6af0'), TEAL, Math.pow(f, 0.7))
        const a = Math.min(1, 0.12 + 1.1 * Math.pow(f, 0.9))
        for (let x = 0; x < w; x++) r.set(x, y, mixRgb(r.get(x, y), c, a))
        // lines near the viewer are two pixels thick
        if (f > 0.55 && y + 1 < h) for (let x = 0; x < w; x++) r.set(x, y + 1, mixRgb(r.get(x, y + 1), c, a * 0.7))
      }
    }

    return {
      w,
      h,
      animated: true,
      frame(r, t) {
        r.copyFrom(base)
        drawGrid(r, t)
        for (const s of stars) if (s.big || Math.sin(t * s.speed + s.phase) > 0.8) r.set(s.x, s.y, starCol)
        for (const s of stars) {
          if (!s.big) continue
          r.set(s.x - 1, s.y, rgb('b99ae6'))
          r.set(s.x + 1, s.y, rgb('b99ae6'))
          r.set(s.x, s.y - 1, rgb('b99ae6'))
          r.set(s.x, s.y + 1, rgb('b99ae6'))
        }
        for (const sh of shapes) drawShape(r, sh, Math.round(Math.sin(t * 0.8 + sh.phase) * 1.6))
        blit(r, front, 0, 0)
      },
    }
  },
})

