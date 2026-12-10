// Rain: glyph rain, one drop per column, driven by the band under that column: louder bands fall faster and longer.
// CPU-capped: at most MAX_GLYPHS fillText calls per frame, half of that when the canvas is over its draw budget.
import { defineViz } from './types'

const CHARSET = '01234567890abcdef:;+*=<>/\\|'
/** Hard cap on glyphs drawn per frame. fillText is the cost here. */
const MAX_GLYPHS = 520
const MAX_TAIL = 9
/** Columns beyond this share the same drop pattern (every n-th column carries a drop). */
const MAX_DROPS = 110

interface State {
  cols: number
  rows: number
  stride: number
  drops: number
  /** Head position in rows (can be above 0 while waiting), speed in rows per second, tail length in rows. */
  head: Float32Array
  speed: Float32Array
  tail: Uint8Array
  gen: number
}

function glyph(col: number, row: number, tick: number): string {
  const h = ((col * 73856093) ^ (row * 19349663) ^ (tick * 83492791)) >>> 0
  const i = h % CHARSET.length
  return CHARSET[i]
}

export default defineViz<State>({
  id: 'rain',
  label: 'rain',
  description: 'Glyph rain: each column falls with the band above it, louder is faster and longer.',
  needs: 'mono',
  order: 140,
  init: () => ({ cols: 0, rows: 0, stride: 1, drops: 0, head: new Float32Array(0), speed: new Float32Array(0), tail: new Uint8Array(0), gen: -1 }),
  render(frame, ctx) {
    const s = ctx.state
    const { g, grid, font } = ctx
    const { cols, rows, cw, ch, ox, oy } = grid
    if (s.cols !== cols || s.rows !== rows || s.gen !== ctx.gen) {
      s.cols = cols
      s.rows = rows
      s.gen = ctx.gen
      s.stride = Math.max(1, Math.ceil(cols / MAX_DROPS))
      s.drops = Math.ceil(cols / s.stride)
      s.head = new Float32Array(s.drops)
      s.speed = new Float32Array(s.drops)
      s.tail = new Uint8Array(s.drops)
      ctx.rng.seed(11)
      for (let i = 0; i < s.drops; i++) s.head[i] = -ctx.rng.next() * rows * 1.5
    }
    const maxGlyphs = ctx.lite ? MAX_GLYPHS >> 1 : MAX_GLYPHS
    const tick = Math.floor(frame.now / 160)
    const tailCap = ctx.lite ? 5 : MAX_TAIL
    const bandMax = frame.bandCount - 1

    // Advance every drop.
    for (let i = 0; i < s.drops; i++) {
      const level = frame.bands[Math.min(bandMax, Math.floor(((i * s.stride) / cols) * bandMax))]
      if (level > 0.05) {
        s.speed[i] = 5 + level * 26
        s.tail[i] = 2 + Math.round(level * (tailCap - 2))
      }
      s.head[i] += s.speed[i] * frame.dt
      if (s.head[i] - s.tail[i] > rows) {
        // Respawn above the top: at once for a loud band, after a pause for a quiet one.
        s.head[i] = level > 0.05 ? -ctx.rng.next() * 4 : -(rows * 0.3 + ctx.rng.next() * rows)
        s.speed[i] = level > 0.05 ? 5 + level * 26 : 0
      }
    }

    g.font = font
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    let drawn = 0
    // Draw by depth in the tail, brightest first would overpaint; go from the dimmest tail cell to the head.
    const tones = [frame.pal.border, frame.pal.muted, frame.pal.accent2, frame.pal.fg]
    for (let depth = tailCap; depth >= 0; depth--) {
      const tone = depth === 0 ? 3 : depth <= 2 ? 2 : depth <= 5 ? 1 : 0
      g.fillStyle = tones[tone]
      for (let i = 0; i < s.drops; i++) {
        if (depth > s.tail[i]) continue
        const row = Math.floor(s.head[i]) - depth
        if (row < 0 || row >= rows) continue
        if (drawn >= maxGlyphs) break
        drawn++
        const col = i * s.stride
        g.fillText(glyph(col, row, depth === 0 ? tick : 0), ox + col * cw + cw / 2, oy + row * ch + ch / 2)
      }
    }
    g.textAlign = 'start'
    g.textBaseline = 'alphabetic'
  },
})
