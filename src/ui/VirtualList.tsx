// Windowed list: renders only the visible rows plus overscan. Fixed row height (see --row-h in app.css).
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { type Gap, isAtBottom, maxScrollTop, rowHeightAt, rowTop, rowsPerPage, scrollToRevealGap, indexAt, windowRangeGap } from './virtual'

export const ROW_H = 20
/** Rows from the end at which onNearEnd fires. */
export const NEAR_END = 40

export interface VirtualHandle {
  scrollByRows(n: number): void
  toTop(): void
  toEnd(): void
}

export function VirtualList(props: {
  count: number
  renderRow: (i: number) => ComponentChildren
  rowH?: number
  /** Keep this row in view whenever it changes. */
  reveal?: number | null
  /** One row is taller than the rest (the expanded, selected Station). */
  gap?: Gap
  /** Stick to the bottom as rows are added. */
  follow?: boolean
  onFollowChange?: (atBottom: boolean) => void
  onRowClick?: (i: number, e: MouseEvent) => void
  onRowDblClick?: (i: number, e: MouseEvent) => void
  onRows?: (visible: number) => void
  /** Called when the rendered window reaches the last NEAR_END rows (scrolling or the cursor got there): a list can load more. */
  onNearEnd?: () => void
  apiRef?: { current: VirtualHandle | null }
  class?: string
}) {
  const rowH = props.rowH ?? ROW_H
  const el = useRef<HTMLDivElement>(null)
  const [first, setFirst] = useState(0)
  const [vh, setVh] = useState(400)

  const gap = props.gap
  const w = windowRangeGap(rowTop(first, rowH, gap), vh, rowH, props.count, gap)

  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const measure = () => {
      setVh(node.clientHeight || 400) // 0 when not laid out (hidden, or no layout engine)
      props.onRows?.(rowsPerPage(node.clientHeight, rowH))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(node)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowH])

  useLayoutEffect(() => {
    const node = el.current
    if (!node || props.reveal == null || props.reveal < 0) return
    const st = scrollToRevealGap(node.scrollTop, node.clientHeight, rowH, props.reveal, gap)
    if (st !== node.scrollTop) node.scrollTop = st
  }, [props.reveal, rowH, vh, gap?.index, gap?.extra])

  // Only for a list longer than the margin: a short list (local filters kept few rows) does not chain page after page on mount.
  useEffect(() => {
    if (props.count >= NEAR_END && w.end >= props.count - NEAR_END) props.onNearEnd?.()
  }, [w.end, props.count])

  useLayoutEffect(() => {
    const node = el.current
    if (node && props.follow) node.scrollTop = maxScrollTop(node.clientHeight, rowH, props.count)
  }, [props.count, props.follow, rowH, vh])

  if (props.apiRef) {
    props.apiRef.current = {
      scrollByRows: (n) => {
        if (el.current) el.current.scrollTop += n * rowH
      },
      toTop: () => {
        if (el.current) el.current.scrollTop = 0
      },
      toEnd: () => {
        if (el.current) el.current.scrollTop = maxScrollTop(el.current.clientHeight, rowH, props.count)
      },
    }
  }

  const onScroll = () => {
    const node = el.current
    if (!node) return
    const f = indexAt(node.scrollTop, rowH, props.count, gap)
    if (f !== first) setFirst(f)
    props.onFollowChange?.(isAtBottom(node.scrollTop, node.clientHeight, rowH, props.count))
  }

  const hit = (e: MouseEvent): number | null => {
    const row = (e.target as HTMLElement).closest?.('[data-i]') as HTMLElement | null
    return row ? Number(row.dataset.i) : null
  }

  const rows: ComponentChildren[] = []
  for (let i = w.start; i < w.end; i++) {
    rows.push(
      <div class="mr-vl__row" key={i} data-i={i} style={{ height: `${rowHeightAt(i, rowH, gap)}px` }}>
        {props.renderRow(i)}
      </div>,
    )
  }

  return (
    <div
      ref={el}
      class={`mr-vl${props.class ? ` ${props.class}` : ''}`}
      onScroll={onScroll}
      onClick={(e) => {
        const i = hit(e)
        if (i != null) props.onRowClick?.(i, e)
      }}
      onDblClick={(e) => {
        const i = hit(e)
        if (i != null) props.onRowDblClick?.(i, e)
      }}
    >
      <div class="mr-vl__space" style={{ height: `${w.total}px` }}>
        <div class="mr-vl__rows" style={{ transform: `translateY(${w.offset}px)` }}>
          {rows}
        </div>
      </div>
    </div>
  )
}
