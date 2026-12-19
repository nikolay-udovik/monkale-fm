// The Theme contract. One file per Theme in src/themes/, named `<id>.theme.ts`, with a default export from defineTheme().
/** The colours a Theme sets. Use them like an ANSI palette (spec §18): fg on bg, muted for dim text, accents for meaning. */
export interface ThemeTokens {
  /** Page and canvas background. */
  bg: string
  /** Panels, inputs and the status line: a step away from bg. */
  surface: string
  /** Normal text. */
  fg: string
  /** Dim text (ANSI faint): hints, labels, units. */
  muted: string
  /** Primary accent: the playing item, focus, the one primary button. */
  accent: string
  /** Second accent: titles, live data, secondary highlights. */
  accent2: string
  /** Caution colour. */
  warn: string
  /** Error colour. */
  error: string
  /** 1 px box lines. Optional: derived from bg, accent and muted when absent. */
  border?: string
}

export interface ThemeDef {
  /** Lowercase letters, digits and `-`. Must equal the file name without `.theme.ts`. This is what `:theme <id>` takes. */
  id: string
  /** Display name for pickers (the Settings Theme rows): each word capitalized, like `Tokyo Night`. */
  name: string
  /** One line for pickers. Optional. */
  description?: string
  /** Who made this Theme. Use 'monkale-fm' for an original palette. */
  author?: string
  /** Where an adapted palette comes from (repo URL). Required when `author` is not 'monkale-fm'. */
  source?: string
  /** SPDX licence id of that source, e.g. 'MIT'. Required together with `source`. */
  license?: string
  /** true when bg is darker than fg. Drives the browser colour scheme hint and the contract tests. */
  dark: boolean
  /** Sort position in pickers and `t`/`T` cycling. Lower first; absent sorts last, then by id. */
  order?: number
  tokens: ThemeTokens
  /**
   * A Theme with a background picture (spec §22, the only translucency exception to §18). `scene` is the id of a procedural scene in
   * src/ui/wallpaper/scenes/. Panels use `surface` at `panelAlpha` (0.72 to 0.85) over the picture, so the contract test checks fg, muted
   * and accent against that blend over both black and white. `dim` is the default dim overlay, 0 to 0.8.
   */
  wallpaper?: WallpaperDef
}

export interface WallpaperDef {
  scene: string
  panelAlpha: number
  dim?: number
}

/** Identity helper: gives a Theme file type checking and completion. */
export function defineTheme(def: ThemeDef): ThemeDef {
  return def
}
