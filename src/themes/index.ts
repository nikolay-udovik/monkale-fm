// Theme registry. Every `src/themes/<id>.theme.ts` is picked up here by import.meta.glob: there is no list to edit.
// Pickers, `:theme` completion and `t`/`T` cycling read THEMES / THEMES. See CONTRIBUTING.md.
import type { ThemeDef } from './types'

export { defineTheme, type ThemeDef, type ThemeTokens, type WallpaperDef } from './types'

const modules = import.meta.glob<{ default?: ThemeDef }>('./*.theme.ts', { eager: true })

/** One discovered file: its path (for error messages) and what it exported. Used by the contract test. */
export interface ThemeEntry {
  file: string
  def: ThemeDef
}

export const THEME_ENTRIES: ThemeEntry[] = []
/** Files that did not export a usable ThemeDef. The app skips them; the contract test fails on them. */
export const THEME_PROBLEMS: string[] = []

const seen = new Set<string>()
for (const [path, mod] of Object.entries(modules)) {
  const file = `src/themes/${path.replace('./', '')}`
  const def = mod.default
  if (!def || typeof def !== 'object' || typeof def.id !== 'string' || !def.tokens) {
    THEME_PROBLEMS.push(`${file}: needs \`export default defineTheme({ id, name, dark, tokens })\``)
    continue
  }
  if (seen.has(def.id)) {
    THEME_PROBLEMS.push(`${file}: duplicate Theme id '${def.id}'`)
    continue
  }
  seen.add(def.id)
  THEME_ENTRIES.push({ file, def })
}

THEME_ENTRIES.sort((a, b) => (a.def.order ?? 1e6) - (b.def.order ?? 1e6) || a.def.id.localeCompare(b.def.id))

/** Every registered Theme, in picker order. */
export const THEMES: readonly ThemeDef[] = THEME_ENTRIES.map((e) => e.def)
/** Ids in picker order. */
export const THEME_IDS: readonly string[] = THEMES.map((t) => t.id)
/** The Theme new Listeners get, and the fallback for an unknown or removed id. Seasonal: `winter` since 2026-12-10; set it back to 'magenta' to undo. Stored choices are never migrated. */
export const DEFAULT_THEME_ID = 'winter'

const byId = new Map(THEMES.map((t) => [t.id, t]))

/** Old Theme ids that now mean another Theme (a rename or a removal, spec §23). A stored setting or `:theme <old>` keeps working. */
export const THEME_ALIASES: Readonly<Record<string, string>> = {
  radiosh: 'magenta',
  classic: 'magenta',
  nord: 'tokyo',
  gruvbox: 'amber',
  'rose-pine': 'tokyo',
  scope: 'magenta', // cyber removed (user, 2026-12-10)
  phosphor: 'matrix',
}

/** The registered id for `id`: an alias resolves to its target, anything else comes back unchanged. */
export function canonicalThemeId(id: string): string {
  return THEME_ALIASES[id] ?? id
}

export function hasTheme(id: string): boolean {
  return byId.has(canonicalThemeId(id))
}

/** The Theme with this id (aliases resolve), or the default Theme when the id is unknown (an old setting, a removed file). */
export function getTheme(id: string): ThemeDef {
  return byId.get(canonicalThemeId(id)) ?? byId.get(DEFAULT_THEME_ID) ?? THEMES[0]
}
