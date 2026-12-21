// The one sub-tab bar of every page, top-left above the content: `‹ [ Search ] [ ◉ Live 3 ] ›`. Reverse video for the
// active one, `[ … ]` for the others, counts inside. The `[` and `]` keys sit on the arrows (data-key: shown only while `?` is on). Spec §18, §27, §28.
import { useLayoutEffect, useRef } from 'preact/hooks'

export interface SubTabItem {
  id: string
  /** A symbol before the label (`★`): in a very narrow window the tab shows it alone, with its count. */
  glyph?: string
  label: string
  count?: number | string
  /** A short marker after the count, e.g. `new`. */
  badge?: string
  title?: string
}

/** Keep a button from taking DOM focus, so the keyboard stays with the page's own focus cycle. */
const noFocus = (e: MouseEvent) => e.preventDefault()

/** What follows a tab's label: its count and badge (`3 new`). Pure. */
const tailOf = (it: SubTabItem): string => [it.count != null && it.count !== '' ? String(it.count) : '', it.badge ?? ''].filter(Boolean).join(' ')

/** The text inside a tab's brackets: `◉ Live 3`. Pure. */
export function subTabText(it: SubTabItem): string {
  return [it.glyph ?? '', it.label, tailOf(it)].filter(Boolean).join(' ')
}

/**
 * Marks the bar `is-tight` while its tabs do not fit with their labels (a window beside another app, user 2026-12-21): the
 * tabs with a glyph then show it alone. Measured with the labels on, so the bar widens back to them.
 */
function useTight(sig: string) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      el.classList.remove('is-tight')
      el.classList.toggle('is-tight', el.scrollWidth > el.clientWidth + 1)
    }
    fit()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [sig])
  return ref
}

export function SubTabs(props: { items: readonly SubTabItem[]; active: string; onChange: (id: string) => void; label?: string }) {
  const ref = useTight(props.items.map(subTabText).join('|'))
  const n = props.items.length
  const at = Math.max(0, props.items.findIndex((it) => it.id === props.active))
  const step = (d: 1 | -1) => n > 1 && props.onChange(props.items[(at + d + n) % n].id)
  return (
    <div ref={ref} class="mr-subtabs" role="tablist" aria-label={props.label ?? 'Sub-tabs'}>
      <button class="mr-subtabs__edge" tabIndex={-1} onMouseDown={noFocus} onClick={() => step(-1)} data-key="[" title="previous tab" aria-label="previous tab">
        ‹
      </button>
      {props.items.map((it) => {
        const on = it.id === props.active
        return (
          <button
            key={it.id}
            role="tab"
            data-subtab={it.id}
            aria-selected={on}
            class={`mr-subtab${on ? ' is-on' : ''}`}
            tabIndex={-1}
            onMouseDown={noFocus}
            onClick={() => props.onChange(it.id)}
            title={it.title ?? (it.glyph ? it.label : undefined)}
            aria-label={it.glyph ? subTabText({ ...it, glyph: undefined }) : undefined}
          >
            {/* Touch layouts draw each tab as a bordered cell, so they hide the brackets (spans keep the text the same). */}
            <span class="mr-subtab__br" aria-hidden="true">
              [{' '}
            </span>
            {it.glyph ? (
              // Narrow (a window beside another app): the glyph and the count only, the label in the tooltip and aria-label.
              <>
                {it.glyph}
                <span class="mr-subtab__label"> {it.label}</span>
                {tailOf(it) && ` ${tailOf(it)}`}
              </>
            ) : (
              subTabText(it)
            )}
            <span class="mr-subtab__br" aria-hidden="true">
              {' '}]
            </span>
          </button>
        )
      })}
      <button class="mr-subtabs__edge" tabIndex={-1} onMouseDown={noFocus} onClick={() => step(1)} data-key="]" title="next tab" aria-label="next tab">
        ›
      </button>
    </div>
  )
}
