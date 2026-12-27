// Lightning keeps the song's time: it finds the tempo in the bass onsets and strikes on that grid; talk gets a rare strike only
// (user, 2026-12-27: news set it off non-stop, and on real music the strikes looked random).
import { beforeAll, describe, expect, it, vi } from 'vitest'
import recordings from './__fixtures__/lightning-real.json'
import { layoutGrid } from '../cells'
import { Rng } from '../draw-kit'
import def from './lightning.viz'
import type { VizCtx, VizFrame } from './types'

const RGB = { bg: [10, 10, 20], fg: [230, 230, 240], muted: [120, 130, 140], accent: [240, 180, 60], accent2: [130, 200, 190], warn: [230, 200, 100], error: [240, 80, 80], border: [60, 60, 70] }
const PAL = { bg: '#0a0a14', fg: '#e6e6f0', muted: '#78828c', accent: '#f0b43c', accent2: '#82c8be', warn: '#e6c864', error: '#f05050', border: '#3c3c46', rgb: RGB }

// The scene is drawn through a small offscreen image: give the test DOM's canvas a 2D context that makes image data.
beforeAll(() => {
  const g2 = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }), putImageData() {}, clearRect() {}, fillRect() {}, fillStyle: '' }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => g2) as never)
})

function makeCtx() {
  const g = { rect() {}, beginPath() {}, fill() {}, clearRect() {}, drawImage() {}, fillStyle: '', imageSmoothingEnabled: false } as unknown as CanvasRenderingContext2D
  const ctx = { g, W: 640, H: 360, px: 1, grid: layoutGrid(640, 360, 8, 16), gap: 1, font: '16px monospace', gen: 1, mini: false, lite: false, rng: new Rng(), state: undefined } as unknown as VizCtx<any>
  ctx.state = def.init!(ctx)
  return ctx
}

/**
 * Run `seconds` of frames where the bass kicks at `kicks` (s) and the beat detector fires there; return the strike times.
 * `base` and `kick` set the bass level between kicks and the kick's height (music: 0.2 + 0.7; talk has almost no bass).
 */
function strikeTimes(kicks: number[], seconds: number, base = 0.2, kickH = 0.7): number[] {
  const ctx = makeCtx()
  const bands = new Float32Array(32).fill(0.25)
  const frame = { now: 0, dt: 1 / 30, bands, peaks: bands, bandCount: 32, energy: 0.35, beat: false, pulse: 0, pal: PAL } as unknown as VizFrame
  const out: number[] = []
  let next = 0
  for (let t = 0; t < seconds; t += 1 / 30) {
    frame.now = t * 1000
    frame.beat = next < kicks.length && t >= kicks[next]!
    if (frame.beat) next++
    // The bass: a kick jumps up and decays over 80 ms.
    let k = 0
    for (const kt of kicks) if (t >= kt && t - kt < 0.4) k = Math.max(k, Math.exp(-(t - kt) / 0.08))
    for (let i = 0; i < 4; i++) bands[i] = base + kickH * k
    const before = ctx.state.sinceStrike
    def.render(frame, ctx)
    if (ctx.state.sinceStrike < before) out.push(t)
  }
  return out
}

/** How far each time is from the nearest kick (s). */
const offBeat = (times: number[], kicks: number[]) => times.map((t) => Math.min(...kicks.map((k) => Math.abs(t - k))))

describe('lightning keeps the time of the music', () => {
  it('a kick at 120 BPM: once the tempo is found, about one strike a second (every second beat), each on a kick', () => {
    const kicks = Array.from({ length: 30 }, (_, i) => 0.2 + i * 0.5)
    const after = strikeTimes(kicks, 15).filter((t) => t > 7) // the tempo is known after a few seconds of history
    expect(after.length).toBeGreaterThanOrEqual(6)
    expect(after.length).toBeLessThanOrEqual(9)
    for (const d of offBeat(after, kicks)) expect(d).toBeLessThan(0.1)
  })

  it('every fourth kick missing: the grid keeps time, strikes still fall on the beat', () => {
    const kicks = Array.from({ length: 30 }, (_, i) => 0.2 + i * 0.5).filter((_, i) => i % 4 !== 3)
    const grid = Array.from({ length: 30 }, (_, i) => 0.2 + i * 0.5)
    const after = strikeTimes(kicks, 15).filter((t) => t > 7)
    expect(after.length).toBeGreaterThanOrEqual(5)
    for (const d of offBeat(after, grid)) expect(d).toBeLessThan(0.1)
  })

  it('talk: syllable onsets with almost no bass (as measured on talk radio) strike rarely, whatever their rhythm', () => {
    const rng = new Rng()
    rng.seed(7)
    const kicks: number[] = []
    for (let t = 0; t < 15; t += 0.15 + rng.next() * 0.45) kicks.push(t)
    expect(kicks.length).toBeGreaterThan(30)
    expect(strikeTimes(kicks, 15, 0.03, 0.07).length).toBeLessThanOrEqual(3)
  })
})

describe('lightning on real recordings (45 s of the shared analysis from two live streams)', () => {
  const fx = recordings as unknown as Record<'music' | 'talk', number[][]>
  /** Replay a recording: near strikes, far strikes, and the share of near strikes that fell on a detected beat. */
  function replay(rows: number[][]) {
    const ctx = makeCtx()
    const bands = new Float32Array(32).fill(0.2)
    const frame = { now: 0, dt: 1 / 30, bands, peaks: bands, bandCount: 32, energy: 0, beat: false, pulse: 0, pal: PAL } as unknown as VizFrame
    let near = 0
    let far = 0
    let onBeat = 0
    let prev = 0
    for (const [t, bass, energy, beat] of rows) {
      frame.dt = Math.max(0.001, (t! - prev) / 1000)
      prev = t!
      frame.now = t!
      frame.energy = energy!
      frame.beat = beat === 1
      for (let i = 0; i < 4; i++) bands[i] = bass!
      const before = ctx.state.sinceStrike
      const farBefore = ctx.state.nextFar
      def.render(frame, ctx)
      if (ctx.state.sinceStrike < before) {
        near++
        if (frame.beat) onBeat++
      }
      if (ctx.state.nextFar !== farBefore) far++
    }
    return { near, far, onBeat }
  }
  it('music: strikes keep coming, each on a beat, with far bolts between them', () => {
    const r = replay(fx.music)
    expect(r.near).toBeGreaterThanOrEqual(8)
    expect(r.onBeat).toBe(r.near)
    expect(r.far).toBeGreaterThan(r.near)
  })
  it('talk radio: a strike every few seconds at most, and no far storm', () => {
    const r = replay(fx.talk)
    expect(r.near).toBeLessThanOrEqual(8)
    expect(r.far).toBe(0)
  })
})
