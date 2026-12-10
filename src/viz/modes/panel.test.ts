// The panel mode (spec §29): it holds the flat spectrum only while it is active, and its L/R meters read the stereo frame.
import { describe, expect, it, vi } from 'vitest'
import { Analyzer, BANDS } from '../analysis'
import { layoutGrid } from '../cells'
import { parseColor } from '../color'
import { Rng } from '../draw-kit'
import { derivePalette } from '../../themes/palette'
import { getTheme } from '../../themes'
import panel from './panel.viz'
import type { VizCtx, VizFrame } from './types'

const noop = () => {}
const g = new Proxy({ font: '16px monospace' } as Record<string, unknown>, {
  get: (t, k: string) => (k === 'measureText' ? (s: string) => ({ width: 8 * s.length }) : k in t ? t[k] : k === 'createLinearGradient' ? () => ({ addColorStop: noop }) : noop),
  set: (t, k: string, v) => ((t[k] = v), true),
}) as unknown as CanvasRenderingContext2D

function setup(cols = 120, rows = 40) {
  const p = derivePalette(getTheme('magenta').tokens)
  const rgb = (c: string) => parseColor(c)
  const a = new Analyzer()
  a.wave = new Float32Array(1024)
  const frame: VizFrame = {
    now: 0, dt: 1 / 30, bands: a.bands, peaks: a.peaks, bandCount: BANDS, energy: 0,
    wave: a.wave, waveStart: 0, waveLen: 0, waveAmp: 0.2,
    left: new Float32Array(1024), right: new Float32Array(1024), samples: 1024, stereo: true,
    beat: false, pulse: 0, a,
    pal: { id: 1, bg: p.bg, fg: p.fg, muted: p.muted, accent: p.accent, accent2: p.accent2, warn: p.warn, error: p.error, border: p.border, rgb: { bg: rgb(p.bg), fg: rgb(p.fg), muted: rgb(p.muted), accent: rgb(p.accent), accent2: rgb(p.accent2), warn: rgb(p.warn), error: rgb(p.error), border: rgb(p.border) } },
  }
  const ctx: VizCtx<any> = { g, W: cols * 8, H: rows * 16, px: 1, grid: layoutGrid(cols * 8, rows * 16, 8, 16), gap: 1, font: '16px monospace', gen: 1, mini: false, lite: false, rng: new Rng(), state: undefined }
  ctx.state = panel.init!(ctx)
  return { a, frame, ctx }
}

describe('panel Visualizer', () => {
  it('is registered first and needs the stereo frame', () => {
    expect(panel.id).toBe('panel')
    expect(panel.order).toBe(0)
    expect(panel.needs).toBe('stereo')
  })

  it('asks the analyzer for the flat bands once while active and gives them back on dispose', () => {
    const { a, frame, ctx } = setup()
    const release = vi.fn()
    const retain = vi.spyOn(a, 'retainFlat').mockReturnValue(release)
    panel.render(frame, ctx)
    panel.render(frame, ctx)
    expect(retain).toHaveBeenCalledTimes(1)
    expect(release).not.toHaveBeenCalled()
    panel.dispose!(ctx)
    expect(release).toHaveBeenCalledTimes(1)
    panel.dispose!(ctx) // idempotent
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('the Level section reads the left and right channels separately', () => {
    const { frame, ctx } = setup()
    for (let i = 0; i < 1024; i++) {
      frame.left[i] = 0.5 * Math.sin(i * 0.1)
      frame.right[i] = 0.05 * Math.sin(i * 0.1)
    }
    for (let i = 0; i < 30; i++) panel.render(frame, ctx)
    const s = ctx.state as { l: { rms: number }; r: { rms: number } }
    expect(s.l.rms).toBeGreaterThan(s.r.rms + 0.1)
    panel.dispose!(ctx)
  })

  it('a short canvas (the mini box) draws the spectrum alone and a tiny one draws nothing, without throwing', () => {
    const short = setup(60, 8)
    expect(() => panel.render(short.frame, short.ctx)).not.toThrow()
    const tiny = setup(8, 2)
    expect(() => panel.render(tiny.frame, tiny.ctx)).not.toThrow()
    panel.dispose!(short.ctx)
    panel.dispose!(tiny.ctx)
  })
})
