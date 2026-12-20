// Shared console UI primitives. Owner: ui agent; module agents USE these (do not fork).
// Styling lives in kit.css and reads Theme CSS variables:
// --bg --surface --fg --muted --accent --accent2 --warn --error --border (--glow exists but nothing draws a glow)
import type { ComponentChildren, CSSProperties } from 'preact'
import type { AudioAccess } from '../core/types'
import './kit.css'

type Tone = 'muted' | 'accent' | 'accent2' | 'warn' | 'error' | 'ok'

/**
 * A window's focus key, in brackets before its title: `[s] STATIONS`. Muted brackets, the key letter in the accent colour,
 * no box and no reverse video (spec §29, revised twice). One component for every window title and focus key (`/`, `w`);
 * always visible on desktop, hidden on phones (touch only). Controls that are not windows declare `data-key` instead.
 */
export function WinKey(props: { k: string }) {
  return (
    <span class="mr-wk" data-winkey={props.k}>
      <span class="mr-wk__b">[</span>
      <span class="mr-wk__k">{props.k}</span>
      <span class="mr-wk__b">]</span>{' '}
    </span>
  )
}

/** A titled frame; the title sits on the top border like a lipgloss frame title. `boxKey` puts the window's focus key before it. */
export function Box(props: {
  title?: ComponentChildren
  /** The key that focuses this window, shown as `[key]` before the title. */
  boxKey?: string
  right?: ComponentChildren
  focused?: boolean
  class?: string
  style?: CSSProperties
  children?: ComponentChildren
}) {
  return (
    <section class={`mr-box${props.focused ? ' is-focused' : ''}${props.class ? ` ${props.class}` : ''}`} style={props.style}>
      {(props.title || props.right) && (
        <header class="mr-box__head">
          {props.title && (
            <span class="mr-box__title">
              {props.boxKey && <WinKey k={props.boxKey} />}
              {props.title}
            </span>
          )}
          {props.right && <span class="mr-box__right">{props.right}</span>}
        </header>
      )}
      <div class="mr-box__body">{props.children}</div>
    </section>
  )
}

/** Inline bracketed tag, e.g. [CORS]. */
export function Badge(props: { tone?: Tone; title?: string; children: ComponentChildren }) {
  return (
    <span class={`mr-badge tone-${props.tone ?? 'muted'}`} title={props.title}>
      [{props.children}]
    </span>
  )
}

/** What the Listener gets from the current stream: [EQ+VIZ] or [AUDIO ONLY], and [HTTP] in red when it is not encrypted. */
export function AccessBadge(props: { access: AudioAccess; url?: string }) {
  const http = !!props.url && /^http:/i.test(props.url) && (
    <Badge tone="error" title="plain http: your network can see which Station plays and its song titles (the Station offers no https)">
      HTTP
    </Badge>
  )
  switch (props.access) {
    case 'cors':
      return (
        <>
          <Badge tone="accent2" title="full access: EQ, Visualizers and Recording">
            EQ+VIZ
          </Badge>
          {http && <> {http}</>}
        </>
      )
    case 'opaque':
      return (
        <>
          <Badge tone="warn" title="plays, but EQ, Visualizers and Recording are unavailable for this Station">
            AUDIO ONLY
          </Badge>
          {http && <> {http}</>}
        </>
      )
    default:
      return null
  }
}

/**
 * A key badge as an element, `[Esc]`. Only for reference text (Help) and the status-line key list. A control declares its
 * own key with `data-key="w"` instead (spec §28): the badge then shows before its text while the key labels are on.
 */
export function Kbd(props: { children: ComponentChildren }) {
  return <kbd class="mr-kbd">{props.children}</kbd>
}

/** Text meter like ▮▮▮▯▯ for 0..1. */
export function Meter(props: { value: number; width?: number; tone?: Tone }) {
  const w = props.width ?? 8
  const n = Math.round(Math.max(0, Math.min(1, props.value)) * w)
  return (
    <span class={`mr-meter tone-${props.tone ?? 'accent'}`} aria-label={`${Math.round(props.value * 100)}%`}>
      {'▮'.repeat(n)}
      <span class="mr-meter__rest">{'▯'.repeat(w - n)}</span>
    </span>
  )
}

/** A focusable console button: [ label ]. */
export function Btn(props: {
  onClick?: () => void
  tone?: Tone
  disabled?: boolean
  title?: string
  /** The key that does the same (shown as a badge while the key labels are on). */
  k?: string
  children: ComponentChildren
}) {
  return (
    <button class={`mr-btn tone-${props.tone ?? 'accent'}`} onClick={props.onClick} disabled={props.disabled} title={props.title} data-key={props.k}>
      [ {props.children} ]
    </button>
  )
}

/** Centered modal over a dimmed backdrop. Esc handling is done by the keymap (closes the top modal). */
/** `close ✕` in a frame's top-right corner: Now playing, every closable modal, the Station's map. One look, one place. */
export function CloseX(props: { onClick: () => void; title?: string }) {
  return (
    <button class="mr-sheet__close" onClick={props.onClick} title={props.title ?? 'close (Esc)'}>
      close ✕
    </button>
  )
}

export function Modal(props: { title: ComponentChildren; onClose?: () => void; wide?: boolean; children: ComponentChildren }) {
  const close = props.onClose
  return (
    <div class="mr-modal" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && close?.()}>
      <Box title={props.title} right={close ? <CloseX onClick={close} /> : undefined} class={`mr-modal__box${props.wide ? ' is-wide' : ''}`} focused>
        {props.children}
      </Box>
    </div>
  )
}

/** Muted placeholder line for empty states. */
export function Empty(props: { children: ComponentChildren }) {
  return <div class="mr-empty">{props.children}</div>
}
