import { describe, expect, it } from 'vitest'
import { PALETTE_KEYS, THEME_IDS, THEMES, applyTheme, contrast, isThemeId, mix, normaliseStoredTheme, onAccent, setTheme, stepTheme } from './themes'
import { palette, settings } from '../core/store'
import { DEFAULT_THEME_ID, canonicalThemeId, getTheme, hasTheme } from '../themes'

const HEX = /^#[0-9a-f]{6}$/i

describe('themes', () => {
  it('lists the registry: magenta first, then the rest', () => {
    expect([...THEME_IDS].slice(0, 2)).toEqual(['magenta', 'amp'])
    for (const id of ['classic', 'nord', 'gruvbox', 'rose-pine', 'scope', 'phosphor']) expect(THEME_IDS).not.toContain(id)
    expect(THEME_IDS.length).toBeGreaterThanOrEqual(12)
    expect(Object.keys(THEMES).sort()).toEqual([...THEME_IDS].sort())
  })

  it('every Theme defines every token as a hex colour', () => {
    for (const id of THEME_IDS) {
      for (const k of PALETTE_KEYS) expect(THEMES[id][k], `${id}.${k}`).toMatch(HEX)
    }
  })

  it('keeps the research values', () => {
    expect(THEMES.magenta.accent).toBe('#e6007a')
    expect(THEMES.magenta.bg).toBe('#0d0208')
    expect(THEMES.matrix.accent).toMatch(HEX)
  })

  it('derives border and glow', () => {
    for (const id of THEME_IDS) {
      expect(THEMES[id].glow).toBe(THEMES[id].accent)
      expect(THEMES[id].border).not.toBe(THEMES[id].bg)
    }
  })

  it('draws a 1 px border that reads flat, without a glow', () => {
    for (const id of THEME_IDS) {
      expect(contrast(THEMES[id].border, THEMES[id].bg), id).toBeGreaterThan(1.6)
      expect(contrast(THEMES[id].border, THEMES[id].bg), id).toBeLessThan(contrast(THEMES[id].muted, THEMES[id].bg))
    }
  })

  it('fg and muted read on bg', () => {
    for (const id of THEME_IDS) {
      expect(contrast(THEMES[id].fg, THEMES[id].bg)).toBeGreaterThan(4.4)
      expect(contrast(THEMES[id].muted, THEMES[id].bg), id).toBeGreaterThan(2.9)
    }
  })

  it('picks a readable on-accent colour', () => {
    for (const id of THEME_IDS) expect(contrast(onAccent(THEMES[id]), THEMES[id].accent)).toBeGreaterThan(3)
  })

  it('mixes and steps', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
    const last = THEME_IDS[THEME_IDS.length - 1]
    expect(stepTheme(last, 1)).toBe('magenta')
    expect(stepTheme('magenta', -1)).toBe(last)
    expect(stepTheme('amp', 1)).toBe(THEME_IDS[2])
  })

  it('applyTheme writes CSS variables, palette and meta', () => {
    applyTheme('matrix')
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe(THEMES.matrix.accent)
    expect(palette.value).toEqual(THEMES.matrix)
    applyTheme('paper')
    expect(document.documentElement.style.colorScheme).toBe('light')
    applyTheme('no-such-theme')
    expect(document.documentElement.dataset.theme).toBe(DEFAULT_THEME_ID)
    applyTheme('matrix')
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(THEMES.matrix.bg)
  })

  it('maps the removed and renamed ids to the kept Themes (spec §23)', () => {
    const map = { radiosh: 'magenta', classic: 'magenta', nord: 'tokyo', gruvbox: 'amber', 'rose-pine': 'tokyo', scope: 'magenta', phosphor: 'matrix' }
    for (const [old, to] of Object.entries(map)) {
      expect(THEME_IDS).not.toContain(old)
      expect(canonicalThemeId(old)).toBe(to)
      expect(getTheme(old).id).toBe(to)
      expect(isThemeId(old)).toBe(true)
      applyTheme(old)
      expect(document.documentElement.dataset.theme).toBe(to)
      expect(document.documentElement.style.getPropertyValue('--accent')).toBe(THEMES[to].accent)
    }
    expect(stepTheme('radiosh', 1)).toBe(THEME_IDS[1])
  })

  it('normalises a stored removed Theme id to its replacement', () => {
    const before = settings.value
    settings.value = { ...before, theme: 'radiosh' }
    normaliseStoredTheme()
    expect(settings.value.theme).toBe('magenta')
    settings.value = { ...settings.value, theme: 'phosphor' }
    normaliseStoredTheme()
    expect(settings.value.theme).toBe('matrix')
    settings.value = { ...settings.value, theme: 'amp' }
    normaliseStoredTheme()
    expect(settings.value.theme).toBe('amp')
    setTheme('nord')
    expect(settings.value.theme).toBe('tokyo')
    settings.value = before
  })

  it("a stored removed Theme ('ambient', 'dracula', 'catppuccin', 'synthwave', 'cyber') falls back to the default Theme without errors", () => {
    const before = settings.value
    for (const gone of ['ambient', 'dracula', 'catppuccin', 'synthwave', 'cyber']) {
      expect(THEME_IDS).not.toContain(gone)
      expect(hasTheme(gone)).toBe(false)
      expect(getTheme(gone).id).toBe(DEFAULT_THEME_ID)
      settings.value = { ...before, theme: gone }
      expect(() => normaliseStoredTheme()).not.toThrow()
      expect(settings.value.theme).toBe(DEFAULT_THEME_ID)
      settings.value = { ...before, theme: gone }
      expect(() => applyTheme(settings.value.theme)).not.toThrow()
      expect(palette.value.bg).toBe(THEMES[DEFAULT_THEME_ID].bg)
    }
    settings.value = before
  })

  it('ships the four new wallpaper Themes, each with its own scene', () => {
    for (const [id, scene] of [['neon-alley', 'neon-alley'], ['vaporwave', 'vaporwave'], ['lofi', 'lofi-room'], ['natsu', 'natsu-summer']]) {
      expect(getTheme(id).wallpaper?.scene, id).toBe(scene)
    }
  })

  it('ships amp (a green LCD ramp: green, yellow, red) and sakura (a background picture)', () => {
    expect(THEME_IDS).toContain('amp')
    expect(THEME_IDS).toContain('sakura')
    expect(getTheme('sakura').wallpaper?.panelAlpha).toBeGreaterThan(0.7)
    expect(getTheme('amp').wallpaper).toBeUndefined() // a plain Theme: no background picture
    const t = getTheme('amp').tokens
    const hue = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
      return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI
    }
    expect(hue(t.accent2)).toBeGreaterThan(80) // green
    expect(hue(t.warn)).toBeGreaterThan(40)
    expect(hue(t.warn)).toBeLessThan(70) // yellow
    expect(Math.abs(hue(t.error))).toBeLessThan(20) // red
  })
})
