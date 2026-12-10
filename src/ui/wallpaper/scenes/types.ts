// The Scene contract: a procedural background picture, drawn pixel by pixel into a Raster. Scenes live in src/ui/wallpaper/scenes/.
import type { Raster } from '../raster'

/** The Theme colours a scene is built from. */
export interface SceneTokens {
  bg: string
  surface: string
  fg: string
  muted: string
  accent: string
  accent2: string
  warn: string
  error: string
  dark: boolean
}

export interface SceneOptions {
  /** Internal size in pixels. The layer scales it up, pixelated and cover-fit. */
  w: number
  h: number
  /** The same seed, size and tokens always give the same pixels. */
  seed: number
  tokens: SceneTokens
}

export interface SceneInstance {
  readonly w: number
  readonly h: number
  /** Whether time changes the picture (otherwise only frame(r, 0) is ever needed). */
  readonly animated: boolean
  /** Draw the whole picture at `t` seconds into `r`. t = 0 is the still frame. */
  frame(r: Raster, t: number): void
}

export interface SceneDef {
  id: string
  label: string
  create(opts: SceneOptions): SceneInstance
}

export function defineScene(def: SceneDef): SceneDef {
  return def
}
