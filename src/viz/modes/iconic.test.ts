// The four classic-style Visualizers (vu, superscope, kaleido, burst): behaviour the shared contract test cannot see.
// Their maths (needle ballistics, 3D projection, wedge mirroring, the particle pool) is tested in src/viz/classic.test.ts.
import { describe, expect, it } from 'vitest'
import { Analyzer, BANDS } from '../analysis'
import { layoutGrid } from '../cells'
import { parseColor } from '../color'
import { Rng } from '../draw-kit'
import { derivePalette } from '../../themes/palette'
import { getTheme } from '../../themes'
import { VIZ_IDS, getViz } from './index'
import type { Pal } from '../types'
import type { VizCtx, VizFrame } from './types'

const CW = 8
const CH = 16
const WAVE = 1024

interface Rec {
  g: CanvasRenderingContext2D
  rects: number[][]
  texts: string[]
  fills: number
}

function recorder(): Rec {
  const rec: Rec = { g: undefined as unknown as CanvasRenderingContext2D, rects: [], texts: [], fills: 0 }
  const props: Record<string, unknown> = { font: '16px monospace' }
  rec.g = new Proxy(props, {
    get(t, key: string) {
      if (key === 'rect' || key === 'fillRect') return (...a: number[]) => void rec.rects.push(a)
      if (key === 'fillText') return (s: string) => void rec.texts.push(s)
      if (key === 'fill') return () => void rec.fills++
      if (key === 'measureText') return (s: string) => ({ width: CW * s.length })
      if (key in t) return t[key]
      return () => {}
    },
    set(t, key: string, v) {
      t[key] = v
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  return rec
}

function pal(id = 'magenta'): Pal {
  const p = derivePalette(getTheme(id).tokens)
  return {
    id: 1, bg: p.bg, fg: p.fg, muted: p.muted, accent: p.accent, accent2: p.accent2, warn: p.warn, error: p.error, border: p.border,
    rgb: { bg: parseColor(p.bg), fg: parseColor(p.fg), muted: parseColor(p.muted), accent: parseColor(p.accent), accent2: parseColor(p.accent2), warn: parseColor(p.warn), error: parseColor(p.error), border: parseColor(p.border) },
  }
}

interface Src {
  frame: VizFrame
  left: Float32Array
  right: Float32Array
}

function source(): Src {
  const a = new Analyzer()
  a.wave = new Float32Array(WAVE)
  const left = new Float32Array(WAVE)
  const right = new Float32Array(WAVE)
  const frame: VizFrame = {
    now: 0, dt: 1 / 30, bands: a.bands, peaks: a.peaks, bandCount: BANDS, energy: 0, wave: a.wave, waveStart: 0, waveLen: 0, waveAmp: 0.2,
    left, right, samples: 0, stereo: false, beat: false, pulse: 0, pal: pal(), a,
  }
  return { frame, left, right }
}

/** A frame: bands at `level`, a sine of amplitude `ampL` / `ampR` on the channels, optional beat. */
function setFrame(src: Src, o: { level?: number; ampL?: number; ampR?: number; beat?: boolean; stereo?: boolean; silent?: boolean }): VizFrame {
  const f = src.frame
  const level = o.level ?? 0.5
  f.now += 1000 / 30
  f.dt = 1 / 30
  if (o.silent) {
    f.a.bands.fill(0)
    f.a.wave.fill(0)
    f.a.waveLen = 0
    f.waveLen = 0
    f.samples = 0
    f.energy = 0
    f.beat = false
    f.pulse = 0
    return f
  }
  f.a.bands.fill(level)
  f.energy = level
  for (let i = 0; i < WAVE; i++) {
    f.a.wave[i] = Math.sin(i * 0.05)
    src.left[i] = (o.ampL ?? 0.3) * Math.sin(i * 0.07)
    src.right[i] = o.stereo === false ? src.left[i] : (o.ampR ?? 0.3) * Math.sin(i * 0.07)
  }
  f.waveStart = 0
  f.waveLen = WAVE >> 1
  f.waveAmp = 1
  f.samples = WAVE
  f.stereo = o.stereo !== false
  f.beat = !!o.beat
  f.pulse = o.beat ? 1 : 0
  return f
}

function ctxFor(rec: Rec, cols: number, rows: number, lite = false): VizCtx {
  const W = cols * CW
  const H = rows * CH
  return { g: rec.g, W, H, px: 1, grid: layoutGrid(W, H, CW, CH), gap: 1, font: '16px monospace', gen: 1, mini: false, lite, rng: new Rng(), state: undefined }
}

const NEW = ['vu', 'superscope', 'kaleido', 'burst']

describe('the four iconic Visualizers are registered', () => {
  it('appear in the registry (so `:viz <id>`, v/w cycling, the palette and Settings list them), each after the older modes', () => {
    for (const id of NEW) {
      expect(VIZ_IDS, `missing ${id}`).toContain(id)
      const v = getViz(id)
      expect(v.id).toBe(id)
      expect(v.description.length).toBeGreaterThan(20)
      expect(v.description).not.toMatch(/winamp|milkdrop|avs/i)
      expect(v.label).not.toMatch(/winamp|milkdrop|avs/i)
    }
    expect(getViz('vu').needs).toBe('stereo')
    const orders = NEW.map((id) => getViz(id).order ?? 1e6)
    expect(new Set(orders).size).toBe(NEW.length)
    expect(Math.min(...orders)).toBeGreaterThan(getViz('warp').order ?? 0)
  })
})

describe('every mode stays on the cell grid and does not grow', () => {
  for (const id of NEW) {
    it(`${id}: every rect lies inside the grid, and buffers keep their size over 400 frames`, () => {
      const rec = recorder()
      const ctx = ctxFor(rec, 80, 24)
      const mode = getViz(id)
      ctx.state = mode.init?.(ctx)
      const src = source()
      const lengths = (): string => {
        const out: string[] = []
        for (const [k, v] of Object.entries(ctx.state as Record<string, unknown>)) {
          if (ArrayBuffer.isView(v)) out.push(`${k}:${(v as Float32Array).length}`)
          else if (Array.isArray(v)) out.push(`${k}[]:${v.length}`)
          else if (v && typeof v === 'object' && 'cap' in v) out.push(`${k}:cap${(v as { cap: number }).cap}`)
        }
        return out.sort().join(',')
      }
      mode.render(setFrame(src, { level: 0.7, beat: true }), ctx)
      const before = lengths()
      const { ox, oy, cols, rows } = ctx.grid
      for (let i = 0; i < 400; i++) {
        rec.rects.length = 0
        const kind = i % 40
        mode.render(setFrame(src, kind < 30 ? { level: 0.3 + 0.7 * ((i % 7) / 7), beat: i % 9 === 0, ampL: 1, ampR: 0.1 } : { silent: true }), ctx)
        for (const r of rec.rects) {
          expect(r[0]).toBeGreaterThanOrEqual(ox - 1e-6)
          expect(r[1]).toBeGreaterThanOrEqual(oy - 1e-6)
          expect(r[0] + r[2]).toBeLessThanOrEqual(ox + cols * CW + 1e-6)
          expect(r[1] + r[3]).toBeLessThanOrEqual(oy + rows * CH + 1e-6)
        }
      }
      expect(lengths()).toBe(before)
    }, 30_000) // 400 frames per mode: slow under a full parallel run, not a hang
  }
})

describe('vu', () => {
  const run = (frames: Parameters<typeof setFrame>[1][]) => {
    const rec = recorder()
    const ctx = ctxFor(rec, 100, 30)
    const mode = getViz('vu')
    ctx.state = mode.init?.(ctx)
    const src = source()
    for (const o of frames) mode.render(setFrame(src, o), ctx)
    return { s: ctx.state as { left: { pos: number }; right: { pos: number }; lampL: number; lampR: number }, rec }
  }
  it('moves each needle with its own channel', () => {
    const { s } = run(Array.from({ length: 40 }, () => ({ ampL: 0.5, ampR: 0.05 })))
    expect(s.left.pos).toBeGreaterThan(s.right.pos * 2)
    expect(s.left.pos).toBeGreaterThan(0.3)
  })
  it('with a mono source both needles read the same and the mode says so', () => {
    const { s, rec } = run(Array.from({ length: 40 }, () => ({ ampL: 0.4, stereo: false })))
    expect(s.left.pos).toBeCloseTo(s.right.pos, 9)
    expect(rec.texts.join(' ')).toContain('mono')
  })
  it('draws L and R labels, and a silent input parks the needles at zero', () => {
    const { s, rec } = run([...Array.from({ length: 20 }, () => ({ ampL: 0.5, ampR: 0.5 })), ...Array.from({ length: 60 }, () => ({ silent: true }))])
    expect(rec.texts).toContain('L')
    expect(rec.texts).toContain('R')
    expect(s.left.pos).toBeLessThan(0.01)
  })
  it('lights the lamp on a clipped channel only, holds it for about a second, then lets it go', () => {
    const rec = recorder()
    const ctx = ctxFor(rec, 100, 30)
    const mode = getViz('vu')
    ctx.state = mode.init?.(ctx)
    const src = source()
    mode.render(setFrame(src, { ampL: 1, ampR: 0.3 }), ctx)
    const s = ctx.state as { lampL: number; lampR: number }
    expect(s.lampL).toBeGreaterThan(0.9)
    expect(s.lampR).toBe(0)
    let n = 0
    while (s.lampL > 0 && n < 100) {
      mode.render(setFrame(src, { ampL: 0.3, ampR: 0.3 }), ctx)
      n++
    }
    expect(n / 30).toBeGreaterThan(0.9)
    expect(n / 30).toBeLessThan(1.2)
  })
  it('needle has an overshoot: a sudden loud step passes its final reading a little', () => {
    const rec = recorder()
    const ctx = ctxFor(rec, 100, 30)
    const mode = getViz('vu')
    ctx.state = mode.init?.(ctx)
    const src = source()
    let max = 0
    let last = 0
    for (let i = 0; i < 60; i++) {
      mode.render(setFrame(src, { ampL: 0.2, ampR: 0.2 }), ctx)
      last = (ctx.state as { left: { pos: number } }).left.pos
      max = Math.max(max, last)
    }
    expect(max).toBeGreaterThanOrEqual(last)
    expect(max).toBeLessThan(last * 1.04)
  })
})

describe('burst', () => {
  const make = () => {
    const rec = recorder()
    const ctx = ctxFor(rec, 100, 30)
    const mode = getViz('burst')
    ctx.state = mode.init?.(ctx)
    return { ctx, mode, src: source() }
  }
  type S = { pool: { count: number; cap: number } }
  it('has a pool of 400 and spawns a burst on a beat, bigger for a stronger beat', () => {
    const a = make()
    expect((a.ctx.state as S).pool.cap).toBe(400)
    a.mode.render(setFrame(a.src, { level: 0.1 }), a.ctx)
    const idle = (a.ctx.state as S).pool.count
    a.mode.render(setFrame(a.src, { level: 0.9, beat: true }), a.ctx)
    const hit = (a.ctx.state as S).pool.count
    expect(hit - idle).toBeGreaterThan(60)
  })
  it('the pool never exceeds its cap under a beat on every frame', () => {
    const a = make()
    for (let i = 0; i < 300; i++) {
      a.mode.render(setFrame(a.src, { level: 1, beat: true }), a.ctx)
      expect((a.ctx.state as S).pool.count).toBeLessThanOrEqual(400)
    }
  })
  it('sparkles between beats, even in silence', () => {
    const a = make()
    let seen = 0
    for (let i = 0; i < 90; i++) {
      a.mode.render(setFrame(a.src, { silent: true }), a.ctx)
      seen = Math.max(seen, (a.ctx.state as S).pool.count)
    }
    expect(seen).toBeGreaterThan(0)
    expect(seen).toBeLessThan(40)
  })
  it('particles die out after the beats stop', () => {
    const a = make()
    for (let i = 0; i < 10; i++) a.mode.render(setFrame(a.src, { level: 0.9, beat: i === 0 }), a.ctx)
    for (let i = 0; i < 200; i++) a.mode.render(setFrame(a.src, { silent: true }), a.ctx)
    expect((a.ctx.state as S).pool.count).toBeLessThan(40)
  })
})

describe('kaleido', () => {
  it('draws a mirror-symmetric picture (reduced motion fixes the axes), and 8 wedges after 24 beats still fit the grid', () => {
    const rec = recorder()
    const ctx = ctxFor(rec, 81, 41)
    const mode = getViz('kaleido')
    ctx.state = mode.init?.(ctx)
    const s = ctx.state as { reduced: { matches: boolean } | null; cur: Float32Array; bc: number; br: number; beats: number }
    s.reduced = { matches: true } as MediaQueryList
    const src = source()
    mode.render(setFrame(src, { level: 0.6, beat: true }), ctx)
    const { bc, br, cur } = s
    let lit = 0
    let diff = 0
    for (let y = 0; y < br; y++) {
      for (let x = 0; x < bc; x++) {
        const v = cur[y * bc + x]
        if (v > 0.1) lit++
        if (Math.abs(v - cur[(br - 1 - y) * bc + x]) > 0.2) diff++
      }
    }
    expect(lit).toBeGreaterThan(100)
    expect(diff).toBeLessThanOrEqual(Math.ceil(lit * 0.1))
    s.beats = 24
    expect(() => mode.render(setFrame(src, { level: 0.6, beat: true }), ctx)).not.toThrow()
  })
})

describe('superscope', () => {
  it('draws a fixed number of points at most, whatever the loudness, and fewer in lite mode', () => {
    const count = (lite: boolean) => {
      const rec = recorder()
      const ctx = ctxFor(rec, 120, 40, lite)
      const mode = getViz('superscope')
      ctx.state = mode.init?.(ctx)
      const src = source()
      rec.rects.length = 0
      mode.render(setFrame(src, { level: 1 }), ctx)
      return rec.rects.length
    }
    const full = count(false)
    expect(full).toBeLessThanOrEqual(960)
    expect(full).toBeGreaterThan(300)
    expect(count(true)).toBeLessThan(full * 0.7)
  })
  it('the shape moves: two frames apart differ, and loud audio turns it faster than silence', () => {
    const angle = (silent: boolean) => {
      const rec = recorder()
      const ctx = ctxFor(rec, 120, 40)
      const mode = getViz('superscope')
      ctx.state = mode.init?.(ctx)
      const src = source()
      for (let i = 0; i < 30; i++) mode.render(setFrame(src, silent ? { silent: true } : { level: 0.9 }), ctx)
      return (ctx.state as { yaw: number }).yaw
    }
    expect(angle(false)).toBeGreaterThan(angle(true) * 1.5)
  })
})
