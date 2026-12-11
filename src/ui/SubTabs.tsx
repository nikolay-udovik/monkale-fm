// The one sub-tab bar of every page, top-left above the content: `‹ [ Search ] [ ◉ Live 3 ] ›`. Reverse video for the
// active one, `[ … ]` for the others, counts inside. The `[` and `]` keys sit on the arrows (data-key: shown only while `?` is on). Spec §18, §27, §28.

export interface SubTabItem {
  id: string
  label: string
  count?: number | string
  /** A short marker after the count, e.g. `new`. */
  badge?: string
  title?: string
}

/** Keep a button from taking DOM focus, so the keyboard stays with the page's own focus cycle. */
const noFocus = (e: MouseEvent) => e.preventDefault()

/** The text inside a tab's brackets: `◉ Live 3`. Pure. */
export function subTabText(it: SubTabItem): string {
  return [it.label, it.count != null && it.count !== '' ? String(it.count) : '', it.badge ?? ''].filter(Boolean).join(' ')
}

export function SubTabs(props: { items: readonly SubTabItem[]; active: string; onChange: (id: string) => void; label?: string }) {
  const n = props.items.length
  const at = Math.max(0, props.items.findIndex((it) => it.id === props.active))
  const step = (d: 1 | -1) => n > 1 && props.onChange(props.items[(at + d + n) % n].id)
  return (
    <div class="mr-subtabs" role="tablist" aria-label={props.label ?? 'Sub-tabs'}>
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
            title={it.title}
          >
            {/* Touch layouts draw each tab as a bordered cell, so they hide the brackets (spans keep the text the same). */}
            <span class="mr-subtab__br" aria-hidden="true">
              [{' '}
            </span>
            {subTabText(it)}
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
