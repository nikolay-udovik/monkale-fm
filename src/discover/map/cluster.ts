// Screen-space clustering of Station markers and label placement. Pure: no canvas, no DOM.
import type { Station } from '../../core/types'

export interface Pt {
  x: number
  y: number
  st: Station
  /** A count of Stations (a density cell), not one Station: always drawn as a cluster, and counts as `w`. */
  w?: number
}

export interface Cluster {
  x: number
  y: number
  count: number
  /** Highest-voted member: what a click or hit test stands for. */
  lead: Station
  members: Pt[]
}

/** Grid cell for clustering, in css px. 0 means no clustering (deep zoom). */
export function clusterCellPx(zoom: number): number {
  if (zoom < 4) return 34
  if (zoom < 10) return 28
  if (zoom < 24) return 20
  return 0
}

/** Markers below this many in view are never clustered, and get name labels. */
export const FEW_STATIONS = 30
/** From this zoom every Station gets a name label (when there is room). */
export const LABEL_ZOOM = 16
export const LABEL_MAX_CHARS = 18

/**
 * Group points that fall in the same grid cell. Cells with one point stay single markers; the rest become a
 * cluster at the centroid. The grid is fixed to the screen, so clusters split as the zoom grows (the cell
 * holds fewer points) without any state.
 */
export function clusterPoints(pts: Pt[], cell: number): { singles: Pt[]; clusters: Cluster[] } {
  if (cell <= 0 || pts.length < 2) {
    const singles: Pt[] = []
    const clusters: Cluster[] = []
    for (const p of pts) (p.w ? clusters.push({ x: p.x, y: p.y, count: p.w, lead: p.st, members: [p] }) : singles.push(p))
    return { singles, clusters }
  }
  const cells = new Map<number, Pt[]>()
  for (const p of pts) {
    const key = Math.floor(p.x / cell) * 65536 + Math.floor(p.y / cell)
    const l = cells.get(key)
    if (l) l.push(p)
    else cells.set(key, [p])
  }
  const singles: Pt[] = []
  const clusters: Cluster[] = []
  for (const l of cells.values()) {
    if (l.length === 1 && !l[0]!.w) {
      singles.push(l[0]!)
      continue
    }
    // The centre is weighted by the counts, so a big city pulls the number towards it.
    let sx = 0
    let sy = 0
    let n = 0
    let lead = l[0]!
    for (const p of l) {
      const w = p.w ?? 1
      sx += p.x * w
      sy += p.y * w
      n += w
      if ((p.st.votes ?? 0) > (lead.st.votes ?? 0)) lead = p
    }
    clusters.push({ x: sx / n, y: sy / n, count: n, lead: lead.st, members: l })
  }
  return { singles, clusters }
}

/** A cluster is drawn as bracketed text: `[12]`, or `[1.2k]` from a thousand. */
export function clusterText(count: number): string {
  return count > 999 ? `[${Math.round(count / 100) / 10}k]` : `[${count}]`
}

export function truncateName(name: string, max = LABEL_MAX_CHARS): string {
  const t = name.trim().replace(/\s+/g, ' ') || '(unnamed)'
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0
}

export interface LabelCand<T = undefined> {
  x: number
  y: number
  text: string
  /** Half the width of the glyph cell, so the label clears it. */
  r: number
  tag?: T
  /** The Station the label names, so a click on the label can select it. */
  ref?: string
}

export interface PlacedLabel<T = undefined> {
  text: string
  /** Left edge and vertical middle of the text. */
  x: number
  y: number
  box: Box
  tag?: T
  ref?: string
}

/**
 * Place labels in the given order (most important first). Each tries right, left, above, below of its
 * marker and is dropped when none fits without touching a taken box or leaving the canvas. Placed boxes
 * are appended to `taken`.
 */
export function placeLabels<T = undefined>(
  cands: LabelCand<T>[],
  charW: number,
  lineH: number,
  taken: Box[],
  w: number,
  h: number,
): PlacedLabel<T>[] {
  const out: PlacedLabel<T>[] = []
  for (const c of cands) {
    const tw = c.text.length * charW
    const gap = c.r + 4
    const spots: [number, number][] = [
      [c.x + gap, c.y],
      [c.x - gap - tw, c.y],
      [c.x - tw / 2, c.y - gap - lineH / 2],
      [c.x - tw / 2, c.y + gap + lineH / 2],
    ]
    for (const [x, y] of spots) {
      const box: Box = { x0: x - 2, y0: y - lineH / 2, x1: x + tw + 2, y1: y + lineH / 2 }
      if (box.x0 < 0 || box.y0 < 0 || box.x1 > w || box.y1 > h) continue
      if (taken.some((t) => overlaps(box, t))) continue
      taken.push(box)
      out.push({ text: c.text, x, y, box, tag: c.tag, ref: c.ref })
      break
    }
  }
  return out
}
