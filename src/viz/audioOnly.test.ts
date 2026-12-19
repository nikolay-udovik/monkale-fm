// Audio only (access `opaque`): the stream plays but gives no audio data, so no canvas draws made-up bars, waves or levels;
// only the note says why (user, 2026-12-18: a fake picture is embarrassing).
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../audio', () => ({ getAnalyser: () => null }))

import { IDLE_NOW_PLAYING, nowPlaying } from '../core/store'
import type { Station } from '../core/types'
import { Painter } from './painter'

const st = { uuid: 'u', name: 'S', url: 'https://s.example/', tags: [] } as unknown as Station

/** A 2D context that accepts every call and records the drawing ones. */
function fakeCtx() {
  const calls: string[] = []
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(t, k) {
      if (k in t) return t[k as string]
      if (k === 'measureText') return () => ({ width: 40 })
      return (..._a: unknown[]) => void calls.push(String(k))
    },
    set(t, k, v) {
      t[k as string] = v
      return true
    },
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls }
}

function paint(kind: 'viz' | 'vu', access: 'opaque' | 'none') {
  nowPlaying.value = { ...IDLE_NOW_PLAYING, station: access === 'none' ? null : st, state: access === 'none' ? 'idle' : 'playing', access }
  const { ctx, calls } = fakeCtx()
  const canvas = document.createElement('canvas')
  canvas.getContext = (() => ctx) as unknown as typeof canvas.getContext
  const p = new Painter({ canvas, mini: true, hint: true, what: kind === 'vu' ? { kind: 'vu' } : { kind: 'viz', mode: () => 'spectrum' } })
  p.resize(400, 120, 1)
  const bars = vi.spyOn(Painter.prototype as unknown as { drawIdleBars: () => void }, 'drawIdleBars').mockImplementation(() => {})
  p.draw(1000, 0.05)
  const n = bars.mock.calls.length
  bars.mockRestore()
  return { bars: n, calls }
}

afterEach(() => {
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
})

describe('audio only: nothing made up', () => {
  it('the Visualizer draws only the note, no sleeping spectrum', () => {
    const { bars, calls } = paint('viz', 'opaque')
    expect(bars).toBe(0)
    expect(calls).toContain('fillText') // AUDIO ONLY · no visualizer for this station
  })
  it('nothing playing still gets the faint idle wave behind its hint', () => {
    expect(paint('viz', 'none').bars).toBe(1)
  })
  it('the level meter draws nothing', () => {
    const { calls } = paint('vu', 'opaque')
    expect(calls.filter((c) => c !== 'setTransform' && c !== 'clearRect')).toEqual([])
  })
})
