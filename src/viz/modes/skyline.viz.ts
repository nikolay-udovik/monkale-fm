// Skyline: a night city. Each building rises with one frequency band (bass in the middle, treble at the edges) and its
// windows light floor by floor with the level. Everything sits on whole cells: bodies, windows, beacons.
import { BANDS } from '../analysis'
import { mixRgb, rgbCss } from '../color'
import type { Rng } from '../draw-kit'
import { defineViz } from './types'

interface State {
  gen: number
  /** Per building: first column, width in columns, the band it follows, its shortest height in rows. */
  x: Int16Array
  w: Int8Array
  band: Uint8Array
  base: Uint8Array
  count: number
  /** Smoothed height of each building, rows. */
  h: Float32Array
  body: string
  edge: string
}

/** Cheap deterministic hash, 0..255, for which windows are lit. */
function hash(a: number, b: number): number {
  let v = (a * 374761393 + b * 668265263) | 0
  v = (v ^ (v >>> 13)) * 1274126177
  return ((v ^ (v >>> 16)) >>> 0) & 255
}

function layout(s: State, cols: number, rows: number, rng: Rng): void {
  rng.seed(7)
  const maxN = Math.max(1, Math.floor(cols / 4) + 1)
  if (s.x.length < maxN) {
    s.x = new Int16Array(maxN)
    s.w = new Int8Array(maxN)
    s.band = new Uint8Array(maxN)
    s.base = new Uint8Array(maxN)
    s.h = new Float32Array(maxN)
  }
  let c = 0
  let n = 0
  while (c < cols - 2 && n < maxN) {
    const w = 3 + Math.floor(rng.next() * 4) // 3..6 columns
    const width = Math.min(w, cols - c)
    s.x[n] = c
    s.w[n] = width
    s.base[n] = Math.max(2, Math.floor(rows * (0.12 + rng.next() * 0.2)))
    c += width + 1
    n++
  }
  s.count = n
  // Bass in the middle: distance from the centre picks the band, so the tallest towers rise in the centre.
  for (let i = 0; i < n; i++) {
    const mid = s.x[i] + s.w[i] / 2
    const d = Math.abs(mid - cols / 2) / (cols / 2)
    s.band[i] = Math.min(BANDS - 1, Math.floor(d * BANDS * 0.8))
  }
}

export default defineViz<State>({
  id: 'skyline',
  label: 'skyline',
  description: 'A night city: towers rise and windows light up with the music.',
  needs: 'mono',
  order: 120,
  init: () => ({
    gen: -1,
    x: new Int16Array(0),
    w: new Int8Array(0),
    band: new Uint8Array(0),
    base: new Uint8Array(0),
    count: 0,
    h: new Float32Array(0),
    body: '',
    edge: '',
  }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, gap } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    if (s.gen !== ctx.gen) {
      s.gen = ctx.gen
      layout(s, cols, rows, ctx.rng)
      s.h.fill(0)
      const r = frame.pal.rgb
      s.body = rgbCss(mixRgb(r.bg, r.border, 0.55))
      s.edge = rgbCss(r.border)
    }
    const ground = oy + rows * ch
    const kUp = 1 - Math.exp(-frame.dt / 0.05)
    const kDown = 1 - Math.exp(-frame.dt / 0.25)
    const maxH = rows - 1
    const bw = (n: number) => Math.max(1, n * cw - gap)

    // Bodies and roofs.
    g.fillStyle = s.body
    g.beginPath()
    for (let i = 0; i < s.count; i++) {
      const target = Math.min(maxH, s.base[i] + frame.bands[s.band[i]] * (rows - s.base[i] - 1))
      s.h[i] += (target - s.h[i]) * (target > s.h[i] ? kUp : kDown)
      const hr = Math.max(1, Math.round(s.h[i]))
      g.rect(ox + s.x[i] * cw, ground - hr * ch, bw(s.w[i]), hr * ch)
    }
    g.fill()
    g.fillStyle = s.edge
    g.beginPath()
    for (let i = 0; i < s.count; i++) {
      const hr = Math.max(1, Math.round(s.h[i]))
      g.rect(ox + s.x[i] * cw, ground - hr * ch, bw(s.w[i]), Math.max(1, gap))
    }
    g.fill()

    // Windows: every second cell, lit from the ground up by how loud the band is, with a stable pattern.
    const lit = frame.pal.warn
    const lit2 = frame.pal.accent2
    for (let pass = 0; pass < 2; pass++) {
      g.fillStyle = pass === 0 ? lit : lit2
      g.beginPath()
      for (let i = 0; i < s.count; i++) {
        const level = frame.bands[s.band[i]]
        const hr = Math.max(1, Math.round(s.h[i]))
        const litRows = Math.round(level * hr)
        for (let r = 1; r < hr; r += 2) {
          if (r > litRows + 1) break
          for (let c = 1; c < s.w[i] - 0; c += 2) {
            const hv = hash(i * 31 + c, r)
            if (hv < 70 || (hv < 140) !== (pass === 0)) continue
            g.rect(ox + (s.x[i] + c) * cw, ground - (r + 1) * ch + ch * 0.25, Math.max(1, cw - gap), Math.max(1, ch * 0.5 - gap))
          }
        }
      }
      g.fill()
    }

    // Beacons on the towers flash on a beat.
    if (frame.pulse > 0.3) {
      g.fillStyle = frame.pal.error
      g.beginPath()
      for (let i = 0; i < s.count; i++) {
        if (s.h[i] < rows * 0.5) continue
        const hr = Math.max(1, Math.round(s.h[i]))
        g.rect(ox + (s.x[i] + (s.w[i] >> 1)) * cw, ground - (hr + 1) * ch + ch * 0.25, Math.max(1, cw - gap), Math.max(1, ch * 0.5 - gap))
      }
      g.fill()
    }

    // Street line.
    g.fillStyle = frame.pal.border
    g.fillRect(ox, ground - Math.max(1, gap), cols * cw, Math.max(1, gap))
  },
})
