// Pure text helpers: nicknames, Persona labels, and plain-text clean-up of untrusted content.

import { graphemeLength } from './emoji'
import { personaName } from './persona'
import { cleanText } from '../core/sanitize'

export const NICK_MAX = 24

export { cleanText }

/** Length in characters a Listener would count: grapheme clusters (a flag, a skin-toned hand or a family emoji is one), not UTF-16 units. */
export function charLength(s: string): number {
  return graphemeLength(s)
}

export function clipChars(s: string, max: number): string {
  const chars = [...s]
  return chars.length <= max ? s : chars.slice(0, max).join('').trimEnd()
}

/** A nickname: cleaned, 24 characters at most. Empty string when nothing is left. */
export function sanitizeNick(raw: string): string {
  return clipChars(cleanText(String(raw ?? '')), NICK_MAX)
}

/** The nickname once one is set, else the Persona name (`GlitchRonin`). The dim `#4abf` tag is shown beside it. */
export function personaLabel(pubkey: string, nick?: string): string {
  return (nick ? sanitizeNick(nick) : '') || personaName(pubkey)
}
