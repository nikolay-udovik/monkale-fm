import { describe, expect, it } from 'vitest'
import { THEMES } from '../ui/themes'
import { DETAIL, FONT, FONT_H, FONT_W, MOTIFS, monogramOf, normTitle, pickMotif, seedArt, seedArtCached, type ArtTheme } from './seedart'

const theme = (id: string): ArtTheme => THEMES[id] as ArtTheme
const input = (id: string, extra: Partial<Parameters<typeof seedArt>[0]> = {}) => ({ id, name: 'Radio Paradise', theme: theme('magenta'), ...extra })

describe('seed art', () => {
  it('is deterministic: the same seed gives identical pixels', () => {
    for (const id of ['a', 'b-2', 'uuid-9d2f']) {
      for (const title of [undefined, 'Kraftwerk - Autobahn']) {
        const a = seedArt(input(id, { title }))
        const b = seedArt(input(id, { title }))
        expect(a.rgba).toEqual(b.rgba)
        expect(a.motif).toBe(b.motif)
      }
    }
    expect(seedArtCached(input('c1')).rgba).toEqual(seedArt(input('c1')).rgba)
  })

  it('has the right size, opaque, at 32, 40, 64 and 80', () => {
    for (const size of [32, 40, 64, 80]) {
      const a = seedArt(input('x', { size }))
      expect(a.size).toBe(size)
      expect(a.rgba.length).toBe(size * size * 4)
      for (let i = 3; i < a.rgba.length; i += 4) expect(a.rgba[i]).toBe(255)
    }
  })

  it('is deterministic at every size, and each size is its own drawing, not a scaled copy', () => {
    for (const id of ['a', 'uuid-9d2f', 'zz']) {
      const per = [32, 40, 64, 80].map((size) => seedArt(input(id, { size, title: 'T' })))
      for (const a of per) expect(a.rgba).toEqual(seedArt(input(id, { size: a.size, title: 'T' })).rgba)
      // a 64 grid drawn from the 32 one by doubling cells would use no more colours; the detailed one uses more
      const colours = (a: { size: number; rgba: Uint8ClampedArray }) => new Set(Array.from({ length: a.size * a.size }, (_, i) => (a.rgba[i * 4] << 16) | (a.rgba[i * 4 + 1] << 8) | a.rgba[i * 4 + 2])).size
      expect(colours(per[2])).toBeGreaterThan(colours(per[0]))
      const up = new Uint8ClampedArray(64 * 64 * 4)
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) up.set(per[0].rgba.subarray(((y >> 1) * 32 + (x >> 1)) * 4, ((y >> 1) * 32 + (x >> 1)) * 4 + 4), (y * 64 + x) * 4)
      expect(per[2].rgba).not.toEqual(up)
    }
  })

  it('one seed keeps one composition at every size: motif, monogram, plate corner', () => {
    for (let i = 0; i < 40; i++) {
      const per = [32, 40, 64, 80].map((size) => seedArt(input(`comp-${i}`, { size, title: 'Some Song' })))
      expect(new Set(per.map((a) => a.motif)).size).toBe(1)
      expect(new Set(per.map((a) => a.monogram)).size).toBe(1)
      const corner = (a: (typeof per)[number]) => `${a.plate.x + a.plate.w / 2 < a.size / 2},${a.plate.y + a.plate.h / 2 < a.size / 2}`
      expect(new Set(per.map(corner)).size).toBe(1)
    }
  })

  it('draws a bigger, crisper plate from the detailed size', () => {
    const small = seedArt(input('plate', { size: DETAIL - 1 }))
    const big = seedArt(input('plate', { size: DETAIL }))
    expect(big.plate.w).toBeGreaterThan(small.plate.w * 1.4)
    expect(big.plate.w / big.size).toBeLessThan(0.4) // still a corner plate, not a banner
  })

  it('every motif turns up over 200 seeds, and none is starved', () => {
    const count = new Map<string, number>()
    for (let i = 0; i < 200; i++) count.set(pickMotif(`station-${i}`), (count.get(pickMotif(`station-${i}`)) ?? 0) + 1)
    for (const m of MOTIFS) expect(count.get(m) ?? 0).toBeGreaterThan(8)
  })

  it('every scene renders something other than a flat fill, in every Theme', () => {
    const seen = new Set<string>()
    for (let i = 0; seen.size < MOTIFS.length && i < 400; i++) {
      const a = seedArt(input(`m-${i}`))
      seen.add(a.motif)
      const colours = new Set<number>()
      for (let p = 0; p < a.size * a.size; p++) colours.add((a.rgba[p * 4] << 16) | (a.rgba[p * 4 + 1] << 8) | a.rgba[p * 4 + 2])
      expect(colours.size).toBeGreaterThan(5)
    }
    expect(seen.size).toBe(MOTIFS.length)
  })

  it('differs across Themes, and a light Theme is lighter at the corners than a dark one', () => {
    const dark = seedArt(input('theme-test', { theme: theme('magenta') }))
    const light = seedArt(input('theme-test', { theme: theme('paper') }))
    const tokyo = seedArt(input('theme-test', { theme: theme('tokyo') }))
    expect(dark.rgba).not.toEqual(light.rgba)
    expect(dark.rgba).not.toEqual(tokyo.rgba)
    expect(dark.motif).toBe(light.motif) // the scene belongs to the seed, the colours to the Theme
    const mean = (a: { rgba: Uint8ClampedArray }) => a.rgba.reduce((s, v, i) => (i % 4 === 3 ? s : s + v), 0)
    expect(mean(light)).toBeGreaterThan(mean(dark))
  })

  it('each song gets its own art, but one Station keeps one identity', () => {
    const a = seedArt(input('stable', { title: 'Artist A - Song 1' }))
    const b = seedArt(input('stable', { title: 'Artist B - Song 2' }))
    expect(a.rgba).not.toEqual(b.rgba)
    expect(a.plate).toEqual(b.plate) // the plate corner is the Station's
    expect(a.monogram).toBe(b.monogram)
    const titles = new Set(Array.from({ length: 40 }, (_, i) => pickMotif('stable', `song ${i}`)))
    expect(titles.size).toBeGreaterThan(3)
    expect(pickMotif('stable', 'ARTIST a - Song 1!')).toBe(pickMotif('stable', 'artist a  song 1'))
    expect(normTitle('Björk – Jóga (Remix)')).toBe('bjork joga remix')
  })

  it('puts the plate inside the picture', () => {
    for (let i = 0; i < 30; i++)
      for (const size of [32, 40, 64, 80]) {
        const { plate } = seedArt(input(`p-${i}`, { size }))
        expect(plate.x).toBeGreaterThanOrEqual(0)
        expect(plate.y).toBeGreaterThanOrEqual(0)
        expect(plate.x + plate.w).toBeLessThanOrEqual(size)
        expect(plate.y + plate.h).toBeLessThanOrEqual(size)
      }
  })
})

describe('monogram font', () => {
  const chars = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789']
  it('has A-Z and 0-9, 3x5 each, all different', () => {
    expect(Object.keys(FONT).sort()).toEqual([...chars].sort())
    const shapes = new Set<string>()
    for (const c of chars) {
      const g = FONT[c]
      expect(g.length).toBe(FONT_H)
      for (const row of g) expect(row).toMatch(new RegExp(`^[X.]{${FONT_W}}$`))
      expect(g.join('').includes('X')).toBe(true)
      shapes.add(g.join('/'))
    }
    expect(shapes.size).toBe(chars.length)
  })
  it('renders each character into the plate', () => {
    const bgOf = (a: ReturnType<typeof seedArt>) => {
      const o = ((a.plate.y + 1) * a.size + a.plate.x + 1) * 4 // padding cell: the plate colour
      return [a.rgba[o], a.rgba[o + 1], a.rgba[o + 2]].join()
    }
    for (const c of chars) {
      const a = seedArt(input('glyph', { name: `${c}${c}` }))
      expect(a.monogram).toBe(c + c)
      const plate = bgOf(a)
      let other = 0
      for (let y = 0; y < a.plate.h; y++)
        for (let x = 0; x < a.plate.w; x++) {
          const o = ((a.plate.y + y) * a.size + a.plate.x + x) * 4
          if ([a.rgba[o], a.rgba[o + 1], a.rgba[o + 2]].join() !== plate) other++
        }
      expect(other).toBe(2 * [...FONT[c].join('')].filter((ch) => ch === 'X').length)
    }
  })
  it('draws letters at twice the size from the detailed grids', () => {
    for (const c of chars.slice(0, 12)) {
      const a = seedArt(input('glyph', { name: `${c}${c}`, size: 80 }))
      const o0 = ((a.plate.y + 1) * a.size + a.plate.x + 1) * 4
      const plate = [a.rgba[o0], a.rgba[o0 + 1], a.rgba[o0 + 2]].join()
      let other = 0
      for (let y = 0; y < a.plate.h; y++)
        for (let x = 0; x < a.plate.w; x++) {
          const o = ((a.plate.y + y) * a.size + a.plate.x + x) * 4
          if ([a.rgba[o], a.rgba[o + 1], a.rgba[o + 2]].join() !== plate) other++
        }
      expect(other).toBe(2 * 4 * [...FONT[c].join('')].filter((ch) => ch === 'X').length)
    }
  })
  it('picks initials, letters, or a stable fallback', () => {
    expect(monogramOf('Radio Paradise')).toBe('RP')
    expect(monogramOf('Jazz')).toBe('JA')
    expect(monogramOf('  bbc 6 music ')).toBe('B6')
    expect(monogramOf('Ünïcode Stätion')).toBe('US')
    const ru = monogramOf('Русское Радио', 'id1')
    expect(ru).toMatch(/^[A-Z0-9]{2}$/)
    expect(monogramOf('Русское Радио', 'id1')).toBe(ru)
    expect(monogramOf('', 'x')).toMatch(/^[A-Z0-9]{2}$/)
  })
})
