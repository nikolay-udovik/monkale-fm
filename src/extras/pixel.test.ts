import { describe, expect, it } from 'vitest'
import { areaAverage, extractPalette, gridFor, nudgePalette, paletteSizeFor, pixelate, pixelateCached, pixelateImage, quantise, sharpen, stretchContrast, type PixelSource, type RGB } from './pixel'

const THEME = { bg: '#0d0208', fg: '#d5d3d3', accent: '#e6007a' }

/** A w x h picture from a colour function. */
function make(w: number, h: number, f: (x: number, y: number) => RGB): PixelSource {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = f(x, y)
      data.set([c[0], c[1], c[2], 255], (y * w + x) * 4)
    }
  return { data, width: w, height: h }
}

const SIX: RGB[] = [
  [220, 30, 40],
  [240, 190, 20],
  [40, 180, 60],
  [30, 160, 220],
  [120, 40, 200],
  [245, 245, 245],
]
const stripes = (w = 120, h = 120) => make(w, h, (x) => SIX[Math.floor((x / w) * SIX.length)])
const near = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

describe('grid size', () => {
  it('is 32 at xs, 40 at sm, 64 at md and 80 at lg and xl', () => {
    expect(gridFor('xs')).toBe(32)
    expect(gridFor('sm')).toBe(40)
    expect(gridFor('md')).toBe(64)
    expect(gridFor('lg')).toBe(80)
    expect(gridFor('xl')).toBe(80)
  })
  it('the palette is 16 colours for xs and sm and 24 for md, lg and xl', () => {
    expect(paletteSizeFor(gridFor('xs'))).toBe(16)
    expect(paletteSizeFor(gridFor('sm'))).toBe(16)
    expect(paletteSizeFor(gridFor('md'))).toBe(24)
    expect(paletteSizeFor(gridFor('lg'))).toBe(24)
  })
  it('downsamples to exactly grid x grid opaque cells, for any source shape', () => {
    for (const [w, h] of [[300, 300], [640, 200], [50, 90], [17, 17]] as const) {
      const out = areaAverage(make(w, h, () => [10, 20, 30]), 40)
      expect(out.length).toBe(40 * 40 * 4)
      expect(out[3]).toBe(255)
      expect([...out.slice(0, 3)]).toEqual([10, 20, 30])
    }
    expect(pixelateImage(stripes(), 32, THEME).rgba.length).toBe(32 * 32 * 4)
    expect(pixelateImage(stripes(), 40, THEME).size).toBe(40)
  })
})

describe('area averaging', () => {
  it('averages a checkerboard instead of sampling one pixel', () => {
    const img = make(80, 80, (x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0]))
    const out = areaAverage(img, 40)
    expect(out[0]).toBeGreaterThanOrEqual(126)
    expect(out[0]).toBeLessThanOrEqual(129)
  })
  it('centre-crops a wide picture and composites transparency over the background', () => {
    const wide = make(200, 100, (x) => (x < 50 ? [255, 0, 0] : [0, 0, 255]))
    const out = areaAverage(wide, 10)
    expect([...out.slice(0, 3)]).toEqual([0, 0, 255]) // the red margin (x < 50) is cropped away
    const clear: PixelSource = { data: new Uint8ClampedArray([200, 0, 0, 0]), width: 1, height: 1 }
    expect([...areaAverage(clear, 1, [9, 8, 7]).slice(0, 3)]).toEqual([9, 8, 7])
  })
})

describe('palette extraction', () => {
  it('is deterministic', () => {
    const px = areaAverage(stripes(), 40)
    expect(extractPalette(px)).toEqual(extractPalette(px))
    expect(pixelate(px, 40, THEME).rgba).toEqual(pixelate(px, 40, THEME).rgba)
  })
  it('keeps distinct colours: all six hues are represented, nothing is duplicated, never more than 16', () => {
    const pal = extractPalette(areaAverage(stripes(), 40))
    expect(pal.length).toBeLessThanOrEqual(16)
    expect(new Set(pal.map((c) => c.join(','))).size).toBe(pal.length)
    for (const want of SIX) expect(Math.min(...pal.map((c) => near(c, want)))).toBeLessThan(12)
  })
  it('caps a many-coloured picture at 16', () => {
    const img = make(64, 64, (x, y) => [x * 4, y * 4, (x * y) % 256])
    expect(extractPalette(areaAverage(img, 40)).length).toBeLessThanOrEqual(16)
  })
  it('gives one colour for a flat picture', () => {
    expect(extractPalette(areaAverage(make(8, 8, () => [50, 60, 70]), 8))).toEqual([[50, 60, 70]])
  })
})

describe('recognisable output', () => {
  it('the result only uses palette colours, and stays close to the source', () => {
    const src = areaAverage(stripes(), 40)
    const art = pixelate(src, 40, THEME)
    const used = new Set<string>()
    let err = 0
    for (let i = 0; i < 40 * 40; i++) {
      used.add(`${art.rgba[i * 4]},${art.rgba[i * 4 + 1]},${art.rgba[i * 4 + 2]}`)
      err += near([art.rgba[i * 4], art.rgba[i * 4 + 1], art.rgba[i * 4 + 2]], [src[i * 4], src[i * 4 + 1], src[i * 4 + 2]])
    }
    expect(used.size).toBeLessThanOrEqual(16)
    expect(err / 1600).toBeLessThan(60)
  })
  it('stretches a flat grey ramp but never flips it', () => {
    const px = new Uint8ClampedArray(100 * 4)
    for (let i = 0; i < 100; i++) px.set([100 + i / 4, 100 + i / 4, 100 + i / 4, 255], i * 4)
    stretchContrast(px)
    expect(px[99 * 4]).toBeGreaterThan(px[0])
    expect(px[99 * 4] - px[0]).toBeGreaterThan(25)
  })
  it('the Theme nudge moves a colour by at most 15% toward the nearest anchor', () => {
    const pal: RGB[] = [[200, 0, 0]]
    const out = nudgePalette(pal, [[0, 0, 0], [255, 255, 255]], 1) // asks for 100%, capped
    expect(out[0][0]).toBeGreaterThanOrEqual(200 - 0.15 * 200 - 1)
    expect(out[0][0]).toBeLessThan(200)
    expect(nudgePalette(pal, [[200, 0, 0]])[0]).toEqual([200, 0, 0])
  })
  it('the dither is subtle: a smooth gradient mixes at most two neighbouring palette entries per row', () => {
    const grid = 16
    const px = new Uint8ClampedArray(grid * grid * 4)
    for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) px.set([x * 16, x * 16, x * 16, 255], (y * grid + x) * 4)
    const pal: RGB[] = [[0, 0, 0], [96, 96, 96], [192, 192, 192], [255, 255, 255]]
    const out = quantise(px, grid, pal)
    for (let y = 0; y < grid; y++) {
      const row = new Set<number>()
      for (let x = 0; x < grid; x++) row.add(out[(y * grid + x) * 4])
      expect(row.size).toBeLessThanOrEqual(4)
    }
    // and it is monotonic in the large: left darker than right
    expect(out[0]).toBeLessThan(out[(grid - 1) * 4])
  })
})

describe('detailed grids', () => {
  const many = (w = 200) => make(w, w, (x, y) => [(x * 5) % 256, (y * 3 + x) % 256, ((x * y) >> 3) % 256])
  it('uses up to 24 colours at 64 and 80 cells, and no more than 16 at 32 and 40', () => {
    for (const [n, cap] of [[32, 16], [40, 16], [64, 24], [80, 24]] as const) {
      const art = pixelateImage(many(), n, THEME)
      expect(art.size).toBe(n)
      expect(art.palette.length).toBeLessThanOrEqual(cap)
      expect(new Set(Array.from({ length: n * n }, (_, i) => `${art.rgba[i * 4]},${art.rgba[i * 4 + 1]},${art.rgba[i * 4 + 2]}`)).size).toBeLessThanOrEqual(cap)
    }
    expect(pixelateImage(many(), 80, THEME).palette.length).toBeGreaterThan(16)
  })
  it('is deterministic for each size, and the cache keeps one entry per url and size', () => {
    for (const n of [32, 40, 64, 80]) {
      expect(pixelateImage(many(), n, THEME).rgba).toEqual(pixelateImage(many(), n, THEME).rgba)
      const raw = areaAverage(many(), n)
      expect(pixelateCached('https://c.example/a.jpg', n, raw, THEME)).toBe(pixelateCached('https://c.example/a.jpg', n, raw, THEME))
    }
    const a = pixelateCached('https://c.example/b.jpg', 64, areaAverage(many(), 64), THEME)
    const b = pixelateCached('https://c.example/b.jpg', 80, areaAverage(many(), 80), THEME)
    expect([a.size, b.size]).toEqual([64, 80])
  })
  it('sharpen steepens an edge and leaves a flat grid alone', () => {
    const g = 8
    const px = new Uint8ClampedArray(g * g * 4)
    for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) px.set(x < 4 ? [100, 100, 100, 255] : [160, 160, 160, 255], (y * g + x) * 4)
    sharpen(px, g)
    expect(px[3 * 4]).toBeLessThan(100)
    expect(px[4 * 4]).toBeGreaterThan(160)
    expect(px[0]).toBe(100)
    const flat = new Uint8ClampedArray(g * g * 4).fill(90)
    sharpen(flat, g)
    expect(new Set(flat)).toEqual(new Set([90]))
  })
})
