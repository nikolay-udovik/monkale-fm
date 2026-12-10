// Contract for every Visualizer file in src/viz/modes/. A failing message starts with the file to fix.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Analyzer, BANDS } from '../analysis'
import { layoutGrid } from '../cells'
import { parseColor } from '../color'
import { Rng } from '../draw-kit'
import { derivePalette } from '../../themes/palette'
import { getTheme } from '../../themes'
import type { Pal } from '../types'
import { VIZ_ENTRIES, VIZ_PROBLEMS } from './index'
import type { VizCtx, VizFrame } from './types'

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const NEEDS = ['mono', 'stereo', 'none']
/** Median per-frame time in the test environment (mock canvas, so this measures the mode's own JS). */
const BUDGET_MS = 4
const FRAMES = 50
const CELL_W = 8
const CELL_H = 16

// ---------- mock canvas ----------

interface Mock {
  g: CanvasRenderingContext2D
  calls: number
  /** Effects that spec §18 forbids, set by the mode. */
  forbidden: string[]
}

function mockCanvas(): Mock {
  const m: Mock = { g: undefined as unknown as CanvasRenderingContext2D, calls: 0, forbidden: [] }
  const props: Record<string, unknown> = { font: '16px monospace', globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none', shadowBlur: 0, shadowColor: 'rgba(0, 0, 0, 0)' }
  const gradient = { addColorStop() {} }
  const methods: Record<string, (...a: any[]) => unknown> = {
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createConicGradient: () => gradient,
    measureText: (s: string) => ({ width: CELL_W * String(s).length }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  }
  const proxy = new Proxy(props, {
    get(target, key: string) {
      if (key in methods) {
        return (...a: unknown[]) => {
          m.calls++
          return methods[key](...a)
        }
      }
      if (key in target) return target[key]
      return () => {
        m.calls++
      }
    },
    set(target, key: string, value) {
      if (key === 'shadowBlur' && Number(value) > 0) m.forbidden.push('shadowBlur (no glow, spec §18)')
      if (key === 'shadowColor' && String(value).replace(/\s/g, '') !== 'rgba(0,0,0,0)' && value !== 'transparent') m.forbidden.push('shadowColor (no glow, spec §18)')
      if (key === 'filter' && value !== 'none') m.forbidden.push(`filter = ${String(value)} (no blur, spec §18)`)
      if (key === 'globalCompositeOperation' && value === 'lighter') m.forbidden.push("globalCompositeOperation = 'lighter' (additive bloom, spec §18)")
      target[key] = value
      return true
    },
  })
  m.g = proxy as unknown as CanvasRenderingContext2D
  return m
}

let mock: Mock
beforeEach(() => {
  mock = mockCanvas()
  // CellImage (plasma, waterfall) makes its own offscreen canvas.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => mock.g) as never)
})
afterEach(() => vi.restoreAllMocks())

// ---------- synthetic frames ----------

function buildPal(): Pal {
  const p = derivePalette(getTheme('magenta').tokens)
  return {
    id: 1,
    bg: p.bg,
    fg: p.fg,
    muted: p.muted,
    accent: p.accent,
    accent2: p.accent2,
    warn: p.warn,
    error: p.error,
    border: p.border,
    rgb: {
      bg: parseColor(p.bg),
      fg: parseColor(p.fg),
      muted: parseColor(p.muted),
      accent: parseColor(p.accent),
      accent2: parseColor(p.accent2),
      warn: parseColor(p.warn),
      error: parseColor(p.error),
      border: parseColor(p.border),
    },
  }
}

type Scenario = 'silent' | 'loud' | 'stereo' | 'mono'
const SCENARIOS: Scenario[] = ['silent', 'loud', 'stereo', 'mono']
const WAVE = 1024

class Source {
  readonly a = new Analyzer()
  readonly left = new Float32Array(WAVE)
  readonly right = new Float32Array(WAVE)
  readonly frame: VizFrame
  private seed = 12345
  private t = 0

  constructor() {
    const a = this.a
    a.wave = new Float32Array(WAVE)
    this.frame = {
      now: 0, dt: 1 / 30, bands: a.bands, peaks: a.peaks, bandCount: BANDS, energy: 0,
      wave: a.wave, waveStart: 0, waveLen: 0, waveAmp: 0.2,
      left: this.left, right: this.right, samples: 0, stereo: false,
      beat: false, pulse: 0, pal: buildPal(), a,
    }
  }

  private rnd(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  /** Advance one 33 ms frame of the scenario. */
  step(s: Scenario): VizFrame {
    const f = this.frame
    const a = this.a
    this.t += 1 / 30
    f.now += 1000 / 30
    f.dt = 1 / 30
    if (s === 'silent') {
      a.bands.fill(0)
      a.peaks.fill(0)
      a.wave.fill(0)
      a.waveLen = 0
      a.energy = 0
      f.samples = 0
      f.stereo = false
      f.beat = false
      f.pulse = 0
    } else {
      const loud = s === 'loud'
      let sum = 0
      for (let i = 0; i < BANDS; i++) {
        const v = loud ? 0.75 + 0.25 * this.rnd() : Math.max(0, 0.5 + 0.4 * Math.sin(i * 0.2 + this.t * 3) * this.rnd())
        a.bands[i] = v
        a.peaks[i] = Math.min(1, v + 0.1)
        sum += v
      }
      a.energy = sum / BANDS
      for (let i = 0; i < WAVE; i++) a.wave[i] = loud ? (this.rnd() < 0.5 ? -1 : 1) : Math.sin(i * 0.05 + this.t)
      a.waveStart = 3
      a.waveLen = WAVE >> 1
      a.waveAmp = loud ? 1 : 0.6
      a.histCount = 64
      a.hist.fill(0.5)
      f.samples = WAVE
      for (let i = 0; i < WAVE; i++) {
        const l = loud ? (this.rnd() < 0.5 ? -1 : 1) : Math.sin(i * 0.07 + this.t)
        this.left[i] = l
        this.right[i] = s === 'stereo' ? (loud ? -l : Math.cos(i * 0.11 + this.t * 1.3)) : l
      }
      f.stereo = s === 'stereo'
      f.beat = loud && Math.floor(this.t * 3) !== Math.floor((this.t - 1 / 30) * 3)
      f.pulse = loud ? 1 - ((this.t * 3) % 1) : 0
    }
    f.energy = a.energy
    f.waveStart = a.waveStart
    f.waveLen = a.waveLen
    f.waveAmp = a.waveAmp
    return f
  }
}

function makeCtx(cols: number, rows: number, opts: { mini?: boolean; lite?: boolean } = {}): VizCtx {
  const W = cols * CELL_W
  const H = rows * CELL_H
  return {
    g: mock.g, W, H, px: 1,
    grid: layoutGrid(W, H, CELL_W, CELL_H),
    gap: 1, font: '16px monospace', gen: 1,
    mini: !!opts.mini, lite: !!opts.lite, rng: new Rng(), state: undefined,
  }
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  return s[s.length >> 1]
}

// ---------- the contract ----------

describe('Visualizer registry', () => {
  it('discovers every src/viz/modes/*.viz.ts and every file exports a mode', () => {
    expect(VIZ_PROBLEMS, VIZ_PROBLEMS.join('\n')).toEqual([])
    expect(VIZ_ENTRIES.length).toBeGreaterThanOrEqual(13)
  })

  it('the panel (spectrum, waveform, stereo meters) is the first mode and reads the stereo frame (spec §29)', () => {
    const panel = VIZ_ENTRIES.find((e) => e.def.id === 'panel')
    expect(panel, 'missing Visualizer panel').toBeDefined()
    expect(panel!.def.needs).toBe('stereo')
    expect(panel!.def.order).toBe(0)
    expect(VIZ_ENTRIES[0].def.id).toBe('panel')
  })

  it('has unique ids', () => {
    const ids = VIZ_ENTRIES.map((e) => e.def.id)
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i)
    expect(dup, `duplicate Visualizer ids: ${dup.join(', ')}`).toEqual([])
  })

  it('ships the modes named in the spec', () => {
    const ids = VIZ_ENTRIES.map((e) => e.def.id)
    for (const id of ['panel', 'spectrum', 'mirror', 'scope', 'flame', 'terrain', 'laser', 'plasma', 'lightning', 'goniometer', 'skyline', 'radial', 'rain', 'starfield', 'analyzer', 'oscillo', 'warp', 'vu', 'superscope', 'kaleido', 'burst']) {
      expect(ids, `missing Visualizer '${id}'`).toContain(id)
    }
  })
})

describe.each(VIZ_ENTRIES.map((e) => [e.file, e] as const))('Visualizer %s', (file, { def }) => {
  const fail = (msg: string) => `${file}: ${msg}`

  it('has an id that matches the file name, a label and a description', () => {
    expect(def.id, fail('id must be lowercase letters, digits and "-"')).toMatch(ID)
    expect(file, fail(`file name must be ${def.id}.viz.ts`)).toBe(`src/viz/modes/${def.id}.viz.ts`)
    expect(typeof def.label === 'string' && def.label.trim().length > 0, fail('label is required')).toBe(true)
    expect(typeof def.description === 'string' && def.description.trim().length >= 10, fail('description is required (one sentence)')).toBe(true)
    expect(NEEDS, fail(`needs must be one of ${NEEDS.join(', ')}`)).toContain(def.needs)
    if (def.order !== undefined) expect(Number.isFinite(def.order), fail('order must be a number')).toBe(true)
  })

  it('renders silent, loud, stereo and mono frames without throwing, at two canvas sizes', () => {
    const src = new Source()
    for (const [cols, rows] of [[120, 40], [3, 2]] as const) {
      const ctx = makeCtx(cols, rows)
      ctx.state = def.init?.(ctx)
      for (const s of SCENARIOS) {
        for (let i = 0; i < 6; i++) {
          const frame = src.step(s)
          try {
            def.render(frame, ctx)
          } catch (err) {
            throw new Error(fail(`render threw on a ${s} frame at ${cols}x${rows} cells: ${err instanceof Error ? err.message : String(err)}`), { cause: err })
          }
        }
      }
      def.dispose?.(ctx)
    }
  })

  it('draws something on a loud frame', () => {
    const src = new Source()
    const ctx = makeCtx(120, 40)
    ctx.state = def.init?.(ctx)
    mock.calls = 0
    for (let i = 0; i < 5; i++) def.render(src.step('loud'), ctx)
    expect(mock.calls, fail('render made no canvas calls on a loud frame')).toBeGreaterThan(0)
  })

  it('survives a resize and a Theme change (ctx.gen bump) and the lite flag', () => {
    const src = new Source()
    const ctx = makeCtx(120, 40)
    ctx.state = def.init?.(ctx)
    def.render(src.step('loud'), ctx)
    const small = makeCtx(30, 10, { lite: true })
    Object.assign(ctx, { W: small.W, H: small.H, grid: small.grid, gen: ctx.gen + 1, lite: true })
    expect(() => def.render(src.step('loud'), ctx), fail('render threw after a resize')).not.toThrow()
    const big = makeCtx(200, 60)
    Object.assign(ctx, { W: big.W, H: big.H, grid: big.grid, gen: ctx.gen + 1, lite: false })
    expect(() => def.render(src.step('loud'), ctx), fail('render threw after growing')).not.toThrow()
  })

  it('draws the mini box', () => {
    const src = new Source()
    const ctx = makeCtx(28, 4, { mini: true })
    ctx.state = def.init?.(ctx)
    expect(() => def.render(src.step('loud'), ctx), fail('render threw in the mini box')).not.toThrow()
  })

  it('keeps its state per canvas, not in the module', () => {
    const a = makeCtx(80, 24)
    const b = makeCtx(80, 24)
    a.state = def.init?.(a)
    b.state = def.init?.(b)
    if (typeof a.state === 'object' && a.state !== null) expect(a.state, fail('init must return a fresh state object per call')).not.toBe(b.state)
    const src = new Source()
    expect(() => {
      def.render(src.step('loud'), a)
      def.render(src.step('loud'), b)
      def.render(src.step('silent'), a)
    }, fail('two canvases interfere')).not.toThrow()
  })

  it('uses no glow, shadow, blur or additive blending (spec §18)', () => {
    const src = new Source()
    const ctx = makeCtx(120, 40)
    ctx.state = def.init?.(ctx)
    for (let i = 0; i < 10; i++) def.render(src.step('loud'), ctx)
    expect(mock.forbidden, fail(`forbidden effect: ${mock.forbidden.join('; ')}`)).toEqual([])
  })

  it(`renders in under ${BUDGET_MS} ms per frame (median of ${FRAMES}, mock canvas)`, () => {
    const src = new Source()
    const ctx = makeCtx(120, 40)
    ctx.state = def.init?.(ctx)
    for (let i = 0; i < 10; i++) def.render(src.step('loud'), ctx) // warm up
    const times: number[] = []
    for (let i = 0; i < FRAMES; i++) {
      const frame = src.step('loud')
      const t0 = performance.now()
      def.render(frame, ctx)
      times.push(performance.now() - t0)
    }
    const m = median(times)
    expect(m, fail(`median frame time ${m.toFixed(2)} ms is over the ${BUDGET_MS} ms budget: cap the work per frame (spec §6)`)).toBeLessThan(BUDGET_MS)
  })

  if (def.needs === 'stereo') {
    it('handles a mono source (stereo: false, L equal to R) and no samples', () => {
      const src = new Source()
      const ctx = makeCtx(120, 40)
      ctx.state = def.init?.(ctx)
      for (const s of ['mono', 'silent'] as const) {
        for (let i = 0; i < 5; i++) expect(() => def.render(src.step(s), ctx), fail(`stereo mode threw on a ${s} source`)).not.toThrow()
      }
    })
  }
})
