// "daylight": an original pixel-art scene whose sky follows the local clock. Pink at dawn, blue at noon, orange at sunset, a
// pastel night with a moon and a few stars. The sun (or the moon) moves along an arc, pixel clouds drift across, and soft green
// hills with round trees sit low, so the middle of the screen stays a calm sky under the panels. No words, no logos, no people.
//
// Time of day comes from `daylightClock` (local hours, 0..24): the sky is redrawn when the 10-minute slot changes, so a page
// left open all day goes from morning to evening. Tests set the clock to a fixed hour. Motion, like the other scenes, is a pure
// function of t for one slot: the clouds and two birds move with t, and t = 0 is the still frame (reduced motion). The cloud
// and bird positions are preallocated: a frame allocates nothing, except the redraw of the sky once per slot.
import { Raster, bayer, hash2, makeRng, mixRgb as mx, type Rgb } from '../raster'
import { BLACK, WHITE, clamp01, ellipse, glow, rgb, skyGradient } from './kit'
import { defineScene } from './types'

/** The local hour, 0..24. Replaced in tests with a fixed hour. */
export const daylightClock = {
  hours: (): number => {
    const d = new Date()
    return d.getHours() + d.getMinutes() / 60
  },
}

/** Slots per hour: the sky is redrawn when the slot changes (every 10 minutes). */
const SLOTS_PER_HOUR = 6

/** Sky keyframes through the day: hour, zenith colour, horizon colour, light on the land (0 night .. 1 noon). */
const SKY: readonly [number, Rgb, Rgb, number][] = [
  [0, rgb('#28356a'), rgb('#5d5f9e'), 0.1],
  [4.5, rgb('#2f3d74'), rgb('#6a62a0'), 0.12],
  [6, rgb('#8299d6'), rgb('#f7b3c6'), 0.45],
  [7.5, rgb('#8fc0ee'), rgb('#fde0c2'), 0.75],
  [12, rgb('#5aaef0'), rgb('#cdeaff'), 1],
  [16.5, rgb('#72b2ea'), rgb('#fde3b0'), 0.9],
  [19, rgb('#6b74c6'), rgb('#ff9966'), 0.55],
  [20.5, rgb('#46508f'), rgb('#d48aa6'), 0.28],
  [22, rgb('#2c3a6e'), rgb('#62629f'), 0.12],
  [24, rgb('#28356a'), rgb('#5d5f9e'), 0.1],
]

/** The sky at an hour: zenith, horizon and the land's light, blended between the two keyframes around it. Pure. */
export function skyAt(hour: number): { top: Rgb; horizon: Rgb; light: number } {
  const hr = ((hour % 24) + 24) % 24
  let i = 1
  while (i < SKY.length - 1 && SKY[i][0] <= hr) i++
  const [h0, t0, z0, l0] = SKY[i - 1]
  const [h1, t1, z1, l1] = SKY[i]
  const f = clamp01((hr - h0) / (h1 - h0 || 1))
  return { top: mx(t0, t1, f), horizon: mx(z0, z1, f), light: l0 + (l1 - l0) * f }
}

/** Where the sun (day, 6..20 h) or the moon (night) sits on its arc: 0..1 across, 0..1 up. */
export function arcAt(hour: number): { sun: boolean; across: number; up: number } {
  const hr = ((hour % 24) + 24) % 24
  const sun = hr >= 6 && hr < 20
  const p = sun ? (hr - 6) / 14 : (hr >= 20 ? hr - 20 : hr + 4) / 10
  return { sun, across: p, up: Math.sin(Math.PI * p) }
}

const CLOUD_MAX = 9

export default defineScene({
  id: 'daylight',
  label: 'daylight hills under a sky that follows the clock',
  create({ w, h, seed, tokens: tk }) {
    const u = Math.min(w, h) / 180
    const portrait = h > w
    const rng = makeRng(seed ^ 0xd4711)
    const GRN = rgb(tk.accent2)
    const FG = rgb(tk.fg)

    // ---------- layout (fixed for the scene's life) ----------
    const horizon = Math.round(h * (portrait ? 0.74 : 0.7))
    const farHill = (x: number) => horizon - Math.round((6 + 4 * Math.sin(x * 0.021 + seed * 0.001) + 3 * Math.sin(x * 0.057 + 1.3)) * u)
    const midHill = (x: number) => horizon - Math.round((1 + 3 * Math.sin(x * 0.031 + 0.7) + 2 * Math.sin(x * 0.083 + 2.4)) * u)
    const nearHill = (x: number) => horizon + Math.round((5 + 4 * Math.sin(x * 0.017 + 2.1) + 2 * Math.sin(x * 0.049)) * u)
    const trees: [number, number][] = []
    const nTrees = Math.max(3, Math.round(w / 34))
    for (let i = 0; i < nTrees; i++) {
      const x = Math.round(((i + 0.2 + rng() * 0.6) * w) / nTrees)
      if (!portrait && Math.abs(x - w / 2) < w * 0.1) continue // the middle stays open
      trees.push([x, Math.max(3, Math.round((3 + rng() * 3) * u))])
    }

    // ---------- clouds: preallocated ----------
    const nClouds = Math.max(3, Math.min(CLOUD_MAX, Math.round(w / 55)))
    const cx0 = new Float32Array(nClouds)
    const cy = new Float32Array(nClouds)
    const cv = new Float32Array(nClouds)
    const cs = new Float32Array(nClouds)
    for (let i = 0; i < nClouds; i++) {
      cx0[i] = rng() * (w + 60)
      cy[i] = Math.round(horizon * (0.12 + 0.55 * rng()))
      cv[i] = (0.6 + rng() * 1.4) * u
      cs[i] = (0.7 + rng() * 0.7) * u
    }

    const base = new Raster(w, h)
    let slot = -1
    let cloud: Rgb = WHITE
    let cloudShade: Rgb = WHITE
    let cloudLit: Rgb = WHITE
    let birdC: Rgb = BLACK
    let night = false

    /** Redraw everything that depends on the time of day. */
    const paint = (hour: number) => {
      const sky = skyAt(hour)
      const arc = arcAt(hour)
      night = sky.light < 0.3
      skyGradient(base, 0, w, 0, horizon + 2, [[0, sky.top], [0.6, mx(sky.top, sky.horizon, 0.55)], [1, sky.horizon]], 20)
      // stars at night, a few, steady
      if (night) {
        const star = mx(WHITE, sky.top, 0.35)
        for (let i = 0; i < Math.round((w * h) / 700); i++) {
          const x = Math.floor(hash2(i, 1, seed) * w)
          const y = Math.floor(hash2(i, 2, seed) * horizon * 0.6)
          base.set(x, y, star)
        }
      }
      // the sun or the moon on its arc
      const bx = Math.round(w * (0.08 + 0.84 * arc.across))
      const by = Math.round(horizon - (horizon * (portrait ? 0.62 : 0.78)) * arc.up + 2 * u)
      const rad = Math.max(3, Math.round((arc.sun ? 9 : 7) * u))
      if (arc.sun) {
        const warm = sky.light < 0.7 // low sun: orange
        const sunC = warm ? rgb('#ffb15c') : rgb('#fff3b0')
        glow(base, bx, by, rad * 3.4, rad * 3.4, mx(sunC, WHITE, 0.3), warm ? 0.35 : 0.28, 6)
        ellipse(base, bx, by, rad, rad, sunC)
      } else {
        const moonC = rgb('#f4f1ff')
        glow(base, bx, by, rad * 3, rad * 3, moonC, 0.18, 4)
        ellipse(base, bx, by, rad, rad, moonC)
        ellipse(base, bx + Math.round(rad * 0.45), by - Math.round(rad * 0.2), Math.round(rad * 0.85), Math.round(rad * 0.85), mx(sky.top, sky.horizon, 0.3)) // a crescent
      }
      // the land: far hills, near hills, trees, tinted by the light of the hour
      const dark = mx(rgb('#1d2550'), sky.horizon, 0.25)
      const lit = (c: Rgb) => mx(dark, mx(c, sky.horizon, 0.12), 0.35 + 0.65 * sky.light)
      const far = lit(mx(GRN, rgb('#8fb7c9'), 0.55))
      const farRim = mx(far, sky.horizon, 0.35)
      const farShade = mx(far, dark, 0.15)
      const mid = lit(mx(GRN, rgb('#86c08a'), 0.5))
      const midRim = mx(mid, sky.horizon, 0.3)
      const midShade = mx(mid, dark, 0.12)
      // the near hills in four bands, lighter on the crest, darker towards the foot of the screen
      const nearBands: Rgb[] = [
        lit(mx(GRN, rgb('#b6e07a'), 0.4)),
        lit(mx(GRN, rgb('#9ad26a'), 0.45)),
        lit(mx(GRN, rgb('#77b85a'), 0.42)),
        lit(mx(GRN, rgb('#5a9a4a'), 0.4)),
      ]
      const path = lit(rgb('#e8d6a8'))
      const pathEdge = mx(path, nearBands[2], 0.45)
      const flowers: Rgb[] = [lit(rgb('#ffffff')), lit(rgb('#ffd34d')), lit(rgb('#ff8fb1')), lit(rgb('#b89cff'))]
      const trunk = lit(rgb('#7a5a3a'))
      const leaves: Rgb[] = [lit(mx(GRN, rgb('#2f6e33'), 0.5)), lit(mx(GRN, rgb('#3f8a3a'), 0.5)), lit(mx(GRN, rgb('#62a948'), 0.5)), lit(mx(GRN, rgb('#8cd06a'), 0.5))]
      for (let x = 0; x < w; x++) {
        const fy = farHill(x)
        for (let y = fy; y < h; y++) base.set(x, y, y === fy ? farRim : y - fy > 3 * u && bayer(x, y) < 0.3 ? farShade : far)
        const my = midHill(x)
        for (let y = my; y < h; y++) base.set(x, y, y === my ? midRim : y - my > 2 * u && bayer(x, y) < 0.4 ? midShade : mid)
        const ny = nearHill(x)
        for (let y = ny; y < h; y++) {
          const depth = (y - ny) / Math.max(1, h - ny)
          const band = Math.min(3, Math.floor(depth * 4 + bayer(x, y) * 0.9))
          base.set(x, y, y === ny ? nearBands[0] : nearBands[Math.max(1, band)])
          if (y > ny + 2 && hash2(x, y, seed + 5) < 0.012) base.set(x, y, flowers[Math.floor(hash2(x, y, seed + 6) * 4)])
        }
      }
      // small far trees along the middle range, each a little hazier than the one before
      const nFar = Math.max(6, Math.round(w / 40))
      for (let i = 0; i < nFar; i++) {
        const fx = Math.round(((i + 0.5) * w) / nFar + (hash2(i, 9, seed) - 0.5) * 12)
        const fy = midHill(fx) - 2
        const haze = 0.2 + (0.4 * i) / nFar
        const c = mx(leaves[1], sky.horizon, haze)
        ellipse(base, fx, fy, Math.max(1, Math.round(2 * u)), Math.max(1, Math.round(2 * u)), c)
        base.set(fx - 1, fy - 1, mx(leaves[3], sky.horizon, haze))
      }
      // a footpath winding from the bottom of the screen up into the hills
      const px0 = Math.round(w * (portrait ? 0.62 : 0.68))
      for (let y = h - 1; y > nearHill(px0) + 2; y--) {
        const f = (h - y) / Math.max(1, h - nearHill(px0))
        const half = Math.max(1, Math.round((1 - f) * 7 * u))
        const xm = Math.round(px0 + Math.sin(f * 4) * 10 * u * (1 - f))
        for (let x = xm - half; x <= xm + half; x++) base.set(x, y, x === xm - half || x === xm + half ? pathEdge : path)
      }
      // a small farmhouse on the near hill, its window lit after dark
      const hx = Math.round(w * (portrait ? 0.22 : 0.16))
      const hy = nearHill(hx + 4)
      const hw = Math.max(6, Math.round(9 * u))
      const hh = Math.max(4, Math.round(6 * u))
      base.rect(hx, hy - hh, hw, hh + 1, lit(rgb('#f2ead8')))
      base.rect(hx + hw - 2, hy - hh, 2, hh + 1, lit(rgb('#d9cdb2')))
      for (let j = 0; j < Math.round(hh * 0.7); j++) base.rect(hx - 1 + j, hy - hh - 1 - j, hw + 2 - j * 2, 1, lit(rgb('#c4553f')))
      base.rect(hx + 2, hy - hh + 2, 2, 2, sky.light < 0.4 ? rgb('#ffd36b') : lit(rgb('#6f8fb0')))
      base.rect(hx + hw - 4, hy - 3, 2, 3, lit(rgb('#7a5a3a')))
      for (const [tx, tr] of trees) {
        // a smaller tree is further away: it takes more of the sky's haze
        const haze = clamp01(0.35 - tr / (20 * u))
        const tint = (c: Rgb) => mx(c, sky.horizon, haze)
        const ty = nearHill(tx) - tr
        base.rect(tx, ty + tr - 1, 1, Math.round(tr * 0.9) + 1, tint(trunk))
        ellipse(base, tx + 1, ty + 1, tr, tr, tint(leaves[0]))
        ellipse(base, tx, ty, tr, tr, tint(leaves[1]))
        const r2 = Math.max(1, Math.round(tr * 0.6))
        ellipse(base, tx - Math.round(tr * 0.25), ty - Math.round(tr * 0.25), r2, r2, tint(leaves[2]))
        base.set(tx - Math.round(tr * 0.45), ty - Math.round(tr * 0.5), tint(leaves[3]))
      }
      // clouds take the colour of the hour: white by day, pink or orange near the horizon at dawn and dusk, grey-blue at night
      const warmth = 1 - Math.abs(sky.light - 0.5) * 2 // 1 at dawn and dusk
      cloud = night ? mx(sky.top, WHITE, 0.32) : mx(WHITE, sky.horizon, 0.25 + 0.35 * clamp01(warmth))
      cloudShade = mx(cloud, sky.top, 0.3)
      cloudLit = mx(cloud, WHITE, 0.5)
      birdC = night ? mx(sky.top, WHITE, 0.2) : mx(FG, sky.top, 0.25)
    }

    return {
      w,
      h,
      animated: true,
      frame(r, t) {
        const hour = daylightClock.hours()
        const s = Math.floor(hour * SLOTS_PER_HOUR)
        if (s !== slot) {
          slot = s
          paint(s / SLOTS_PER_HOUR)
        }
        r.copyFrom(base)
        // clouds drift right and come back round
        const loop = w + 60
        for (let i = 0; i < nClouds; i++) {
          const x = ((cx0[i] + cv[i] * t) % loop) - 30
          const y = cy[i]
          const k = cs[i]
          const rx = Math.round(10 * k)
          const ry = Math.max(2, Math.round(3 * k))
          ellipse(r, x, y + 1, rx, ry, cloudShade)
          ellipse(r, x, y, rx, ry, cloud)
          ellipse(r, x - rx * 0.35, y - ry * 0.8, rx * 0.5, ry * 1.1, cloud)
          ellipse(r, x + rx * 0.3, y - ry * 0.6, rx * 0.45, ry, cloud)
          ellipse(r, x - rx * 0.45, y - ry * 1.2, rx * 0.25, ry * 0.4, cloudLit)
        }
        // two birds by day: a slow glide, the wings flap in two steps
        if (!night) {
          for (let b = 0; b < 2; b++) {
            const bx = Math.round(((t * (4 + b) * u + hash2(b, 3, seed) * w) % (w + 20)) - 10)
            const by = Math.round(horizon * (0.25 + 0.15 * b) + Math.sin(t * 0.3 + b) * 2)
            const up = (Math.floor(t * 2 + b) & 1) === 0
            r.set(bx, by, birdC)
            r.set(bx - 1, by + (up ? -1 : 0), birdC)
            r.set(bx + 1, by + (up ? -1 : 0), birdC)
            r.set(bx - 2, by + (up ? -1 : 1), birdC)
            r.set(bx + 2, by + (up ? -1 : 1), birdC)
          }
        }
      },
    }
  },
})
