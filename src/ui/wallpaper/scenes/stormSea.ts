// "storm-sea": an original pixel-art scene. A storm at sea: heavy grey-blue cloud banks over a pale band of storm light at the
// horizon, a rolling sea whose whitecaps move in steps, slanted rain, and a lighthouse on a dark rock at the side whose beam sweeps
// across the water. Now and then a far bolt of lightning flickers inside the clouds. Everything is drawn in code from the Theme's
// colours (slate from bg, foam and rain from fg, the lamp from accent, the stripes from error). No words, no logos, no people.
// Composition: the lighthouse stands at the right edge (lower right on a tall screen), the middle stays open sky and sea, so it
// reads under panels. Motion is a pure function of t: waves, rain, the beam and the lightning come from t alone; t = 0 is the
// still frame (reduced motion, phones). The rain lives in preallocated typed arrays: drawing a frame allocates nothing.
import { Raster, bayer, hash2, makeRng, mixRgb as mx, type Rgb } from '../raster'
import { BLACK, blendPx, clamp01, fillPoly, glow, line1, rgb, skyGradient } from './kit'
import { defineScene } from './types'

/** Smooth 1D value noise in 0..1: `scale` px between lattice points. */
function noise1(x: number, scale: number, seed: number): number {
  const p = x / scale
  const i = Math.floor(p)
  const f = p - i
  const s = f * f * (3 - 2 * f)
  return hash2(i, 0, seed) * (1 - s) + hash2(i + 1, 0, seed) * s
}

const wrap = (v: number, m: number): number => v - Math.floor(v / m) * m

export default defineScene({
  id: 'storm-sea',
  label: 'storm at sea, a lighthouse',
  create({ w, h, seed, tokens: tk }) {
    const u = Math.max(0.2, Math.min(w, h) / 180)
    const portrait = h > w
    const rng = makeRng(seed ^ 0x57a3e5)

    // ---------- palette ----------
    const BG = rgb(tk.bg)
    const MUT = rgb(tk.muted)
    const FG = rgb(tk.fg)
    const ACC = rgb(tk.accent)
    const ERR = rgb(tk.error)
    const top = mx(BG, BLACK, 0.3)
    const mid = mx(BG, MUT, 0.16)
    const stormLight = mx(BG, MUT, 0.5)
    const cloudFar = mx(BG, MUT, 0.3)
    const cloudMid = mx(BG, MUT, 0.18)
    const cloudNear = mx(BG, BLACK, 0.22)
    const cloudRim = mx(cloudNear, MUT, 0.35)
    const seaFar = mx(BG, MUT, 0.32)
    const seaDeep = mx(BG, BLACK, 0.35)
    const trough = mx(BG, BLACK, 0.45)
    const foam = mx(FG, MUT, 0.25)
    const foamDim = mx(FG, BG, 0.5)
    const rainC = mx(FG, BG, 0.62)
    const rock = mx(BG, BLACK, 0.5)
    const rockLit = mx(rock, MUT, 0.25)
    const towerC = mx(FG, MUT, 0.35)
    const towerShade = mx(towerC, BG, 0.4)
    const stripe = mx(ERR, BG, 0.35)
    const stripeShade = mx(stripe, BG, 0.4)
    const lamp = mx(ACC, FG, 0.2)
    const boltC = mx(FG, ACC, 0.08)

    // ---------- layout ----------
    const hY = Math.max(2, Math.round(h * (portrait ? 0.52 : 0.56)))
    const lhX = Math.round(w * (portrait ? 0.78 : 0.84))
    const rockTop = hY + Math.round(4 * u)
    const towerH = Math.max(6, Math.round(Math.min(h * 0.34, 64 * u)))
    const towerW = Math.max(3, Math.round(12 * u))
    const lampY = rockTop - towerH - Math.round(4 * u)

    const base = new Raster(w, h)

    // ---------- sky and clouds ----------
    skyGradient(base, 0, w, 0, hY, [[0, top], [0.55, mid], [1, stormLight]], 12)
    /** One cloud bank: from a billowy top edge to a ragged bottom edge, dithered at both. */
    const bank = (yBottom: number, thick: number, c: Rgb, rim: Rgb | null, s: number) => {
      for (let x = 0; x < w; x++) {
        const yb = yBottom + (noise1(x, 26 * u, s) - 0.5) * thick * 0.7 + (noise1(x, 7 * u, s + 1) - 0.5) * thick * 0.25
        const yt = yb - thick * (0.45 + 0.75 * noise1(x, 34 * u, s + 2))
        for (let y = Math.max(0, Math.floor(yt)); y < Math.min(hY, Math.ceil(yb)); y++) {
          const edge = Math.min(y - yt, yb - y)
          if (edge < 1.5 && bayer(x, y) > edge / 1.5) continue
          base.set(x, y, rim && yb - y < 1.5 ? rim : c)
        }
      }
    }
    bank(hY * 0.34, hY * 0.4, cloudFar, null, seed + 11)
    bank(hY * 0.56, hY * 0.36, cloudMid, null, seed + 23)
    bank(hY * 0.22, hY * 0.42, cloudNear, cloudRim, seed + 37)
    bank(hY * 0.8, hY * 0.18, mx(cloudMid, BLACK, 0.15), mx(cloudMid, MUT, 0.2), seed + 41)

    // ---------- the sea ----------
    skyGradient(base, 0, w, hY, h, [[0, seaFar], [0.25, mx(seaFar, seaDeep, 0.5)], [1, seaDeep]], 10)
    for (let x = 0; x < w; x++) base.set(x, hY, mx(stormLight, FG, 0.15)) // the bright line of the horizon
    // swell rows, closer together near the horizon; each a dark trough under a crest that moves in the frames
    interface Row {
      y: number
      amp: number
      f: number
      ph: number
      v: number
      cap: number
    }
    const rows: Row[] = []
    const nRows = Math.max(3, Math.round((h - hY) / (7 * u)))
    for (let k = 1; k <= nRows; k++) {
      const p = k / (nRows + 0.5)
      rows.push({
        y: hY + (h - hY) * Math.pow(p, 1.55),
        amp: 0.6 + p * 3.2 * u,
        f: (0.09 + rng() * 0.05) / (0.6 + p * 1.6) / u,
        ph: rng() * Math.PI * 2,
        v: 0.5 + rng() * 0.5,
        cap: 0.72 - p * 0.2,
      })
    }
    for (const r of rows) {
      for (let x = 0; x < w; x++) {
        const y = Math.round(r.y + r.amp * Math.sin(x * r.f + r.ph))
        base.set(x, y + 1, trough)
        if (hash2(x, y, seed + 5) < 0.35) base.set(x, y + 2, mx(trough, seaDeep, 0.5))
      }
    }

    // ---------- the rock and the lighthouse ----------
    // a jagged outcrop at the horizon, the sea breaking white around its foot
    const rx0 = Math.round(lhX - 24 * u)
    const rx1 = Math.round(lhX + 26 * u)
    const rockBot = Math.round(rockTop + 9 * u + 2)
    fillPoly(
      base,
      [[rx0, rockBot], [rx0 + 5 * u, rockTop + 4 * u], [lhX - 12 * u, rockTop + 1], [lhX - 4 * u, rockTop - 2], [lhX + 7 * u, rockTop - 1], [lhX + 15 * u, rockTop + 3 * u], [rx1, rockBot]],
      (x, y) => (hash2(x, y, seed + 7) < 0.1 || (y < rockTop + 2 * u && x < lhX) ? rockLit : rock),
    )
    for (let x = rx0 - Math.round(6 * u); x <= rx1 + Math.round(6 * u); x++) {
      const k = Math.min(x - rx0 + 6 * u, rx1 + 6 * u - x) / (6 * u)
      for (let j = 0; j < 3; j++) if (hash2(x, j, seed + 8) < 0.55 * clamp01(k)) base.set(x, rockBot - 1 + j, j === 0 ? foam : foamDim)
    }
    // the tower: tapered, striped, shaded on its right
    const tBase = rockTop - 1
    const tTop = rockTop - towerH
    for (let y = tTop; y <= tBase; y++) {
      const p = (y - tTop) / Math.max(1, tBase - tTop)
      const half = towerW * (0.55 + 0.45 * p) * 0.5
      const band = Math.floor(((y - tTop) / Math.max(1, towerH)) * 4) & 1
      for (let x = Math.round(lhX - half); x <= Math.round(lhX + half); x++) {
        const shade = x > lhX + half * 0.25
        base.set(x, y, band ? (shade ? stripeShade : stripe) : shade ? towerShade : towerC)
      }
    }
    // gallery, lantern room, roof
    const gW = Math.round(towerW * 0.75)
    base.rect(lhX - gW, tTop - 1, gW * 2 + 1, 1, rock)
    base.rect(lhX - gW + 1, lampY, gW * 2 - 1, tTop - 1 - lampY, rock)
    base.rect(lhX - gW + 2, lampY + 1, gW * 2 - 3, Math.max(1, tTop - lampY - 3), lamp)
    fillPoly(base, [[lhX - gW, lampY], [lhX + 0.5, lampY - 3 * u - 1], [lhX + gW + 1, lampY]], rock)
    glow(base, lhX + 0.5, lampY + 1, 10 * u + 3, 8 * u + 3, ACC, 0.32, 3)
    const lampCy = lampY + Math.max(1, Math.floor((tTop - lampY) / 2))

    // ---------- rain: preallocated pool ----------
    const nRain = Math.max(16, Math.round((w * h) / 260))
    const rx = new Float32Array(nRain)
    const ry = new Float32Array(nRain)
    const rv = new Float32Array(nRain)
    const rl = new Uint8Array(nRain)
    for (let i = 0; i < nRain; i++) {
      rx[i] = rng() * (w + 20)
      ry[i] = rng() * (h + 10)
      rv[i] = 60 + rng() * 40
      rl[i] = rng() < 0.3 ? 4 : 3
    }
    const beamLen = Math.max(8, Math.round(w * (portrait ? 0.6 : 0.42)))
    const P = 11 // seconds between chances of lightning

    return {
      w,
      h,
      animated: true,
      frame(r, t) {
        r.copyFrom(base)
        // the lighthouse beam: a wedge that sweeps (stepped, 8 positions a second); its length shows the angle
        const a = Math.PI + Math.floor(t * 8) / 8 * 0.55
        const c = Math.cos(a)
        const len = Math.abs(c) * beamLen
        const dir = c < 0 ? -1 : 1
        for (let d = 2; d < len; d++) {
          const x = Math.round(lhX + dir * d)
          if (x < 0 || x >= w) break
          const half = 0.6 + d * 0.06
          const al = 0.32 * (1 - d / (len + 1))
          for (let y = Math.floor(lampCy - half); y <= Math.ceil(lampCy + half); y++) if (al * 4 > bayer(x, y)) blendPx(r, x, y, ACC, Math.min(0.45, al))
        }
        if (Math.sin(a) > 0.92) glow(r, lhX + 0.5, lampCy, 9 * u + 3, 9 * u + 3, lamp, 0.5, 3) // turned toward us: a flash
        // whitecaps: foam on the crests where the swell peaks, moving in steps
        const ts = Math.floor(t * 6) / 6
        for (let k = 0; k < rows.length; k++) {
          const row = rows[k]
          const shift = ts * row.v
          for (let x = 0; x < w; x++) {
            const s = Math.sin(x * row.f + row.ph - shift)
            if (s < row.cap) continue
            const y = Math.round(row.y + row.amp * Math.sin(x * row.f + row.ph)) - (s > 0.93 ? 1 : 0)
            if (x > rx0 && x < rx1 && y < rockBot) continue // not over the rock
            r.set(x, y, s > 0.9 ? foam : foamDim)
          }
        }
        // lightning: in some 11 s windows, a short flicker far inside the clouds
        const cycle = Math.floor(t / P)
        const ph = t / P - cycle
        if (t > 0 && ph > 0.3 && ph < 0.335 && hash2(cycle, 3, seed) < 0.75) {
          const bx = Math.round(w * (0.12 + 0.5 * hash2(cycle, 4, seed)))
          const by0 = Math.round(hY * 0.3)
          glow(r, bx, by0 + hY * 0.1, 26 * u + 4, 12 * u + 3, MUT, 0.35, 3)
          let x = bx
          let y = by0
          const end = hY - 1
          for (let n = 0; y < end && n < 64; n++) {
            const ny = Math.min(end, y + 2 + Math.round(hash2(cycle, n, seed + 9) * 4 * u))
            const nx = x + Math.round((hash2(cycle, n, seed + 10) - 0.5) * 6 * u)
            line1(r, x, y, nx, ny, boltC)
            x = nx
            y = ny
          }
        }
        // rain: slanted streaks, blown from the left
        const loopW = w + 20
        const loopH = h + 10
        for (let i = 0; i < nRain; i++) {
          const yy = wrap(ry[i] + rv[i] * t, loopH) - 5
          const xx = wrap(rx[i] + rv[i] * 0.35 * t, loopW) - 10
          for (let j = 0; j < rl[i]; j++) {
            const px = Math.round(xx - j * 0.35)
            const py = Math.round(yy - j)
            if (px >= 0 && py >= 0 && px < w && py < h) blendPx(r, px, py, rainC, clamp01(0.75 - j * 0.15))
          }
        }
      },
    }
  },
})
