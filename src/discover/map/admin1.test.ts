// States and provinces on the map (user, 2026-12-19): borders from zoom 4, names from zoom 8, from the app's own
// data/admin1*.bin (Natural Earth, made by scripts/gen-admin1.ts).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAGIC_ADMIN1, decodePaths, decodePlaces } from '../geobin'
import { THEMES } from '../../ui/themes'
import { type Admin1, linePath } from './geodata'
import { type DrawArgs, draw } from './render'
import { ADMIN1_NAMES_ZOOM, ADMIN1_ZOOM } from './zoomLevels'

const bin = (f: string) => new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data', f)))

describe('the data', () => {
  it('admin1.bin holds the border lines, admin1-names.bin the names of the world', () => {
    expect(decodePaths(MAGIC_ADMIN1, bin('admin1.bin')).length).toBeGreaterThan(1000)
    const names = decodePlaces(bin('admin1-names.bin')).map((p) => p.name)
    for (const n of ['Bavaria', 'California', 'Hokkaidō']) expect(names.some((x) => x.normalize('NFC') === n.normalize('NFC')), n).toBe(true)
  })
})

describe('on the map', () => {
  // happy-dom has no Path2D: a stand-in that records nothing is enough to see what is stroked and written.
  ;(globalThis as { Path2D?: unknown }).Path2D ??= class {
    moveTo() {}
    lineTo() {}
    closePath() {}
    rect() {}
  }
  const admin1 = (): Admin1 => ({ lines: linePath([Int32Array.from([1000, 4800, 1100, 4900])]), names: [{ name: 'Bavaria', lat: 48.9, lon: 11.4, pop: 84, country: 'Germany', capital: false }] }) // Bavaria: min_label 6.6
  function frame(zoom: number) {
    const texts: string[] = []
    const strokes: unknown[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, k: string) =>
        k === 'measureText'
          ? (s: string) => ({ width: s.length * 8 })
          : (...a: unknown[]) => {
              if (k === 'fillText') texts.push(String(a[0]))
              if (k === 'stroke') strokes.push(a[0])
            },
      set: () => true,
    }) as unknown as CanvasRenderingContext2D
    const a = admin1()
    const args: DrawArgs = {
      ctx,
      w: 800,
      h: 600,
      dpr: 1,
      view: { zoom, lat: 48.9, lon: 11.4 },
      pal: THEMES.magenta,
      sun: { lat: 0, lon: 0 },
      paths: { fill: new Path2D(), coast: new Path2D(), borders: new Path2D() },
      places: null,
      admin1: a,
      layers: { results: [], near: [], favorites: [], playing: null, listeners: [], selected: null, hover: null },
    }
    draw(args)
    return { texts, strokedAdmin1: strokes.includes(a.lines) }
  }
  it('zoomed out: no state borders, no names', () => {
    const f = frame(ADMIN1_ZOOM / 2)
    expect(f.strokedAdmin1).toBe(false)
    expect(f.texts).not.toContain('BAVARIA')
  })
  it('zoomed in: the borders; a region is named once the zoom reaches its own level (Bavaria: about 11×)', () => {
    const mid = frame(ADMIN1_ZOOM)
    expect(mid.strokedAdmin1).toBe(true)
    expect(mid.texts).not.toContain('BAVARIA')
    expect(frame(ADMIN1_NAMES_ZOOM).texts).not.toContain('BAVARIA') // too small a region at 8×
    expect(frame(12).texts).toContain('BAVARIA')
  })
})
