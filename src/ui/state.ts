// UI-only session state shared by the keymap, commands and views.
import { signal } from '@preact/signals'
import type { TabId } from '../core/types'

/**
 * The key-label layer (spec §28). `?` toggles it, Esc hides it. While it is on, the shell sets `keys-on` on the app root and
 * every `data-key` control shows its key as a badge before its text. Desktop only: phones never turn it on.
 */
export const keysShown = signal(false)

/** Text typed after `:`. */
export const promptText = signal('')
/** The highlighted row of the command palette (the list above the prompt). Reset to 0 whenever the text changes. */
export const paletteSel = signal(0)
/** Completion candidates or an error shown beside the prompt. */
export const promptHint = signal('')
/**
 * Which pane of the Discover page has the keyboard. Optional shared state: the Discover page may use it
 * for its Tab cycle (list, map or the filter column, chat). The shell itself only resets it to 'list' on Esc.
 */
export const searchFocus = signal<'list' | 'map' | 'filters' | 'chat'>('list')
/** The row the filter column's cursor is on. */
export const facetCursor = signal(0)
/**
 * Bumped by `/`: the shell switches to Discover and increments this counter. Discover watches it
 * (`useEffect(..., [focusQuery.value])` or an effect) and focuses its query input when the value changes
 * from the one it saw last. A fresh mount should remember the current value without focusing.
 */
export const focusQuery = signal(0)
/** `:q` idle splash. */
export const splashOpen = signal(false)
/** Rows visible in the active list, kept for Ctrl-d / Ctrl-u. */
export const viewRows = { value: 20 }

/** Sections of the Settings page, in display order. */
export const SETTINGS_SECTIONS = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'social', label: 'Social' },
  { id: 'data', label: 'Data' },
  { id: 'log', label: 'Diagnostics (Log)' },
  { id: 'search', label: 'Search guide' },
  { id: 'about', label: 'About' },
] as const
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']

/** A stored or deep-linked section id (an old `audio`, a typo) read as a section: an unknown one falls back to Appearance. */
export function normalizeSettingsSection(id: unknown): SettingsSectionId {
  return SETTINGS_SECTIONS.find((s) => s.id === id)?.id ?? 'appearance'
}

/** The Settings section shown on the right. */
export const settingsSection = signal<SettingsSectionId>('appearance')
/** 'nav': j/k pick a section. 'section': the keys belong to the section (rows, Log). Esc goes back to 'nav'. */
export const settingsFocus = signal<'nav' | 'section'>('nav')

export interface TabMeta {
  id: TabId
  /** Header label. */
  label: string
  /** Long name, for `:tab <name>` and the pane title. */
  name: string
}

export const TAB_META: readonly TabMeta[] = [
  { id: 'discover', label: 'DISCOVER', name: 'Discover' },
  { id: 'station', label: 'NOW PLAYING', name: 'Now playing' },
  { id: 'library', label: 'LIBRARY', name: 'Library' },
  { id: 'settings', label: 'SETTINGS', name: 'Settings' },
]

/** Settings → Social: the "About Social mode" readme is open. */
export const aboutSocialOpen = signal(false)
/** Settings → Social: the "don't touch" part (relays, start over) is folded shut until opened (user, 2026-12-10). */
export const socialExpertOpen = signal(false)
/** Settings → Appearance: the "don't touch" part (Radio Browser server, custom API URL) is folded shut until opened. */
export const networkExpertOpen = signal(false)
/** Settings → Data: the danger zone (clear the song log, clear Recent, erase everything) is folded open. */
export const dataDangerOpen = signal(false)
