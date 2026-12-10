import type { Analyzer } from './analysis'
import type { Grid } from './cells'
import type { Rgb } from './color'

/** Palette with parsed colours, rebuilt when the Theme changes. `id` bumps on every rebuild. */
export interface Pal {
  id: number
  bg: string
  fg: string
  muted: string
  accent: string
  accent2: string
  warn: string
  error: string
  border: string
  rgb: { bg: Rgb; fg: Rgb; muted: Rgb; accent: Rgb; accent2: Rgb; warn: Rgb; error: Rgb; border: Rgb }
}

/** Everything a renderer needs for one frame. Reused object; do not keep references. Sizes in device px. */
export interface Frame {
  g: CanvasRenderingContext2D
  W: number
  H: number
  grid: Grid
  /** Gap between blocks and dots, device px (about 1 CSS px). */
  gap: number
  /** Device pixels per CSS pixel. */
  px: number
  pal: Pal
  a: Analyzer
  now: number
  dt: number
  /** Bumps when the palette or canvas size changes: renderers rebuild their caches. */
  gen: number
  mini: boolean
  /** The canvas runs over its draw-cost budget: renderers may draw less (fewer bars). */
  lite: boolean
  /** Beat flash 0..1. */
  pulse: number
}

export interface Renderer {
  draw(f: Frame): void
}
