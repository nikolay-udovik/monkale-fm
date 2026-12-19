// Themes: the registry (src/themes/*.theme.ts) turned into Palettes, applied to :root and the `palette` signal (spec §18, §19).
// `border` is derived from the other tokens unless a Theme sets it. `glow` is kept for the Palette shape; nothing draws a glow.
import { effect } from '@preact/signals'
import type { Palette, ThemeId } from '../core/types'
import { palette, settings, setStatus } from '../core/store'
import { DEFAULT_THEME_ID, THEMES as THEME_DEFS, THEME_IDS as REGISTRY_IDS, canonicalThemeId, getTheme, hasTheme } from '../themes'
import { derivePalette, onAccent } from '../themes/palette'

export { hexToRgb, rgbToHex, mix, contrast, onAccent, derivePalette } from '../themes/palette'

/** Every registered Theme id, in picker order. */
export const THEME_IDS: readonly ThemeId[] = REGISTRY_IDS

/** The Palette of every registered Theme. */
export const THEMES: Record<ThemeId, Palette> = Object.fromEntries(THEME_DEFS.map((t) => [t.id, derivePalette(t.tokens)]))

/** A Theme's display name (`Tokyo Night`), or its id when unknown. */
export function themeName(id: ThemeId): string {
  return THEME_DEFS.find((t) => t.id === id)?.name ?? id
}

/** Settings pickers: id, display name and Palette of every Theme, in picker order. */
export function listThemes(): { id: ThemeId; name: string; dark: boolean; palette: Palette }[] {
  return THEME_DEFS.map((t) => ({ id: t.id, name: t.name, dark: t.dark, palette: THEMES[t.id] }))
}

export const PALETTE_KEYS: readonly (keyof Palette)[] = [
  'bg',
  'surface',
  'fg',
  'muted',
  'accent',
  'accent2',
  'warn',
  'error',
  'border',
  'glow',
]

export function isThemeId(s: string): s is ThemeId {
  return hasTheme(s)
}

function metaThemeColor(): HTMLMetaElement {
  let m = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!m) {
    m = document.createElement('meta')
    m.name = 'theme-color'
    document.head.appendChild(m)
  }
  return m
}

/** Write the Theme's tokens to :root, the `palette` signal and <meta name="theme-color">. */
export function applyTheme(id: ThemeId): void {
  const def = getTheme(id)
  const p = THEMES[def.id] ?? THEMES[DEFAULT_THEME_ID]
  const root = document.documentElement
  for (const k of PALETTE_KEYS) root.style.setProperty(`--${k}`, p[k])
  root.style.setProperty('--on-accent', onAccent(p))
  root.dataset.theme = def.id
  root.style.colorScheme = def.dark ? 'dark' : 'light'
  palette.value = p
  metaThemeColor().content = p.bg
}

/** Keep the Theme in step with settings.theme. Returns the disposer. */
export function initTheme(): () => void {
  // Also runs after an import or a change from another tab, which can bring the old id back.
  return effect(() => {
    normaliseStoredTheme()
    applyTheme(settings.value.theme)
  })
}

export function setTheme(id: ThemeId): void {
  const next = canonicalThemeId(id)
  if (settings.value.theme !== next) settings.value = { ...settings.value, theme: next }
}

/** A stored alias (the old 'radiosh') becomes its registered id, so the settings list and the picker see the real one. An id that no longer exists (a removed Theme) becomes the default Theme. */
export function normaliseStoredTheme(): void {
  const id = canonicalThemeId(settings.value.theme)
  if (!hasTheme(id)) {
    if (settings.value.theme !== DEFAULT_THEME_ID) settings.value = { ...settings.value, theme: DEFAULT_THEME_ID }
  } else if (id !== settings.value.theme) settings.value = { ...settings.value, theme: id }
}

/** Index after stepping `dir` from `id`, wrapping. */
export function stepTheme(id: ThemeId, dir: 1 | -1): ThemeId {
  const i = THEME_IDS.indexOf(canonicalThemeId(id))
  return THEME_IDS[(i + dir + THEME_IDS.length) % THEME_IDS.length]
}

export function cycleTheme(dir: 1 | -1): void {
  const next = stepTheme(settings.value.theme, dir)
  setTheme(next)
  setStatus(`theme ${themeName(next)}`, 'ok')
}
