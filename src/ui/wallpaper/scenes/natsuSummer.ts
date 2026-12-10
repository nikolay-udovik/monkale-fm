// "natsu-summer": an original pixel-art scene. An anime summer afternoon: a deep blue sky with towering cumulus, utility poles and power
// lines receding along a country road, a patchwork of rice paddies, a distant railway crossing with a small train, and heat haze at the
// horizon. Saturated blue, white, green and warm sunlight. Motion: drifting clouds, swallows, the crossing lamps, a slow train, haze.
import { Raster, bayer, hash2, makeRng, mixRgb, type Rgb } from '../raster'
import { WHITE, blit, clamp01, glow, line1, mod, rgb, skyGradient } from './kit'
import { defineScene } from './types'

const SUN = rgb('fff3c4')
const CLOUD = [rgb('ffffff'), rgb('eaf2ff'), rgb('c4d8f8'), rgb('93b1e8'), rgb('6e8cd2')] // lit, light, mid, shade, deep shade
const WARM_RIM = rgb('fff0cf')

interface Puff {
  x: number
  y: number
  r: number
}

export default defineScene({
  id: 'natsu-summer',
  label: 'summer afternoon',
  create({ w, h, seed }) {
    const portrait = h > w
    const rng = makeRng(seed ^ 0x6a7c53)

    // ---------- camera: one-point perspective for the fields and the poles ----------
    const hz = Math.round(h * (portrait ? 0.58 : 0.62))
    const G = h - hz // the ground's drop below the horizon at s = 1 (the bottom edge)
    const vpx = Math.round(w * 0.46)
    const kx = 1.5
    const proj = (X: number, z: number) => ({ x: vpx + (X * kx) / z, y: hz + G / z })
    const topY = Math.round(hz * 0.3) // the top of the nearest pole
    const armH = G + hz - topY - 9 // world height of the crossarm of a pole whose top is at topY (s = 1)
    const poleH = G + hz - topY

    const sunX = Math.round(w * (portrait ? 0.74 : 0.86))
    const sunY = Math.round(hz * (portrait ? 0.14 : 0.2))

    // ---------- the sky layer (static) ----------
    const sky = new Raster(w, h)
    skyGradient(sky, 0, w, 0, hz + 4, [[0, rgb('0a3cb8')], [0.35, rgb('1a6ae0')], [0.68, rgb('4aa4f4')], [0.9, rgb('9edcff')], [1, rgb('d4f0ff')]], 15)
    // the sun: a hard warm disc in a wide halo
    glow(sky, sunX, sunY, 64, 56, SUN, 0.55, 6, 1.6)
    glow(sky, sunX, sunY, 28, 26, WHITE, 0.55, 5, 1.4)
    sky.disc(sunX, sunY, 6, rgb('fffbe8'))
    sky.disc(sunX, sunY, 4, WHITE)

    // ---------- cloud drawing: a clump of puffs lit from the sun's side ----------
    const clump = (r: Raster, ox: number, baseY: number, W: number, Ht: number, big: boolean) => {
      const puffs: Puff[] = []
      const tiers = Math.max(3, Math.round(Ht / (big ? 11 : 7)))
      for (let t = 0; t <= tiers; t++) {
        const f = t / tiers
        // the column is wide at the bottom, bulges, and narrows to a cauliflower top
        const half = (W / 2) * (1 - 0.62 * Math.pow(f, 1.4) + 0.12 * Math.sin(f * 9 + ox))
        const rad = (big ? 13 : 8) * (1 - 0.28 * f) * (0.85 + rng() * 0.3)
        const n = Math.max(1, Math.round((half * 2) / (rad * 1.1)))
        for (let i = 0; i < n; i++) {
          const x = ox + (n === 1 ? 0 : -half + (i / (n - 1)) * half * 2) + (rng() - 0.5) * rad * 0.5
          puffs.push({ x, y: baseY - f * Ht * 0.92 - rad * 0.4 + (rng() - 0.5) * rad * 0.4, r: rad * (0.8 + rng() * 0.35) })
        }
      }
      // the flat underside, cut straight like a real cumulus
      const clip = (y: number) => y <= baseY
      const draw = (dx: number, dy: number, k: number, c: Rgb, soft: number, salt: number) => {
        puffs.forEach((p, i) => {
          const rr = p.r * k
          for (let y = Math.floor(p.y + dy - rr - 1); y <= Math.ceil(p.y + dy + rr + 1); y++) {
            if (!clip(y)) continue
            for (let x = Math.floor(p.x + dx - rr - 1); x <= Math.ceil(p.x + dx + rr + 1); x++) {
              const d = Math.hypot(x - (p.x + dx), y - (p.y + dy))
              if (d <= rr - soft || (soft > 0 && d <= rr + 0.5 && hash2(x, y, seed + salt + i) < 0.5)) r.set(x, y, c)
            }
          }
        })
      }
      // deep shade first, then the body, then the lit tops that lean toward the sun
      draw(0, 0, 1, CLOUD[3], 1.2, 1)
      draw(-1, 2, 0.8, CLOUD[4], 1, 2)
      draw(2, -2, 0.82, CLOUD[2], 1.2, 3)
      draw(4, -4, 0.64, CLOUD[1], 1.2, 4)
      draw(6, -6, 0.38, CLOUD[0], 1, 5)
      // the underside falls into shade
      for (let y = baseY - 6; y <= baseY; y++) {
        for (let x = Math.floor(ox - W / 2 - 4); x <= Math.ceil(ox + W / 2 + 4); x++) {
          const c = r.get(x, y)
          if (c !== 0 && bayer(x, y) < ((y - (baseY - 6)) / 6) * 0.7) r.set(x, y, mixRgb(c, CLOUD[4], 0.7))
        }
      }
      // warm sun-side rim: a pixel of light where a lit pixel has sky or nothing at its upper right
      if (big) {
        for (let y = Math.floor(baseY - Ht - 14); y < baseY; y++) {
          for (let x = Math.floor(ox - W / 2 - 8); x < Math.ceil(ox + W / 2 + 8); x++) {
            if (r.data[(y * r.w + x) * 4 + 3] === 0) continue
            const up = y > 0 && r.data[((y - 1) * r.w + x) * 4 + 3] === 0
            const rt = x + 1 < r.w && r.data[(y * r.w + x + 1) * 4 + 3] === 0
            if ((up || rt) && x > ox - W * 0.2 && r.get(x, y) !== CLOUD[3]) r.set(x, y, WARM_RIM)
          }
        }
      }
    }

    // ---------- drifting clouds: two layers, wrapped, at different speeds ----------
    const layerW = w * 2
    const makeLayer = (count: number, yMin: number, yMax: number, wMin: number, wMax: number, hMin: number, hMax: number) => {
      const lay = new Raster(layerW, hz)
      for (let i = 0; i < count; i++) {
        const W = wMin + rng() * (wMax - wMin)
        const cxl = W / 2 + 8 + ((i + rng() * 0.7) / count) * (layerW - W - 16)
        const base = yMin + rng() * (yMax - yMin)
        clump(lay, cxl, base, W, hMin + rng() * (hMax - hMin), false)
      }
      return lay
    }
    const far = makeLayer(portrait ? 6 : 8, hz * 0.34, hz * 0.7, 34, 64, 8, 14)
    const mid = makeLayer(portrait ? 4 : 5, hz * 0.16, hz * 0.5, 54, 92, 12, 22)

    // ---------- the static layer in front of the sky ----------
    const front = new Raster(w, h)

    // a towering cumulonimbus on the horizon, sunlit from the right
    {
      const W = portrait ? 118 : 148
      const Ht = portrait ? 150 : 86
      const cxl = Math.round(w * (portrait ? 0.5 : 0.6))
      clump(front, cxl, hz - 2, W, Ht, true)
      // an anvil of cirrus streaks at the top
      for (let i = 0; i < 6; i++) {
        const y = hz - 2 - Ht * 0.98 - i * 1.5
        for (let x = cxl - 24 + i * 4; x < cxl + 44 - i * 3; x++) if (hash2(x, y, seed + 8) < 0.5 && bayer(x, i) < 0.6) front.set(x, Math.round(y), i < 2 ? CLOUD[0] : CLOUD[1])
      }
    }
    // a second, smaller tower on the left
    clump(front, Math.round(w * 0.2), hz - 6, portrait ? 64 : 84, portrait ? 70 : 44, true)

    // far mountains: two hazy ridges
    const ridge = (col: Rgb, hi: Rgb, base: number, amp: number, f1: number, f2: number, ph: number) => {
      for (let x = 0; x < w; x++) {
        const y = Math.round(base - amp * (0.55 + 0.3 * Math.sin(x * f1 + ph) + 0.15 * Math.sin(x * f2 + ph * 2.3)))
        for (let yy = y; yy <= hz + 2; yy++) front.set(x, yy, yy === y ? hi : col)
      }
    }
    ridge(rgb('84aee8'), rgb('a8caf4'), hz - 2, 26, 0.022, 0.07, 1.4)
    ridge(rgb('5f8fd8'), rgb('86aee8'), hz, 16, 0.034, 0.1, 3.1)

    // ---------- the field ----------
    const haze = rgb('cfeeff')
    const fieldColour = (x: number, y: number): Rgb => {
      const s = (y - hz) / G
      const X = (x - vpx) / (s * kx)
      const z = 1 / s
      const cellX = Math.floor(X / 64)
      const lz = Math.log(z) * 3.2
      const cellZ = Math.floor(lz)
      const hv = hash2(cellX, cellZ, seed + 71)
      let c: Rgb
      if (hv < 0.16) {
        // a flooded paddy mirrors the sky
        c = mixRgb(rgb('7cc6f4'), rgb('d4f0ff'), clamp01(0.35 + 0.4 * Math.sin(X * 0.2 + lz * 3)))
        if (Math.floor(X / 5) % 3 === 0) c = mixRgb(c, rgb('3a9a58'), 0.5) // the green rows rising from the water
      } else {
        const tones = [rgb('7ed26a'), rgb('5cc058'), rgb('48ac50'), rgb('9ae070')]
        c = tones[Math.floor(hv * 40) % 4]
        // rice rows run toward the vanishing point
        if (Math.floor(X / 5) % 2 === 0) c = mixRgb(c, rgb('2c8a46'), 0.28)
        // a lit band where the sun grazes the near side of each patch
        if (lz - cellZ < 0.12) c = mixRgb(c, rgb('d6f58c'), 0.35)
      }
      // paths between patches
      if (Math.abs(((lz % 3.2) + 3.2) % 3.2) < 0.07 && hv > 0.5) c = rgb('d8c690')
      // distance: the colour sinks into the horizon haze in flat steps
      const f = Math.floor(clamp01(1 - s * 3.2) * 6) / 6
      c = mixRgb(c, haze, f * 0.78)
      // the foreground is darker and richer
      const dark = clamp01((s - 0.55) / 0.45)
      return dark > 0 ? mixRgb(c, rgb('1a6a3a'), Math.floor(dark * 4) / 4 * 0.6) : c
    }
    for (let y = hz + 1; y < h; y++) for (let x = 0; x < w; x++) front.set(x, y, fieldColour(x, y))
    // a thin line of heat at the horizon
    for (let x = 0; x < w; x++) if (bayer(x, hz) < 0.6) front.set(x, hz, mixRgb(front.get(x, hz), haze, 0.7))

    // ---------- the road and the railway crossing ----------
    const roadHalf = 15
    for (let y = hz + 1; y < h; y++) {
      const s = (y - hz) / G
      const z = 1 / s
      for (let x = 0; x < w; x++) {
        const X = (x - vpx) / (s * kx)
        if (Math.abs(X) > roadHalf) continue
        let c = rgb('8896ae')
        if (Math.abs(X) > roadHalf - 1.6) c = rgb('b8c4d8')
        if (Math.abs(X) < 0.8 && Math.floor(z * 1.6) % 2 === 0) c = rgb('e8eef8')
        const f = Math.floor(clamp01(1 - s * 3.2) * 6) / 6
        front.set(x, y, mixRgb(c, haze, f * 0.78))
      }
    }
    // the track: ballast, ties and two bright rails, with planks across the road
    const trackY = Math.round(hz + G * 0.225)
    {
      for (let x = 0; x < w; x++) {
        front.set(x, trackY - 2, rgb('8a8f9c'))
        front.set(x, trackY - 1, rgb('6c7280'))
        front.set(x, trackY, rgb('c8d2e4')) // the far rail catches the sun
        front.set(x, trackY + 1, x % 2 ? rgb('4a4038') : rgb('5a4c40'))
        front.set(x, trackY + 2, rgb('dce6f8')) // the near rail
        front.set(x, trackY + 3, rgb('6c7280'))
      }
      const s = (trackY - hz) / G
      const rw = Math.round(roadHalf * s * kx)
      for (let x = vpx - rw; x <= vpx + rw; x++) {
        front.set(x, trackY - 1, rgb('a8957a'))
        front.set(x, trackY + 1, rgb('b8a488'))
        front.set(x, trackY + 3, rgb('a8957a'))
      }
    }
    // the crossing signals: striped posts, a crossbuck, two red lamps
    const sigs = [
      { x: vpx - Math.round(roadHalf * 0.225 * kx) - 8, side: -1 },
      { x: vpx + Math.round(roadHalf * 0.225 * kx) + 8, side: 1 },
    ]
    const lamps: { x: number; y: number }[] = []
    for (const sg of sigs) {
      const baseY = trackY + 5
      for (let y = baseY - 16; y < baseY; y++) front.set(sg.x, y, (y >> 1) % 2 ? rgb('e03a3a') : rgb('f4f4f4'))
      front.rect(sg.x - 4, baseY - 17, 9, 2, rgb('f4f4f4'))
      front.rect(sg.x - 4, baseY - 17, 9, 1, rgb('d8dce8'))
      // the crossbuck: an X of white with a red edge
      line1(front, sg.x - 4, baseY - 22, sg.x + 4, baseY - 14, rgb('f4f4f4'))
      line1(front, sg.x + 4, baseY - 22, sg.x - 4, baseY - 14, rgb('f4f4f4'))
      // lamp housings
      front.rect(sg.x - 5, baseY - 12, 4, 3, rgb('1c2030'))
      front.rect(sg.x + 2, baseY - 12, 4, 3, rgb('1c2030'))
      lamps.push({ x: sg.x - 3, y: baseY - 11 }, { x: sg.x + 4, y: baseY - 11 })
      // a raised barrier arm, striped
      const dir = sg.side
      for (let i = 0; i < 14; i++) front.set(sg.x + dir * (1 + i), baseY - 6 - i, (i >> 1) % 2 ? rgb('e03a3a') : rgb('f4f4f4'))
    }

    // ---------- utility poles and wires ----------
    const wood = rgb('3a241a')
    const woodLit = rgb('7a5238')
    const wireC = rgb('0c1636')
    const pole = (xb: number, s: number, lean = 0) => {
      const baseY = hz + G * s
      const top = hz + (G - poleH) * s
      const tw = Math.max(1, Math.round(3.4 * s))
      for (let y = Math.round(top); y <= Math.round(baseY); y++) {
        const x = Math.round(xb + lean * ((baseY - y) / (baseY - top)))
        for (let i = 0; i < tw; i++) front.set(x + i, y, i === tw - 1 && tw > 1 ? woodLit : wood)
      }
      const arm = hz + (G - armH) * s
      const aw = Math.round(46 * s)
      const ax = Math.round(xb + lean) + (tw >> 1)
      front.rect(ax - (aw >> 1), Math.round(arm), aw, Math.max(1, Math.round(2.4 * s)), wood)
      front.rect(ax - (aw >> 1), Math.round(arm), aw, 1, woodLit)
      // a second, lower arm, a transformer-ish can and the insulators
      const pts: { x: number; y: number }[] = []
      for (const k of [-0.42, 0, 0.42]) {
        const ix = Math.round(ax + k * aw)
        const iy = Math.round(arm) - Math.max(2, Math.round(3 * s))
        front.rect(ix, iy, 1, Math.max(2, Math.round(3 * s)), rgb('d4dcec'))
        pts.push({ x: ix, y: iy })
      }
      if (s > 0.35) {
        front.rect(ax + 3, Math.round(arm) + Math.round(10 * s), Math.round(8 * s), Math.round(11 * s), rgb('5a6a78'))
        front.rect(ax + 3, Math.round(arm) + Math.round(10 * s), Math.round(8 * s), 1, rgb('9aa8b8'))
      }
      return pts
    }
    const wire = (a: { x: number; y: number }, b: { x: number; y: number }, sag: number) => {
      const n = Math.max(2, Math.abs(b.x - a.x))
      let px = a.x
      let py = a.y
      for (let i = 1; i <= n; i++) {
        const t = i / n
        const x = Math.round(a.x + (b.x - a.x) * t)
        const y = Math.round(a.y + (b.y - a.y) * t + sag * 4 * t * (1 - t))
        line1(front, px, py, x, y, wireC)
        px = x
        py = y
      }
    }
    // the row receding along the road, drawn far to near so the near ones overlap
    const rowX = -(vpx - Math.round(w * 0.07)) / kx
    const zs = [8, 4.4, 2.7, 1.7, 1]
    const rowPts: { x: number; y: number }[][] = []
    for (const z of zs) {
      const p = proj(rowX, z)
      rowPts.push(pole(p.x, 1 / z, 0))
    }
    for (let i = 0; i < rowPts.length - 1; i++) {
      for (let k = 0; k < 3; k++) wire(rowPts[i][k], rowPts[i + 1][k], Math.round(5 * (1 / zs[i + 1])))
    }
    // the near pole on the right and the long span across the sky
    const rightPts = pole(Math.round(w * 0.95), 0.86, 0)
    for (let k = 0; k < 3; k++) wire(rowPts[rowPts.length - 1][k], rightPts[k], 12 + k * 2)
    // a drop line from the near pole to the left edge
    for (let k = 0; k < 3; k++) wire({ x: -4, y: rowPts[rowPts.length - 1][k].y + 8 + k }, rowPts[rowPts.length - 1][k], 3)

    // ---------- tall grass and flowers along the bottom ----------
    for (let x = 0; x < w; x += 1) {
      const hh = 3 + Math.floor(hash2(x, 5, seed) * (portrait ? 11 : 9))
      const lean = hash2(x, 9, seed) < 0.5 ? -1 : 1
      for (let i = 0; i < hh; i++) {
        const c = i > hh - 3 ? rgb('8ae060') : i > hh * 0.5 ? rgb('3aa44c') : rgb('196a38')
        front.set(x + (i > hh * 0.6 ? lean : 0), h - 1 - i, c)
      }
    }
    for (let i = 0; i < Math.round(w / 14); i++) {
      const x = Math.floor(rng() * w)
      const y = h - 7 - Math.floor(rng() * 8)
      const c = [rgb('ffffff'), rgb('fff1a0'), rgb('ffb0d0')][Math.floor(rng() * 3)]
      front.set(x, y, c)
      front.set(x + 1, y, c)
      front.set(x, y - 1, c)
      front.set(x, y + 1, rgb('2c8a46'))
    }

    // ---------- the heat haze (a soft pale band, still) ----------
    for (let y = hz - 10; y < hz + 12; y++) {
      const k = 1 - Math.abs(y - hz) / 11
      for (let x = 0; x < w; x++) {
        if (front.data[(y * w + x) * 4 + 3] === 0) continue
        if (bayer(x, y) < k * 0.34) front.set(x, y, mixRgb(front.get(x, y), haze, 0.5))
      }
    }

    // ---------- dynamic parts ----------
    // a small train on the track: a locomotive and three cars, drifting slowly
    const trainLen = 58
    const drawTrain = (r: Raster, x0: number) => {
      const y = trackY - 8
      const car = (x: number, len: number, body: Rgb, stripe: Rgb) => {
        r.rect(x, y, len, 7, body)
        r.rect(x, y, len, 1, rgb('ffffff'))
        r.rect(x, y + 4, len, 2, stripe)
        for (let wx = x + 2; wx < x + len - 3; wx += 5) r.rect(wx, y + 1, 3, 2, rgb('4a78c8'))
        r.rect(x, y + 7, len, 1, rgb('2a2f40'))
        r.set(x + 2, y + 8, rgb('2a2f40'))
        r.set(x + len - 3, y + 8, rgb('2a2f40'))
      }
      car(x0, 15, rgb('eef2ff'), rgb('2a6ad0'))
      car(x0 + 16, 15, rgb('eef2ff'), rgb('2a6ad0'))
      car(x0 + 32, 15, rgb('eef2ff'), rgb('2aa860'))
      // the cab
      r.rect(x0 + 48, y, 10, 7, rgb('2a6ad0'))
      r.rect(x0 + 48, y, 10, 1, rgb('86b0f0'))
      r.rect(x0 + 52, y + 1, 5, 3, rgb('c8e4ff'))
      r.set(x0 + 57, y + 5, rgb('fff2a0'))
      r.rect(x0 + 48, y + 7, 10, 1, rgb('2a2f40'))
    }
    // swallows
    const birds = Array.from({ length: 3 }, (_, i) => ({ x0: rng() * w, y0: hz * (0.2 + 0.18 * i) + rng() * 8, v: 6 + rng() * 5, ph: rng() * 6.28 }))
    const drawBird = (r: Raster, b: (typeof birds)[number], t: number) => {
      const x = Math.round(mod(b.x0 + b.v * t, w + 24) - 12)
      const y = Math.round(b.y0 + Math.sin(t * 0.9 + b.ph) * 3)
      const c = rgb('0e1a3a')
      const flap = Math.floor(t * 3 + b.ph) % 2 === 0
      r.set(x, y, c)
      r.set(x + 1, y, c)
      if (flap) {
        r.set(x - 1, y - 1, c)
        r.set(x - 2, y - 2, c)
        r.set(x + 2, y - 1, c)
        r.set(x + 3, y - 2, c)
      } else {
        r.set(x - 1, y + 1, c)
        r.set(x - 2, y + 1, c)
        r.set(x + 2, y + 1, c)
        r.set(x + 3, y + 1, c)
      }
    }
    const rowBuf = new Uint8ClampedArray(w * 4)

    return {
      w,
      h,
      animated: true,
      frame(r, t) {
        r.copyFrom(sky)
        // clouds drift: the far layer slower than the near one
        const blitLayer = (lay: Raster, off: number) => {
          const o = Math.floor(mod(off, layerW))
          for (let y = 0; y < hz; y++) {
            for (let x = 0; x < w; x++) {
              const sx = (x + o) % layerW
              const i = (y * layerW + sx) * 4
              if (lay.data[i + 3] === 0) continue
              const d = (y * w + x) * 4
              r.data[d] = lay.data[i]
              r.data[d + 1] = lay.data[i + 1]
              r.data[d + 2] = lay.data[i + 2]
              r.data[d + 3] = 255
            }
          }
        }
        blitLayer(far, t * 0.8)
        blitLayer(mid, t * 1.6)
        blit(r, front, 0, 0)
        // the train, entering from the left; at t = 0 it is already on its way
        drawTrain(r, Math.round(mod(60 + t * 5, w + trainLen + 30) - trainLen))
        // the crossing lamps flash in turn
        const on = Math.floor(t / 0.6) % 2 === 0
        lamps.forEach((l, i) => {
          const lit = (i % 2 === 0) === on
          r.set(l.x, l.y, lit ? rgb('ff3a3a') : rgb('5a1a22'))
          r.set(l.x, l.y + 1, lit ? rgb('ff9a8a') : rgb('3a1018'))
          if (lit) glow(r, l.x, l.y, 5, 5, rgb('ff3a3a'), 0.5, 3, 1.6)
        })
        for (const b of birds) drawBird(r, b, t)
        // heat shimmer: the rows around the horizon sway a pixel, slowly (none in the still frame)
        if (t > 0) {
          for (let y = hz - 6; y < hz + 14; y++) {
            const env = 1 - Math.abs(y - (hz + 4)) / 11
            const shift = Math.round(Math.sin(y * 0.9 + t * 1.7) * 1.2 * Math.max(0, env))
            if (shift === 0) continue
            rowBuf.set(r.data.subarray(y * w * 4, (y + 1) * w * 4))
            for (let x = 0; x < w; x++) {
              const sx = Math.max(0, Math.min(w - 1, x - shift))
              const d = (y * w + x) * 4
              r.data[d] = rowBuf[sx * 4]
              r.data[d + 1] = rowBuf[sx * 4 + 1]
              r.data[d + 2] = rowBuf[sx * 4 + 2]
            }
          }
        }
      },
    }
  },
})

