// Text-cell grid math. All sizes are device pixels (integers) so edges stay crisp.
// Pure: the impure font measurement lives in painter.ts.

export interface Grid {
  cols: number
  rows: number
  /** Cell size, device px. */
  cw: number
  ch: number
  /** Offset that centres the grid inside the canvas, device px. */
  ox: number
  oy: number
}

/** Cell size in device px from a font's advance width and size. */
export function cellFromFont(
  advanceCss: number,
  fontPxCss: number,
  lineHeight: number,
  dpr: number,
): { cw: number; ch: number } {
  const lh = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 1.35
  return {
    cw: Math.max(2, Math.round(advanceCss * dpr)),
    ch: Math.max(4, Math.round(fontPxCss * lh * dpr)),
  }
}

/** Fit as many whole cells as possible, centred. Always at least 1x1. */
export function layoutGrid(wDev: number, hDev: number, cw: number, ch: number): Grid {
  const cols = Math.max(1, Math.floor(wDev / cw))
  const rows = Math.max(1, Math.floor(hDev / ch))
  return {
    cols,
    rows,
    cw,
    ch,
    ox: Math.max(0, Math.floor((wDev - cols * cw) / 2)),
    oy: Math.max(0, Math.floor((hDev - rows * ch) / 2)),
  }
}

/** Round to a multiple of `step`. */
export function snap(v: number, step: number): number {
  return Math.round(v / step) * step
}

/** Dot grid (2 x 4 dots per cell, like a braille glyph). */
export function dotDims(g: Grid): { dotCols: number; dotRows: number; dw: number; dh: number } {
  return { dotCols: g.cols * 2, dotRows: g.rows * 4, dw: g.cw / 2, dh: g.ch / 4 }
}

/** Device-px rect of one dot. `gap` is the dot separation. */
export function dotRect(g: Grid, gx: number, gy: number, gap: number): [number, number, number, number] {
  const { dw, dh } = dotDims(g)
  const x0 = Math.round(g.ox + gx * dw)
  const y0 = Math.round(g.oy + gy * dh)
  return [x0, y0, Math.max(1, Math.round(dw) - gap), Math.max(1, Math.round(dh) - gap)]
}

/** Height in device px of a segmented bar: whole cells plus a proportional top cell. */
export function barHeightPx(level: number, rows: number, ch: number): number {
  const l = level < 0 ? 0 : level > 1 ? 1 : level
  const segs = l * rows
  const full = Math.floor(segs)
  return full * ch + Math.round((segs - full) * ch)
}

/** How many whole segments a level lights. */
export function litSegments(level: number, rows: number): number {
  const l = level < 0 ? 0 : level > 1 ? 1 : level
  return Math.max(0, Math.ceil(l * rows - 1e-9))
}
