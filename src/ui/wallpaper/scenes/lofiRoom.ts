// "lofi-room": an original pixel-art scene. A cozy room at night: a wooden desk under a big window onto a rainy city with the moon, a warm
// desk lamp, stacked books, a mug with steam, headphones on a stand, a little radio, a plant and an orange cat asleep on the sill.
// Warm amber against deep blue. No people. Motion: rain on the glass, drifting clouds, steam, string lights, the cat's breathing.
import { Raster, bayer, hash2, makeRng, mixRgb, type Rgb } from '../raster'
import { BLACK, WHITE, blendPx, blit, clamp01, ellipse, fillPoly, glow, line1, mod, rgb, skyGradient } from './kit'
import { defineScene } from './types'

const AMBER = rgb('ffb55a')
const AMBER_HOT = rgb('ffe0a0')
const CREAM = rgb('f2e6cc')
const ORANGE = rgb('e58a38')
const ORANGE_LIGHT = rgb('ffc27c')
const ORANGE_DARK = rgb('a85a26')
/** A colour that never appears in the art: marks the window glass in the still layer, so the glass can show through it. */
const GLASS = 0x010203

export default defineScene({
  id: 'lofi-room',
  label: 'cozy rainy room',
  create({ w, h, seed }) {
    const portrait = h > w
    const rng = makeRng(seed ^ 0x10f1c0)

    // ---------- layout ----------
    const deskY = Math.round(h * 0.74) // the front edge of the desk top
    const L = portrait
      ? { winX0: 30, winX1: 150, winY0: 48, sillW: 12, lamp: 12, books: 42, mug: 74, phones: 88, radio: 116, plant: 162, cat: 112 }
      : { winX0: 112, winX1: 238, winY0: 20, sillW: 12, lamp: 30, books: 78, mug: 118, phones: 144, radio: 188, plant: 284, cat: 194 }
    const sillTop = deskY - 22 // the radio's top
    const winY1 = sillTop - 5
    const gx0 = L.winX0
    const gx1 = L.winX1
    const gy0 = L.winY0
    const gy1 = winY1
    const gw = Math.max(4, gx1 - gx0)
    const gh = Math.max(4, gy1 - gy0)

    // ---------- palette ----------
    const wallA = rgb('141c3e')
    const wallB = rgb('19234c')
    const wallDark = rgb('0d1430')
    const woodTop = rgb('b07040')
    const woodTopLit = rgb('d89458')
    const woodFront = rgb('3b2318')
    const woodFrontDark = rgb('2a1810')
    const frameC = rgb('232d5e')
    const frameHi = rgb('3a4888')
    const curtain = rgb('3a2c6c')
    const curtainDark = rgb('271d4e')

    const still = new Raster(w, h)
    /** Run a drawing step that blends light over the still layer, and keep the window glass as it was (the view behind it is drawn live). */
    const keepGlass = (draw: () => void) => {
      const keep: number[] = []
      for (let i = 0; i < w * h; i++) if (((still.data[i * 4] << 16) | (still.data[i * 4 + 1] << 8) | still.data[i * 4 + 2]) === GLASS) keep.push(i)
      draw()
      for (const i of keep) {
        still.data[i * 4] = GLASS >> 16
        still.data[i * 4 + 1] = (GLASS >> 8) & 255
        still.data[i * 4 + 2] = GLASS & 255
        still.data[i * 4 + 3] = 255
      }
    }

    // ---------- wall ----------
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // wallpaper stripes, darker toward the top corners
        let c = x % 10 < 5 ? wallA : wallB
        const vx = Math.abs(x - w / 2) / (w / 2)
        if (vx * 0.6 + (1 - y / h) * 0.6 > 0.62 + bayer(x, y) * 0.18) c = mixRgb(c, wallDark, 0.55)
        still.set(x, y, c)
      }
    }

    // ---------- the window: frame, curtains, sill ----------
    const fx0 = gx0 - 4
    const fx1 = gx1 + 4
    const fy0 = gy0 - 4
    still.rect(fx0, fy0, fx1 - fx0, winY1 - fy0 + 4, frameC)
    still.rect(fx0, fy0, fx1 - fx0, 1, frameHi)
    still.rect(fx0, fy0, 1, winY1 - fy0 + 4, frameHi)
    still.rect(gx0, gy0, gw, gh, GLASS)
    // mullions: one vertical bar, one low cross bar
    const midX = Math.round(gx0 + gw / 2)
    const barY = Math.round(gy0 + gh * 0.62)
    still.rect(midX - 1, gy0, 3, gh, frameC)
    still.rect(midX - 1, gy0, 1, gh, frameHi)
    still.rect(gx0, barY, gw, 3, frameC)
    still.rect(gx0, barY, gw, 1, frameHi)
    // curtains, drawn back to both sides, with folds
    const curtainPanel = (x0: number, x1: number, fromTop: number) => {
      for (let y = fromTop; y < deskY; y++) {
        for (let x = x0; x < x1; x++) {
          const fold = (x - x0) % 6
          still.set(x, y, fold < 2 ? curtainDark : fold < 4 ? curtain : mixRgb(curtain, rgb('5a4a9a'), 0.45))
        }
      }
      still.rect(x0, fromTop, x1 - x0, 2, rgb('5a4a9a'))
    }
    curtainPanel(fx0 - 16, fx0 + 2, fy0 - 6)
    curtainPanel(fx1 - 2, fx1 + 16, fy0 - 6)
    still.rect(fx0 - 20, fy0 - 8, fx1 - fx0 + 40, 2, rgb('4a3a2a')) // the rod
    // the sill
    still.rect(fx0 - 4, winY1 + 3, fx1 - fx0 + 8, 5, rgb('4e5a98'))
    still.rect(fx0 - 4, winY1 + 3, fx1 - fx0 + 8, 1, rgb('8a9ad8'))
    still.rect(fx0 - 4, winY1 + 8, fx1 - fx0 + 8, 1, rgb('222c60'))

    // ---------- a shelf and a poster on the wall ----------
    if (!portrait) {
      // framed sunset print
      const px = 14
      const py = 20
      still.rect(px - 2, py - 2, 34, 42, rgb('3a2c1c'))
      for (let y = 0; y < 38; y++) {
        for (let x = 0; x < 30; x++) {
          const t = y / 38
          let c = t < 0.45 ? mixRgb(rgb('3a2a7a'), rgb('d9628a'), t / 0.45) : mixRgb(rgb('f08a5a'), rgb('ffc27c'), (t - 0.45) / 0.55)
          // sun, and two hills
          if (Math.hypot(x - 15, y - 22) < 6.5) c = rgb('ffe6a8')
          if (y > 26 + Math.sin(x * 0.3) * 3 + 2) c = mixRgb(rgb('4a2a6a'), rgb('2a1a4a'), (y - 26) / 12)
          if (y > 31 + Math.sin(x * 0.45 + 1) * 2) c = rgb('1f1440')
          still.set(px + x, py + y, c)
        }
      }
      // a shelf with a small plant and two books
      const sy = 74
      still.rect(8, sy, 64, 3, rgb('7a4a2a'))
      still.rect(8, sy, 64, 1, rgb('a86a3c'))
      still.rect(12, sy + 3, 2, 6, rgb('3a2418'))
      still.rect(66, sy + 3, 2, 6, rgb('3a2418'))
      still.rect(14, sy - 9, 7, 9, rgb('2f5a8a'))
      still.rect(21, sy - 7, 6, 7, rgb('b8884a'))
      still.rect(15, sy - 8, 5, 1, rgb('8ab0e0'))
      // a small pot with a plant
      still.rect(44, sy - 8, 8, 8, rgb('a8552f'))
      still.rect(44, sy - 8, 8, 2, rgb('c8703f'))
      for (const [dx, dy] of [[0, -3], [-3, -6], [3, -6], [-1, -9], [2, -4]] as const) {
        ellipse(still, 48 + dx, sy - 10 + dy, 3, 2, dy < -5 ? rgb('4aa371') : rgb('2f7d5b'))
      }
      // a candle jar
      still.rect(58, sy - 7, 6, 7, rgb('e8c890'))
      still.rect(59, sy - 9, 4, 2, rgb('fff0c0'))
      still.set(60, sy - 11, AMBER_HOT)
    }

    // ---------- the desk ----------
    still.rect(0, deskY, w, 7, woodTop)
    still.rect(0, deskY, w, 1, woodTopLit)
    for (let x = 0; x < w; x++) if (hash2(x >> 2, 3, seed) < 0.3) still.set(x, deskY + 3, mixRgb(woodTop, woodFrontDark, 0.3))
    still.rect(0, deskY + 7, w, h - deskY - 7, woodFront)
    for (let y = deskY + 7; y < h; y++) for (let x = 0; x < w; x++) if (hash2(x >> 3, y >> 1, seed + 3) < 0.07) still.set(x, y, woodFrontDark)
    still.rect(0, deskY + 7, w, 1, woodFrontDark)
    // a drawer with a knob
    const drawerX = portrait ? 34 : 130
    still.rect(drawerX, deskY + 13, 78, 24, mixRgb(woodFront, woodTop, 0.12))
    still.rect(drawerX, deskY + 13, 78, 1, mixRgb(woodFront, woodTopLit, 0.4))
    still.rect(drawerX + 36, deskY + 22, 6, 3, rgb('c89a58'))

    const lampHead = { x: L.lamp + 24, y: deskY - 48 }

    // ---------- items on the desk ----------
    const base = deskY // the line things stand on

    // books: four, stacked
    {
      const stack: [number, number, Rgb, Rgb][] = [
        [28, 6, rgb('2f6f7a'), rgb('4a9aa0')],
        [24, 6, rgb('c9963a'), rgb('e8bd68')],
        [26, 5, rgb('8a3a4a'), rgb('b8607a')],
        [20, 5, rgb('3a4a9a'), rgb('6a7ad0')],
      ]
      let y = base
      stack.forEach(([bw, bh, c, hi], i) => {
        const x = L.books + (i % 2 === 0 ? 0 : 2)
        y -= bh
        still.rect(x, y, bw, bh, c)
        still.rect(x, y, bw, 1, hi)
        still.rect(x + bw - 3, y + 1, 3, bh - 1, mixRgb(c, CREAM, 0.7)) // the pages
        still.rect(x + 2, y + 2, 1, bh - 3, mixRgb(c, AMBER_HOT, 0.6)) // a gold band on the spine
        still.rect(x + 5, y + 2, 1, bh - 3, mixRgb(c, AMBER_HOT, 0.6))
      })
      // a pencil on top
      line1(still, L.books + 6, y - 1, L.books + 17, y - 2, rgb('e8c060'))
    }

    // the mug
    const mugX = L.mug
    {
      still.rect(mugX, base - 10, 10, 10, CREAM)
      still.rect(mugX, base - 10, 3, 10, mixRgb(CREAM, WHITE, 0.4))
      still.rect(mugX + 7, base - 10, 3, 10, mixRgb(CREAM, rgb('8a7a8a'), 0.5))
      still.rect(mugX + 1, base - 10, 8, 2, rgb('5a2f1c'))
      for (const [x, y] of [[10, 3], [11, 3], [11, 4], [11, 5], [11, 6], [10, 7], [9, 7]] as const) still.set(mugX + x, base - 10 + y, CREAM)
      still.rect(mugX + 1, base - 2, 8, 1, rgb('d8c8a8'))
    }

    // headphones on a stand
    {
      const hx = L.phones
      still.rect(hx + 3, base - 3, 14, 3, rgb('2a3468'))
      still.rect(hx + 3, base - 3, 14, 1, rgb('5a6ab0'))
      still.rect(hx + 9, base - 28, 2, 26, rgb('2a3468'))
      // the band: an arc resting on the stand, with a lit edge
      for (let a = 0; a <= 180; a += 3) {
        const t = (a * Math.PI) / 180
        const x = hx + 10 + Math.cos(t) * 10
        const y = base - 22 - Math.sin(t) * 9
        still.rect(Math.round(x), Math.round(y), 2, 3, rgb('26306a'))
        still.set(Math.round(x), Math.round(y), a > 100 ? rgb('8a9ae0') : rgb('5a6ac8'))
      }
      // the ear cups with warm cushions
      for (const dx of [-1, 19]) {
        still.rect(hx + dx, base - 22, 4, 12, rgb('3a4890'))
        still.rect(hx + dx + (dx < 10 ? 4 : -2), base - 21, 2, 10, rgb('e8c898'))
        still.rect(hx + dx, base - 22, 4, 1, rgb('6a7ad0'))
      }
    }

    // the radio
    {
      const rx = L.radio
      const ry = base - 16
      still.rect(rx, ry, 30, 16, rgb('7a4a2a'))
      still.rect(rx, ry, 30, 1, rgb('a86a3c'))
      still.rect(rx + 2, ry + 2, 26, 12, rgb('e6d4a8'))
      // speaker grille
      for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) still.set(rx + 4 + i * 2, ry + 4 + j * 2, rgb('4a3a2a'))
      // dial window, lit
      still.rect(rx + 17, ry + 3, 10, 5, rgb('f0b050'))
      still.rect(rx + 17, ry + 3, 10, 1, rgb('ffe0a0'))
      for (let i = 0; i < 5; i++) still.set(rx + 18 + i * 2, ry + 6, rgb('8a5a20'))
      still.set(rx + 22, ry + 4, rgb('c8281a'))
      still.rect(rx + 18, ry + 10, 3, 3, rgb('8a6a4a'))
      still.rect(rx + 23, ry + 10, 3, 3, rgb('8a6a4a'))
      // the antenna
      line1(still, rx + 26, ry, rx + 34, ry - 14, rgb('c8c0b0'))
      still.set(rx + 34, ry - 15, rgb('e8e0d0'))
      glow(still, rx + 22, ry + 5, 10, 7, AMBER, 0.3, 3, 1.5)
    }

    // the plant: a pot and big leaves
    {
      const px = L.plant
      still.rect(px - 9, base - 14, 18, 14, rgb('9a4a28'))
      still.rect(px - 9, base - 14, 18, 3, rgb('c8703f'))
      still.rect(px - 9, base - 14, 4, 14, rgb('b8603a'))
      still.rect(px - 7, base - 2, 14, 2, rgb('6a2f1a'))
      const leaf = (cx: number, cy: number, ang: number, len: number, wid: number) => {
        const ca = Math.cos(ang)
        const sa = Math.sin(ang)
        const R = Math.ceil(len + 2)
        for (let y = -R; y <= R; y++) {
          for (let x = -R; x <= R; x++) {
            const u = x * ca + y * sa
            const v = -x * sa + y * ca
            if (u < 0 || u > len) continue
            const half = Math.sin((u / len) * Math.PI * 0.92 + 0.1) * wid
            if (Math.abs(v) > half) continue
            let c = v < 0 ? rgb('3f9a6f') : rgb('2e7d5b')
            if (Math.abs(v) > half - 1) c = rgb('1c4a3c')
            if (Math.abs(v) < 0.6) c = rgb('7acfa0')
            still.set(Math.round(cx + x), Math.round(cy + y), c)
          }
        }
      }
      const cy = base - 14
      const leaves: [number, number, number, number][] = [
        [-2.45, 22, 6, -2],
        [-2.0, 28, 7, 0],
        [-1.45, 32, 7, 0],
        [-1.0, 28, 7, 1],
        [-0.55, 22, 6, 2],
        [-2.8, 15, 5, -3],
        [-0.25, 16, 5, 3],
      ]
      for (const [a, len, wid, dx] of leaves) leaf(px + dx, cy, a, len, wid)
    }

    // ---------- the lamp's light, over everything it reaches ----------
    keepGlass(() => {
      const hx = lampHead.x
      const hy = lampHead.y
      glow(still, hx, hy + 8, 64, 52, AMBER, 0.46, 6, 1.7)
      // the cone: a regular dither, widening down to the desk
      for (let y = hy + 6; y < deskY + 6; y++) {
        const k = (y - (hy + 6)) / (deskY - hy)
        const half = 9 + k * 30
        for (let x = Math.round(hx - half); x <= hx + half; x++) {
          const edge = 1 - Math.abs(x - hx) / half
          if (bayer(x, y) < 0.5 * Math.min(1, edge * 2.2) * (1 - k * 0.3)) blendPx(still, x, y, AMBER, 0.3)
        }
      }
      glow(still, hx + 4, deskY + 3, 52, 9, AMBER, 0.65, 5, 1.2)
    })

    // ---------- the lamp itself ----------
    {
      const bx = L.lamp
      const hx = lampHead.x
      const hy = lampHead.y
      still.rect(bx - 9, base - 3, 18, 3, rgb('1f2850'))
      still.rect(bx - 9, base - 3, 18, 1, rgb('4a5aa0'))
      const elbow = { x: bx + 2, y: deskY - 30 }
      for (const [x0, y0, x1, y1] of [
        [bx, base - 3, elbow.x, elbow.y],
        [elbow.x, elbow.y, hx, hy - 6],
      ] as const) {
        line1(still, x0, y0, x1, y1, rgb('2a3468'))
        line1(still, x0 + 1, y0, x1 + 1, y1, rgb('5a6ab0'))
      }
      still.rect(elbow.x - 1, elbow.y - 1, 3, 3, rgb('7a8ad0'))
      // the shade: a funnel hanging from the arm, opening downward, with a bright lip
      fillPoly(still, [[hx - 4, hy - 6], [hx + 4, hy - 6], [hx + 11, hy + 5], [hx - 11, hy + 5]], rgb('2c3c80'))
      fillPoly(still, [[hx - 4, hy - 6], [hx - 1, hy - 6], [hx - 5, hy + 5], [hx - 11, hy + 5]], rgb('5a6cb8'))
      fillPoly(still, [[hx + 3, hy - 6], [hx + 4, hy - 6], [hx + 11, hy + 5], [hx + 8, hy + 5]], rgb('1c2760'))
      still.rect(hx - 11, hy + 5, 23, 1, AMBER)
      ellipse(still, hx, hy + 7, 8, 2.2, AMBER_HOT)
      still.set(hx - 1, hy + 9, AMBER_HOT)
    }

    // ---------- string lights across the top ----------
    interface Bulb {
      x: number
      y: number
      speed: number
      phase: number
    }
    const bulbs: Bulb[] = []
    {
      const n = Math.round(w / 15)
      let px = 0
      let py = 4
      for (let i = 0; i <= n * 6; i++) {
        const t = i / (n * 6)
        const x = Math.round(t * (w - 1))
        const y = Math.round(5 + Math.sin(t * Math.PI * n) * 0 + 7 * Math.pow(Math.sin(t * Math.PI * (n / 2)), 2))
        line1(still, px, py, x, y, rgb('141a30'))
        px = x
        py = y
      }
      for (let i = 1; i < n; i++) {
        const t = (i - 0.5) / (n / 1)
        const x = Math.round(t * (w - 1) + 4)
        const y = Math.round(5 + 7 * Math.pow(Math.sin(t * Math.PI * (n / 2)), 2)) + 2
        bulbs.push({ x, y, speed: 0.5 + rng() * 0.8, phase: rng() * 6.28 })
      }
    }
    keepGlass(() => {
      for (const b of bulbs) {
        glow(still, b.x, b.y, 7, 6, AMBER, 0.5, 3, 1.4)
        still.rect(b.x, b.y, 2, 2, AMBER_HOT)
      }
    })

    // ---------- the view through the glass ----------
    const glass = new Raster(w, h)
    skyGradient(glass, gx0, gx1, gy0, gy1, [[0, rgb('0a1034')], [0.4, rgb('1c2a6a')], [0.7, rgb('3c4a9c')], [1, rgb('8a64b4')]], 14)
    const moon = { x: gx0 + Math.round(gw * 0.72), y: gy0 + Math.round(gh * (portrait ? 0.18 : 0.26)), r: portrait ? 11 : 9 }
    glow(glass, moon.x, moon.y, moon.r * 3.4, moon.r * 3.4, rgb('b8c8ff'), 0.5, 5, 1.8)
    ellipse(glass, moon.x, moon.y, moon.r, moon.r, rgb('f4efe0'))
    for (const [dx, dy, rr] of [[-0.35, -0.25, 0.28], [0.3, 0.2, 0.22], [-0.1, 0.5, 0.15]] as const) ellipse(glass, moon.x + dx * moon.r, moon.y + dy * moon.r, rr * moon.r, rr * moon.r, rgb('d6d4d8'))
    // a few stars in the dark part of the sky
    for (let i = 0; i < Math.round((gw * gh) / 700); i++) {
      const x = gx0 + Math.floor(rng() * gw)
      const y = gy0 + Math.floor(rng() * gh * 0.4)
      if (Math.hypot(x - moon.x, y - moon.y) > moon.r * 3) glass.set(x, y, rgb('8a98d8'))
    }

    // clouds: one wide layer that drifts, drawn behind the skyline and in front of the moon
    const cloudW = gw * 2
    const clouds = new Raster(cloudW, gh)
    {
      for (let i = 0; i < 7; i++) {
        const cxp = (i + 0.3 + rng() * 0.4) * (cloudW / 7)
        const cyp = gh * (0.12 + rng() * 0.38)
        const len = 18 + rng() * 22
        for (let k = 0; k < 5; k++) ellipse(clouds, cxp + (k - 2) * len * 0.22, cyp + (rng() - 0.5) * 3, len * (0.18 + rng() * 0.1), 3 + rng() * 2.5, rgb('233070'))
        ellipse(clouds, cxp, cyp - 2, len * 0.34, 2.5, rgb('34449a'))
      }
    }

    // the skyline: two layers, with lit windows and a beacon on the tallest tower
    const city = new Raster(w, h)
    const beacons: { x: number; y: number }[] = []
    {
      const layer = (col: Rgb, edge: Rgb, minH: number, maxH: number, wMin: number, wMax: number, litP: number, lit: Rgb[]) => {
        let x = gx0 - 4
        while (x < gx1) {
          const bw = Math.round(wMin + rng() * (wMax - wMin))
          const bh = Math.round(minH + rng() * (maxH - minH))
          const top = gy1 - bh
          city.rect(x, top, bw, bh, col)
          city.rect(x, top, bw, 1, edge)
          if (rng() < 0.3) city.rect(x + 2, top - 3, Math.max(2, bw - 5), 3, col)
          if (rng() < 0.2) {
            city.rect(x + (bw >> 1), top - 8, 1, 8, col)
            beacons.push({ x: x + (bw >> 1), y: top - 8 })
          }
          for (let wy = top + 3; wy < gy1 - 2; wy += 4) {
            for (let wx = x + 2; wx < x + bw - 2; wx += 4) if (hash2(wx, wy, seed + 17) < litP) city.rect(wx, wy, 2, 2, lit[Math.floor(hash2(wx, wy, seed + 19) * lit.length)])
          }
          x += bw + (rng() < 0.3 ? 1 : 0)
        }
      }
      layer(rgb('2e3c86'), rgb('6a7ac8'), gh * 0.3, gh * 0.58, 8, 15, 0.08, [rgb('ffd88a'), rgb('9fdcff')])
      layer(rgb('0e1538'), rgb('34448c'), gh * 0.12, gh * 0.4, 10, 20, 0.14, [rgb('ffcc77'), rgb('ffb055'), rgb('7fd8ff'), rgb('ff8fb8')])
    }
    // bokeh: soft discs of city light on the wet glass
    const fx = new Raster(w, h)
    for (let i = 0; i < Math.round((gw * gh) / 520); i++) {
      const x = gx0 + 4 + rng() * (gw - 8)
      const y = gy1 - 4 - rng() * gh * 0.4
      const r = 2 + rng() * 2.4
      const c = [rgb('ffc66e'), rgb('ffb055'), rgb('7fd8ff'), rgb('ff8fb8')][Math.floor(rng() * 4)]
      for (let yy = -r; yy <= r; yy++) {
        for (let xx = -r; xx <= r; xx++) {
          if (xx * xx + yy * yy > r * r) continue
          if (bayer(Math.round(x + xx), Math.round(y + yy)) < 0.55) fx.set(Math.round(x + xx), Math.round(y + yy), mixRgb(rgb('1c2860'), c, 0.5))
        }
      }
    }
    // static droplets on the glass
    for (let i = 0; i < Math.round((gw * gh) / 260); i++) {
      const x = gx0 + 2 + Math.floor(rng() * (gw - 4))
      const y = gy0 + 2 + Math.floor(rng() * (gh - 4))
      fx.set(x, y, rgb('9fb4ff'))
      fx.set(x, y + 1, rgb('5a70c0'))
      if (rng() < 0.4) fx.set(x + 1, y + 1, rgb('5a70c0'))
    }

    // ---------- finish the still layer: the glass shows through where nothing is in front ----------
    for (let i = 0; i < still.w * still.h; i++) {
      const o = i * 4
      if (((still.data[o] << 16) | (still.data[o + 1] << 8) | still.data[o + 2]) === GLASS) still.data[o + 3] = 0
    }
    // the moonlight on the sill and the desk's near edge
    for (let x = fx0; x < fx1; x++) if (bayer(x, winY1 + 3) < 0.5) blendPx(still, x, winY1 + 3, rgb('b8c8ff'), 0.3)

    // ---------- dynamic parts ----------
    interface Drop {
      x: number
      y0: number
      speed: number
      len: number
    }
    const slides: Drop[] = []
    for (let i = 0; i < Math.round(gw / 14); i++) slides.push({ x: gx0 + 3 + Math.floor(rng() * (gw - 6)), y0: rng() * gh, speed: 3 + rng() * 6, len: 5 + Math.floor(rng() * 7) })
    interface Rain {
      x: number
      y: number
      v: number
      len: number
    }
    const rain: Rain[] = []
    for (let i = 0; i < Math.round((gw * gh) / 120); i++) rain.push({ x: rng() * (gw + 30), y: rng() * gh, v: 90 + rng() * 60, len: 3 + Math.floor(rng() * 4) })
    const rainCol = rgb('9fb0f0')
    const drawGlassDynamic = (r: Raster, t: number) => {
      // sky and moon
      for (let y = gy0; y < gy1; y++) for (let x = gx0; x < gx1; x++) r.set(x, y, glass.get(x, y))
      // drifting clouds, a little more than a pixel every two seconds
      const off = Math.floor(mod(t * 0.7, cloudW))
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const sx = (x + off) % cloudW
          const i = (y * cloudW + sx) * 4
          if (clouds.data[i + 3] === 0) continue
          // the moon shines through the thin edge: clouds are dithered over it
          const near = Math.hypot(gx0 + x - moon.x, gy0 + y - moon.y) < moon.r + 2
          if (near && bayer(x, y) < 0.5) continue
          r.set(gx0 + x, gy0 + y, mixRgb(r.get(gx0 + x, gy0 + y), (clouds.data[i] << 16) | (clouds.data[i + 1] << 8) | clouds.data[i + 2], 0.8))
        }
      }
      blit(r, city, 0, 0)
      for (const b of beacons) if (Math.sin(t * 2.2 + b.x) > 0.2) r.set(b.x, b.y, rgb('ff4a5a'))
      blit(r, fx, 0, 0)
      // sliding drops: a bright head and a fading trail
      for (const d of slides) {
        const p = mod(d.y0 + d.speed * t, gh + d.len + 4)
        const y = gy0 + Math.round(p) - d.len
        for (let i = 0; i < d.len; i++) {
          const yy = y + i
          if (yy < gy0 || yy >= gy1) continue
          blendPx(r, d.x, yy, rainCol, 0.1 + (0.5 * i) / d.len)
        }
        if (y + d.len >= gy0 && y + d.len < gy1) {
          r.set(d.x, y + d.len, rgb('dfe8ff'))
          r.set(d.x, y + d.len + 1 < gy1 ? y + d.len + 1 : y + d.len, rgb('7a90e0'))
        }
      }
      // falling rain, in the dark outside
      for (const q of rain) {
        const p = mod(q.y + q.v * t, gh + q.len + 4)
        const x = q.x - 0.25 * p
        for (let i = 0; i < q.len; i++) {
          const xx = gx0 + Math.round(mod(x - 0.25 * i, gw))
          const yy = gy0 + Math.round(p - q.len + i)
          if (yy >= gy0 && yy < gy1) blendPx(r, xx, yy, rainCol, 0.12 + (0.22 * (i + 1)) / q.len)
        }
      }
    }

    // steam above the mug
    const steam = Array.from({ length: 3 }, (_, i) => ({ phase: i / 3, dx: (i - 1) * 2 }))
    const drawSteam = (r: Raster, t: number) => {
      for (const s of steam) {
        for (let k = 0; k < 16; k++) {
          const p = mod(t * 0.28 + s.phase, 1)
          const y = base - 12 - k - p * 4
          const x = mugX + 5 + s.dx + Math.sin(k * 0.55 + t * 1.2 + s.phase * 7) * (1 + k * 0.1)
          blendPx(r, Math.round(x), Math.round(y), CREAM, clamp01(0.5 - k * 0.03) * (0.5 + 0.5 * Math.sin((p + k * 0.04) * 6.28)))
        }
      }
    }

    // the cat, asleep on the sill
    const drawCat = (r: Raster, breath: number) => {
      const cx = L.cat
      const sy = winY1 + 3
      const bodyRy = 8 + breath
      const cy = sy - bodyRy + 1
      const body = (x: number, y: number) => ((x - cx) / 17) ** 2 + ((y - cy) / bodyRy) ** 2 <= 1
      for (let y = Math.floor(cy - bodyRy); y <= sy; y++) {
        for (let x = cx - 17; x <= cx + 17; x++) {
          if (!body(x, y)) continue
          // the lamp is on the left: that side is the warm one
          const t = (x - (cx - 17)) / 34
          let c = t < 0.3 ? ORANGE_LIGHT : t < 0.75 ? ORANGE : ORANGE_DARK
          // tabby stripes on the back
          if ((x + Math.floor((y - cy) * 0.5)) % 5 === 0 && y < cy + 2) c = ORANGE_DARK
          if (y > sy - 3) c = mixRgb(c, rgb('2a1810'), 0.25)
          r.set(x, y, c)
        }
      }
      // the moonlit rim along the top
      for (let x = cx - 12; x <= cx + 16; x++) {
        for (let y = Math.floor(cy - bodyRy) - 1; y <= cy; y++) {
          if (body(x, y + 1) && !body(x, y)) r.set(x, y + 1, mixRgb(ORANGE, rgb('a8c0ff'), 0.55))
        }
      }
      // the head, resting on the front paws
      const hx = cx - 14
      const hy = sy - 6
      ellipse(r, hx, hy, 6.5, 5.5, ORANGE_LIGHT)
      ellipse(r, hx + 2, hy + 1, 4.5, 4, ORANGE)
      // ears
      fillPoly(r, [[hx - 6, hy - 3], [hx - 4, hy - 9], [hx - 1, hy - 5]], ORANGE_LIGHT)
      fillPoly(r, [[hx + 1, hy - 5], [hx + 4, hy - 9], [hx + 6, hy - 3]], ORANGE)
      r.set(hx - 4, hy - 6, rgb('ff9a9a'))
      r.set(hx + 4, hy - 6, rgb('d8685a'))
      // closed eyes, a tiny nose, whiskers of light
      line1(r, hx - 4, hy - 1, hx - 2, hy - 1, ORANGE_DARK)
      line1(r, hx + 1, hy - 1, hx + 3, hy - 1, ORANGE_DARK)
      r.set(hx - 1, hy + 1, rgb('ff9a9a'))
      r.set(hx - 1, hy + 2, ORANGE_DARK)
      // front paws and the tail curling down the sill
      ellipse(r, hx + 5, sy - 1, 4, 2, ORANGE_LIGHT)
      for (const [x, y] of [[cx + 17, sy - 3], [cx + 19, sy - 2], [cx + 21, sy], [cx + 22, sy + 2], [cx + 22, sy + 5], [cx + 20, sy + 7], [cx + 18, sy + 8]] as const) {
        ellipse(r, x, y, 2, 2, y > sy + 2 ? ORANGE_DARK : ORANGE)
      }
      r.set(cx + 18, sy + 8, rgb('ffe6c8'))
    }

    return {
      w,
      h,
      animated: true,
      frame(r, t) {
        drawGlassDynamic(r, t)
        blit(r, still, 0, 0)
        drawSteam(r, t)
        drawCat(r, Math.sin(t * 1.9) > 0.2 ? 1 : 0)
        for (const b of bulbs) {
          const on = Math.sin(t * b.speed + b.phase) > -0.5
          r.rect(b.x, b.y, 2, 2, on ? AMBER_HOT : mixRgb(AMBER, BLACK, 0.4))
        }
        // the radio's red light blinks slowly
        const rx = L.radio
        if (Math.sin(t * 1.4) > 0.5) r.set(rx + 22, base - 16 + 4, rgb('ff8a7a'))
      },
    }
  },
})
