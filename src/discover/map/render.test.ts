// The Discover map is character-cell art (spec §18.8): glyphs and bracketed counts, flat colour, nothing animated.
import { describe, expect, it } from 'vitest'
import type { Station } from '../../core/types'
import { THEMES } from '../../ui/themes'
import { type DrawArgs, type Layers, draw } from './render'

function st(id: string, lat: number, lon: number, votes = 0): Station {
  return { uuid: id, name: `Station ${id}`, url: 'https://x/', tags: [], geo: { lat, lon }, votes }
}

/** A canvas context that records every call and every property write. */
function recorder() {
  const calls: { fn: string; args: unknown[] }[] = []
  const sets: Record<string, unknown[]> = {}
  const target: Record<string, unknown> = {}
  const ctx = new Proxy(target, {
    get(_t, key: string) {
      if (key === 'measureText') return (s: string) => ({ width: s.length * 8 })
      if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(0) })
      return (...args: unknown[]) => void calls.push({ fn: key, args })
    },
    set(_t, key: string, value) {
      ;(sets[key] ??= []).push(value)
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls, sets, text: () => calls.filter((c) => c.fn === 'fillText').map((c) => String(c.args[0])) }
}

function frame(layers: Partial<Layers>) {
  const r = recorder()
  const args: DrawArgs = {
    ctx: r.ctx,
    w: 800,
    h: 600,
    dpr: 1,
    view: { zoom: 8, lat: 51, lon: 9 },
    pal: THEMES.magenta,
    sun: { lat: 23, lon: 28 },
    paths: null,
    places: null,
    layers: { results: [], near: [], favorites: [], playing: null, listeners: [], selected: null, hover: null, ...layers },
  }
  const hits = draw(args)
  return { ...r, hits }
}

describe('map renderer', () => {
  it('draws Stations as text glyphs: ● results, ♥ Favorites, ◆ Listeners', () => {
    const a = st('a', 50, 8)
    const b = st('b', 51, 10)
    const c = st('c', 52, 9)
    const f = frame({ results: [a], favorites: [b], listeners: [{ station: c, count: 3 }] })
    expect(f.text()).toEqual(expect.arrayContaining(['●', '♥', '◆', '3']))
    expect(f.hits).toHaveLength(3)
  })

  it('draws the playing Station as ▶ in a reverse-video cell, and the selected one with a `▸ Name` label', () => {
    const play = st('p', 50, 8)
    const sel = st('s', 51.5, 10)
    const f = frame({ playing: play, selected: sel, results: [play, sel] })
    expect(f.text()).toContain('▶')
    expect(f.text()).toContain('▸ Station s')
    // reverse video: a solid fg fill (selected) and accent2 fill (playing) with the glyph drawn in bg
    const fills = f.sets.fillStyle ?? []
    expect(fills).toContain(THEMES.magenta.accent2)
    expect(fills).toContain(THEMES.magenta.fg)
  })

  it('the selected Station that is also playing gets no second marker: `▶` and its name, not `▶ ▸ Name`', () => {
    const play = st('p', 50, 8)
    const f = frame({ playing: play, selected: play, results: [play] })
    expect(f.text()).toContain('▶')
    expect(f.text()).toContain('Station p')
    expect(f.text()).not.toContain('▸')
  })

  it('Live: our Station is `◉` (you) instead of `▶`, and the selected label adds its place', () => {
    const me = { ...st('p', 50, 8), country: 'Germany' }
    const sel = { ...st('s', 51.5, 10), state: 'Bavaria', country: 'Germany' }
    const f = frame({ playing: me, selected: sel, results: [me, sel], live: { you: true } })
    expect(f.text()).toContain('◉')
    expect(f.text()).not.toContain('▶')
    expect(f.text()).toContain('▸ Station s · Bavaria')
    const g = frame({ playing: me, selected: me, results: [me], live: { you: true } })
    expect(g.text()).toContain('▸ Station p · Germany') // no state: the country
    const plain = frame({ playing: me, selected: sel, results: [me, sel] })
    expect(plain.text()).toContain('▶')
    expect(plain.text()).toContain('▸ Station s') // outside Live the label stays a name
    expect(plain.text()).not.toContain('▸ Station s · Bavaria')
  })

  it('draws clusters as bracketed counts and never as circles', () => {
    const many = Array.from({ length: 40 }, (_, i) => st(`m${i}`, 50 + (i % 5) * 0.001, 8 + (i % 7) * 0.001))
    const f = frame({ results: many })
    expect(f.text().some((t) => /^\[\d+\]$/.test(t))).toBe(true)
    expect(f.calls.some((c) => c.fn === 'arc' || c.fn === 'ellipse')).toBe(false)
  })

  it('uses no glow, shadow, gradient, translucency or halo', () => {
    const f = frame({ results: [st('a', 50, 8)], playing: st('p', 51, 9), selected: st('s', 52, 10) })
    for (const key of ['shadowBlur', 'shadowColor', 'shadowOffsetX', 'shadowOffsetY', 'filter', 'globalAlpha']) expect(f.sets[key], key).toBeUndefined()
    for (const fn of ['createRadialGradient', 'createLinearGradient', 'strokeText', 'arc']) expect(f.calls.some((c) => c.fn === fn), fn).toBe(false)
    const fills = (f.sets.fillStyle ?? []).concat(f.sets.strokeStyle ?? []).map(String)
    expect(fills.some((c) => c.startsWith('rgba'))).toBe(false)
  })

  it('draws the night side as one flat dimmer shade, with no twilight tint', () => {
    const f = frame({})
    const fills = (f.sets.fillStyle ?? []).map(String)
    // one day shade and one night shade each for land and sea: 4 colours at most from the grid
    expect(new Set(fills).size).toBeLessThanOrEqual(6)
  })
})

describe('map labels in dense areas', () => {
  it('never draws a cluster count under the playing or selected label', () => {
    const dense = Array.from({ length: 80 }, (_, i) => st(`d${i}`, 51 + (i % 9) * 0.15, 9 + Math.floor(i / 9) * 0.2, i))
    const play = st('play', 51.4, 9.8)
    const sel = st('sel', 51.5, 10)
    const f = frame({ results: dense, playing: play, selected: sel })
    const rects = f.calls.filter((c) => c.fn === 'fillRect').map((c) => c.args as number[])
    const labelTexts = f.calls.filter((c) => c.fn === 'fillText' && /^(▸ )?Station s|^Station play/.test(String(c.args[0])))
    expect(labelTexts.length).toBe(2)
    // every cluster text sits clear of both label cells
    const labels = labelTexts.map((c) => ({ x: c.args[1] as number, y: c.args[2] as number, w: String(c.args[0]).length * 8 }))
    for (const c of f.calls.filter((k) => k.fn === 'fillText' && /^\[\d+\]$/.test(String(k.args[0])))) {
      const cw = String(c.args[0]).length * 8
      const cx = c.args[1] as number
      const cy = c.args[2] as number
      for (const l of labels) {
        const apart = cx + cw / 2 <= l.x - 2 || cx - cw / 2 >= l.x + l.w + 2 || Math.abs(cy - l.y) >= 8
        expect(apart, `${c.args[0]} vs label at ${l.x},${l.y}`).toBe(true)
      }
    }
    expect(rects.length).toBeGreaterThan(0)
  })
})
