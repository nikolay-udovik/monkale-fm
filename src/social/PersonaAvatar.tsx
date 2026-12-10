// Persona avatar and name pieces. Leaf module (no engine imports) so the header, Settings and Social can share it.
import { Component } from 'preact'
import { displayFlag, flagEmoji } from '../core/flags'
import { personaSprite, personaTag, SPRITE_SIZE } from './persona'

interface AvatarProps {
  pubkey: string
  /** Pixel size of the square tile. */
  size?: number
}

const PAD = 1
const VIEW = SPRITE_SIZE + PAD * 2

/** Crisp inline SVG: a dark square tile and one rect per lit cell. Re-renders only when its props change. */
export class PersonaAvatar extends Component<AvatarProps> {
  shouldComponentUpdate(next: AvatarProps): boolean {
    const p = this.props
    return next.pubkey !== p.pubkey || next.size !== p.size
  }

  render({ pubkey, size = 18 }: AvatarProps) {
    const s = personaSprite(pubkey)
    const rects = []
    for (let y = 0; y < SPRITE_SIZE; y++) {
      for (let x = 0; x < SPRITE_SIZE; x++) {
        if (s.cells[y][x]) rects.push(<rect key={y * SPRITE_SIZE + x} x={x + PAD} y={y + PAD} width="1" height="1" fill={y === s.eyeRow ? s.colors[1] : s.colors[0]} />)
      }
    }
    return (
      <span class="mr-pa" style={{ width: size, height: size, '--pa': s.colors[0] }} aria-hidden="true">
        <svg width={size} height={size} viewBox={`0 0 ${VIEW} ${VIEW}`} shape-rendering="crispEdges" focusable="false">
          <rect width={VIEW} height={VIEW} style={{ fill: 'var(--bg)' }} />
          {rects}
        </svg>
      </span>
    )
  }
}

/** The dim `#4abf` suffix. */
export function PersonaTag(props: { pubkey: string }) {
  return <span class="mr-ptag">#{personaTag(props.pubkey)}</span>
}

/** A Listener's country flag; the pirate flag when they share none (see `displayFlag`). */
export function CcFlag(props: { cc?: string | null }) {
  const label = flagEmoji(props.cc) ? (props.cc ?? undefined) : 'no country'
  return (
    <span class="mr-flag c-flag" title={label} aria-label={label}>
      {displayFlag(props.cc)}
    </span>
  )
}

/** The Persona in one inline run: avatar, name, the dim `#tag`, then the country flag (the pirate flag when none). */
export function Who(props: { pubkey: string; label: string; size?: number; cc?: string | null }) {
  return (
    <span class="mr-who">
      <PersonaAvatar pubkey={props.pubkey} size={props.size} />
      <span class="mr-who__name">{props.label}</span>
      <PersonaTag pubkey={props.pubkey} />
      <CcFlag cc={props.cc} />
    </span>
  )
}
