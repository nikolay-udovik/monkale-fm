import { beforeEach, describe, expect, it, vi } from 'vitest'

let analyser: unknown = null
vi.mock('../audio', () => ({ getAnalyser: () => analyser }))

import { palette } from '../core/store'
import { LIVE_COLS, PBAR_FPS, PbarBars, levelClass } from './pbar'

function fakeAnalyser(level: number): unknown {
  return {
    frequencyBinCount: 1024,
    fftSize: 2048,
    minDecibels: -100,
    maxDecibels: -30,
    context: { sampleRate: 48000 },
    getFloatFrequencyData(a: Float32Array) {
      a.fill(level)
    },
    getByteTimeDomainData(a: Uint8Array) {
      for (let i = 0; i < a.length; i++) a[i] = 128 + Math.round(Math.sin(i / 10) * 60)
    },
  }
}

interface Calls {
  rects: [number, number, number, number][]
  styles: string[]
  fills: number
  clears: number
}

function fakeCanvas(): { canvas: HTMLCanvasElement; calls: Calls } {
  const calls: Calls = { rects: [], styles: [], fills: 0, clears: 0 }
  const forbid = (name: string) => () => {
    throw new Error(`${name} must not be called per frame`)
  }
  const ctx = {
    setTransform() {},
    clearRect() {
      calls.clears++
    },
    beginPath() {},
    rect(x: number, y: number, w: number, h: number) {
      calls.rects.push([x, y, w, h])
    },
    fill() {
      calls.fills++
    },
    set fillStyle(v: string) {
      calls.styles.push(v)
    },
    createLinearGradient: forbid('createLinearGradient'),
    createImageData: forbid('createImageData'),
    getImageData: forbid('getImageData'),
    measureText: forbid('measureText'),
  }
  const canvas = document.createElement('canvas')
  canvas.getContext = (() => ctx) as unknown as typeof canvas.getContext
  return { canvas, calls }
}

function make(frozen: { v: boolean }, cols = LIVE_COLS) {
  const { canvas, calls } = fakeCanvas()
  const job = new PbarBars(canvas, cols, { frozen: () => frozen.v })
  job.resize(cols * 8, 32, 1) // 8 px cells, 2 rows of 16
  return { job, calls }
}

beforeEach(() => {
  analyser = null
})

describe('pbar levels', () => {
  it('colour class follows the ramp accent2 -> warn -> error', () => {
    expect([levelClass(1, 16), levelClass(7, 16), levelClass(8, 16), levelClass(12, 16), levelClass(13, 16), levelClass(16, 16)]).toEqual([0, 0, 1, 1, 2, 2])
  })
})

describe('PbarBars paint', () => {
  it('live: bars on cell columns, whole-eighth heights, flat colours', () => {
    analyser = fakeAnalyser(-45)
    const { job, calls } = make({ v: false })
    job.draw(1000, 0.05)
    expect(calls.rects.length).toBe(LIVE_COLS)
    for (const [x, y, w, h] of calls.rects) {
      expect(x % 8).toBe(0)
      expect(w).toBe(7) // cell minus the 1 px gap
      expect(y + h).toBe(32) // sits on the base
      expect(h % 2).toBe(0) // 16 px row / 8 = 2 px steps
    }
    expect(calls.styles.length).toBeLessThanOrEqual(3)
  })

  it('uses the Theme tokens: accent2, warn and error', () => {
    analyser = fakeAnalyser(-35)
    const p = palette.value
    const { job, calls } = make({ v: false })
    job.draw(1000, 0.05)
    expect(calls.styles).toEqual([p.accent2, p.warn, p.error])
  })

  it('frozen: paints once in the muted colour, then nothing until the Theme or size changes', () => {
    analyser = fakeAnalyser(-45)
    const frozen = { v: false }
    const { job, calls } = make(frozen)
    job.draw(1000, 0.05)
    const before = calls.clears
    frozen.v = true
    job.draw(1050, 0.05)
    expect(calls.clears).toBe(before + 1)
    expect(calls.styles[calls.styles.length - 1]).toBe(palette.value.muted)
    job.draw(1100, 0.05)
    job.draw(1150, 0.05)
    expect(calls.clears).toBe(before + 1)
    job.touch()
    expect(calls.clears).toBe(before + 2)
    expect(job.fps()).toBeLessThan(PBAR_FPS)
    frozen.v = false
    expect(job.fps()).toBe(PBAR_FPS)
  })

  it('allocates nothing per frame: no typed arrays, gradients or image data, and no new colour strings', () => {
    analyser = fakeAnalyser(-40)
    const frozen = { v: false }
    const { job, calls } = make(frozen)
    job.draw(1000, 0.05) // warm up (first frame fills the analysis buffers)
    const made: string[] = []
    const g = globalThis as unknown as Record<string, unknown>
    const orig: Record<string, unknown> = {}
    for (const name of ['Float32Array', 'Uint8Array', 'Uint32Array', 'Float64Array', 'ImageData']) {
      const C = g[name] as (new (...a: unknown[]) => unknown) | undefined
      if (!C) continue
      orig[name] = C
      g[name] = new Proxy(C, {
        construct(t, args, nt) {
          made.push(name)
          return Reflect.construct(t, args, nt)
        },
      })
    }
    const styleCount = calls.styles.length
    try {
      for (let i = 0; i < 200; i++) job.draw(1050 + i * 50, 0.05)
      expect(made).toEqual([])
    } finally {
      for (const name of Object.keys(orig)) g[name] = orig[name]
    }
    const distinct = new Set(calls.styles.slice(styleCount))
    expect(distinct.size).toBeLessThanOrEqual(3)
    expect(calls.rects.length).toBeGreaterThan(0)
  })
})
