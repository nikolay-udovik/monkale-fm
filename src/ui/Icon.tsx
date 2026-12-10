// Inline "icons" are monospace glyphs, never SVG (spec §18: one font, one grid). `size` is accepted for call-site
// compatibility and ignored: a glyph is always the base size.
const GLYPH: Record<string, string> = {
  play: '▶',
  pause: '❚❚',
  next: '▶▶',
  prev: '◀◀',
  rec: '●',
  stop: '■',
  plus: '+',
  minus: '-',
  reset: '0',
  close: '×',
  chevronUp: '▴',
  chevronDown: '▾',
  expand: '⛶',
  heart: '♥',
}

export function Icon(props: { name: string; size?: number; class?: string; filled?: boolean }) {
  return (
    <span class={`mr-icon${props.class ? ` ${props.class}` : ''}`} aria-hidden="true">
      {GLYPH[props.name] ?? '·'}
    </span>
  )
}
