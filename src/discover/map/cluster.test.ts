import { describe, expect, it } from 'vitest'
import type { Station } from '../../core/types'
import { THEMES, THEME_IDS, contrast } from '../../ui/themes'
import {
  FEW_STATIONS,
  clusterCellPx,
  clusterPoints,
  clusterText,
  overlaps,
  placeLabels,
  truncateName,
  type Box,
  type Pt,
} from './cluster'
import { mixHex } from './render'

const st = (uuid: string, votes = 0): Station => ({ uuid, name: uuid, url: 'https://x', tags: [], votes, geo: { lat: 0, lon: 0 } })
const pt = (uuid: string, x: number, y: number, votes = 0): Pt => ({ x, y, st: st(uuid, votes) })

describe('clustering', () => {
  it('keeps isolated points single and merges those sharing a cell', () => {
    const pts = [pt('a', 5, 5), pt('b', 12, 9, 7), pt('c', 200, 200)]
    const { singles, clusters } = clusterPoints(pts, 34)
    expect(singles.map((p) => p.st.uuid)).toEqual(['c'])
    expect(clusters).toHaveLength(1)
    expect(clusters[0]!.count).toBe(2)
    expect(clusters[0]!.x).toBeCloseTo(8.5)
    expect(clusters[0]!.y).toBeCloseTo(7)
    expect(clusters[0]!.lead.uuid).toBe('b')
  })

  it('splits as the zoom grows: smaller cells, no clustering when deep', () => {
    const pts = [pt('a', 5, 5), pt('b', 30, 5)]
    expect(clusterPoints(pts, clusterCellPx(1)).clusters).toHaveLength(1)
    expect(clusterPoints(pts, clusterCellPx(12)).clusters).toHaveLength(0)
    expect(clusterCellPx(30)).toBe(0)
    expect(clusterPoints(pts, 0).singles).toHaveLength(2)
    // Cells never grow with zoom.
    const cells = [1, 3, 5, 12, 30].map(clusterCellPx)
    for (let i = 1; i < cells.length; i++) expect(cells[i]!).toBeLessThanOrEqual(cells[i - 1]!)
  })

  it('conserves every point', () => {
    const pts = Array.from({ length: 200 }, (_, i) => pt(`s${i}`, (i * 37) % 400, (i * 91) % 300))
    const { singles, clusters } = clusterPoints(pts, 28)
    expect(singles.length + clusters.reduce((n, c) => n + c.count, 0)).toBe(200)
  })

  it('writes a cluster as bracketed text', () => {
    expect(clusterText(2)).toBe('[2]')
    expect(clusterText(12)).toBe('[12]')
    expect(clusterText(999)).toBe('[999]')
    expect(clusterText(1234)).toBe('[1.2k]')
    expect(clusterText(12000)).toBe('[12k]')
    expect(FEW_STATIONS).toBe(30)
  })
})

describe('labels', () => {
  it('truncates long names to 18 characters', () => {
    expect(truncateName('Short')).toBe('Short')
    const t = truncateName('Radio Paradise Main Mix (EU)')
    expect(t.length).toBe(18)
    expect(t.endsWith('…')).toBe(true)
    expect(truncateName('   ')).toBe('(unnamed)')
  })

  it('places labels without overlap and drops the ones with no room', () => {
    const taken: Box[] = []
    const cands = [
      { x: 100, y: 100, text: 'Alpha', r: 4 },
      { x: 112, y: 102, text: 'Beta', r: 4 },
      { x: 104, y: 98, text: 'Gamma', r: 4 },
    ]
    const placed = placeLabels(cands, 7, 14, taken, 300, 200)
    expect(placed.length).toBeGreaterThanOrEqual(1)
    expect(placed[0]!.text).toBe('Alpha')
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) expect(overlaps(placed[i]!.box, placed[j]!.box)).toBe(false)
    expect(taken).toHaveLength(placed.length)
  })

  it('tries the left side when the right is off the canvas, and keeps the tag', () => {
    const placed = placeLabels([{ x: 290, y: 100, text: 'Edge', r: 4, tag: 'x' as const }], 7, 14, [], 300, 200)
    expect(placed).toHaveLength(1)
    expect(placed[0]!.x).toBeLessThan(290)
    expect(placed[0]!.box.x1).toBeLessThanOrEqual(300)
    expect(placed[0]!.tag).toBe('x')
  })

  it('respects boxes already taken', () => {
    const blockRight: Box = { x0: 105, y0: 90, x1: 200, y1: 110 }
    const placed = placeLabels([{ x: 100, y: 100, text: 'Hi', r: 4 }], 7, 14, [blockRight], 300, 200)
    expect(placed[0]!.x).toBeLessThan(100)
  })
})

describe('marker contrast in every Theme', () => {
  const ratio = (a: string, b: string) => contrast(a, b)
  for (const id of THEME_IDS) {
    it(`${id}: markers stand out from land and from the background`, () => {
      const p = THEMES[id]
      const land = mixHex(p.bg, p.muted, 0.42)
      for (const color of [p.accent, p.accent2, p.warn]) {
        // Land dots are dim and sparse; every glyph sits on a cleared bg cell, in a bright bold accent.
        expect(ratio(color, land)).toBeGreaterThanOrEqual(1.6)
        expect(ratio(color, p.bg)).toBeGreaterThanOrEqual(3)
        expect(ratio(color, p.bg)).toBeGreaterThan(ratio(land, p.bg) * 1.5)
      }
      // The reverse-video cells (playing, selected) read too: the glyph in bg on an accent2 or fg fill.
      expect(ratio(p.bg, p.accent2)).toBeGreaterThanOrEqual(3)
      expect(ratio(p.bg, p.fg)).toBeGreaterThanOrEqual(3)
    })
  }
})
