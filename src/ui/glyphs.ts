// Transport glyphs that stay text on every system. iOS draws ⏮ ⏭ (and sometimes ▶) as colour emoji: its monospace fonts have no
// text form of them. The text-style selector U+FE0E asks for the plain glyph, and prev/next are built from ◀ ▶, which the
// monospace fonts carry.
const TEXT = '︎'

export const GLYPH = {
  play: `▶${TEXT}`,
  pause: '❚❚',
  prev: `|◀${TEXT}`,
  next: `▶${TEXT}|`,
} as const

/** A Favorite Station: ★ saved, ☆ not. */
export const favGlyph = (on: boolean): string => (on ? '★' : '☆')

/** A liked song (Song log): ♥ liked, ♡ not. */
export const likeGlyph = (on: boolean): string => (on ? '♥' : '♡')
