// Pure window math for the virtualised lists.

export interface VWindow {
  /** First rendered row. */
  start: number
  /** One past the last rendered row. */
  end: number
  /** Pixel offset of the first rendered row. */
  offset: number
  /** Full scroll height. */
  total: number
}

export function windowRange(
  scrollTop: number,
  viewportH: number,
  rowH: number,
  count: number,
  overscan = 6,
): VWindow {
  const total = count * rowH
  if (count <= 0 || rowH <= 0) return { start: 0, end: 0, offset: 0, total: 0 }
  const first = Math.floor(Math.max(0, scrollTop) / rowH)
  const last = Math.ceil((Math.max(0, scrollTop) + Math.max(0, viewportH)) / rowH)
  const start = Math.max(0, Math.min(count - 1, first - overscan))
  const end = Math.max(start, Math.min(count, last + overscan))
  return { start, end, offset: start * rowH, total }
}

/** New scrollTop that makes row `index` fully visible with the least movement. */
export function scrollToReveal(scrollTop: number, viewportH: number, rowH: number, index: number): number {
  const top = index * rowH
  const bottom = top + rowH
  if (top < scrollTop) return top
  if (bottom > scrollTop + viewportH) return Math.max(0, bottom - viewportH)
  return scrollTop
}

/** Whole rows that fit in the viewport (at least 1). */
export function rowsPerPage(viewportH: number, rowH: number): number {
  return Math.max(1, Math.floor(viewportH / rowH))
}

export function maxScrollTop(viewportH: number, rowH: number, count: number): number {
  return Math.max(0, count * rowH - viewportH)
}

export function isAtBottom(scrollTop: number, viewportH: number, rowH: number, count: number, slack = 4): boolean {
  return scrollTop >= maxScrollTop(viewportH, rowH, count) - slack
}

export function clampIndex(i: number, count: number): number {
  return count <= 0 ? 0 : Math.max(0, Math.min(count - 1, i))
}

// ---------- one expanded row (the selected Station shows its details in place) ----------

/** One row is `extra` px taller than the others; rows below it move down by that much. */
export interface Gap {
  index: number
  extra: number
}

const hasGap = (g?: Gap): g is Gap => !!g && g.index >= 0 && g.extra > 0

export function rowTop(i: number, rowH: number, gap?: Gap): number {
  return i * rowH + (hasGap(gap) && i > gap.index ? gap.extra : 0)
}

export function rowHeightAt(i: number, rowH: number, gap?: Gap): number {
  return rowH + (hasGap(gap) && i === gap.index ? gap.extra : 0)
}

export function totalHeight(rowH: number, count: number, gap?: Gap): number {
  return count * rowH + (hasGap(gap) && gap.index < count ? gap.extra : 0)
}

/** The row that contains pixel `y` (clamped to the list). */
export function indexAt(y: number, rowH: number, count: number, gap?: Gap): number {
  if (count <= 0 || rowH <= 0) return 0
  const yy = Math.max(0, y)
  let i: number
  if (!hasGap(gap) || yy < gap.index * rowH + rowH + gap.extra) i = Math.floor(yy / rowH)
  else i = Math.floor((yy - gap.extra) / rowH)
  if (hasGap(gap) && i > gap.index && yy < rowTop(i, rowH, gap)) i = gap.index
  return Math.max(0, Math.min(count - 1, i))
}

/** windowRange with one expanded row. Without a gap it is the same as windowRange. */
export function windowRangeGap(scrollTop: number, viewportH: number, rowH: number, count: number, gap?: Gap, overscan = 6): VWindow {
  if (!hasGap(gap)) return windowRange(scrollTop, viewportH, rowH, count, overscan)
  if (count <= 0 || rowH <= 0) return { start: 0, end: 0, offset: 0, total: 0 }
  const first = indexAt(scrollTop, rowH, count, gap)
  const last = indexAt(scrollTop + viewportH, rowH, count, gap) + 1
  const start = Math.max(0, Math.min(count - 1, first - overscan))
  const end = Math.max(start, Math.min(count, last + overscan))
  return { start, end, offset: rowTop(start, rowH, gap), total: totalHeight(rowH, count, gap) }
}

/** scrollToReveal with one expanded row: the revealed row counts with its own height. */
export function scrollToRevealGap(scrollTop: number, viewportH: number, rowH: number, index: number, gap?: Gap): number {
  const top = rowTop(index, rowH, gap)
  const bottom = top + rowHeightAt(index, rowH, gap)
  if (top < scrollTop) return top
  if (bottom > scrollTop + viewportH) return Math.max(0, bottom - viewportH)
  return scrollTop
}
