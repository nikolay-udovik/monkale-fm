// Contract for every Theme file in src/themes/. A failing message starts with the file to fix.
import { describe, expect, it } from 'vitest'
import { THEME_ENTRIES, THEME_PROBLEMS } from './index'
import { contrast, deriveBorder, luminance, mix, onAccent } from './palette'
import { SCENES } from '../ui/wallpaper/scenes'

const HEX = /^#[0-9a-f]{6}$/i
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const REQUIRED = ['bg', 'surface', 'fg', 'muted', 'accent', 'accent2', 'warn', 'error'] as const
/** Contrast ratios (WCAG). Dark and light Themes share them: contrast is symmetric. */
const MIN = { fg: 4.5, muted: 3.0, accent: 3.0, status: 3.0, onAccent: 3.0 }
const ORIGINAL = 'monkale-fm'

describe('Theme registry', () => {
  it('discovers every src/themes/*.theme.ts and every file exports a Theme', () => {
    expect(THEME_PROBLEMS, THEME_PROBLEMS.join('\n')).toEqual([])
    expect(THEME_ENTRIES.length).toBeGreaterThanOrEqual(12)
  })

  it('has unique ids', () => {
    const ids = THEME_ENTRIES.map((e) => e.def.id)
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i)
    expect(dup, `duplicate Theme ids: ${dup.join(', ')}`).toEqual([])
  })

  it('only Themes with a background picture set `wallpaper`: sakura does', () => {
    expect(THEME_ENTRIES.find((e) => e.def.id === 'sakura')?.def.wallpaper?.scene).toBe('sakura-dusk')
  })

  it('ships the Themes named in the spec', () => {
    const ids = THEME_ENTRIES.map((e) => e.def.id)
    for (const id of ['magenta', 'tokyo', 'matrix', 'amber', 'amp', 'sakura', 'paper', 'neon-alley', 'vaporwave', 'lofi', 'natsu']) {
      expect(ids, `missing Theme '${id}'`).toContain(id)
    }
  })
})

describe.each(THEME_ENTRIES.map((e) => [e.file, e] as const))('Theme %s', (file, { def }) => {
  const t = def.tokens
  const fail = (msg: string) => `${file}: ${msg}`

  it('has a valid id that matches the file name', () => {
    expect(def.id, fail('id must be lowercase letters, digits and "-"')).toMatch(ID)
    expect(file, fail(`file name must be ${def.id}.theme.ts`)).toBe(`src/themes/${def.id}.theme.ts`)
  })

  it('has a display name and a dark flag', () => {
    expect(typeof def.name === 'string' && def.name.trim().length > 0, fail('name is required')).toBe(true)
    expect(def.name, fail('name: capitalize each word, like Tokyo Night')).toMatch(/^[A-Z0-9][^ ]*( [A-Z0-9][^ ]*)*$/)
    expect(typeof def.dark, fail('dark must be true or false')).toBe('boolean')
  })

  it('has every token as #rrggbb', () => {
    for (const k of REQUIRED) expect(t[k], fail(`tokens.${k} must be a #rrggbb colour, got ${String(t[k])}`)).toMatch(HEX)
    if (t.border !== undefined) expect(t.border, fail(`tokens.border must be #rrggbb, got ${t.border}`)).toMatch(HEX)
    const extra = Object.keys(t).filter((k) => ![...REQUIRED, 'border'].includes(k))
    expect(extra, fail(`unknown tokens: ${extra.join(', ')}`)).toEqual([])
  })

  it('credits its source when it is not original', () => {
    if (def.author && def.author !== ORIGINAL) {
      expect(/^https:\/\//.test(def.source ?? ''), fail('source (repo URL) is required when author is not "monkale-fm"')).toBe(true)
      expect(/^[A-Za-z0-9.+-]+$/.test(def.license ?? ''), fail('license (SPDX id, e.g. "MIT") is required when author is not "monkale-fm"')).toBe(true)
    }
    if (def.source || def.license) expect(def.author, fail('author is required next to source/license')).toBeTruthy()
  })

  it('matches its dark flag', () => {
    const bgDarker = luminance(t.bg) < luminance(t.fg)
    expect(bgDarker, fail(def.dark ? 'dark: true needs a bg darker than fg' : 'dark: false needs a bg lighter than fg')).toBe(def.dark)
  })

  it('reads on bg: fg, muted, accents, status colours', () => {
    const c = (k: keyof typeof t) => contrast(t[k] as string, t.bg)
    expect(c('fg'), fail(`fg/bg contrast ${c('fg').toFixed(2)} is below ${MIN.fg}`)).toBeGreaterThanOrEqual(MIN.fg)
    expect(c('muted'), fail(`muted/bg contrast ${c('muted').toFixed(2)} is below ${MIN.muted}`)).toBeGreaterThanOrEqual(MIN.muted)
    expect(c('accent'), fail(`accent/bg contrast ${c('accent').toFixed(2)} is below ${MIN.accent}`)).toBeGreaterThanOrEqual(MIN.accent)
    for (const k of ['accent2', 'warn', 'error'] as const) {
      expect(c(k), fail(`${k}/bg contrast ${c(k).toFixed(2)} is below ${MIN.status}`)).toBeGreaterThanOrEqual(MIN.status)
    }
    expect(c('muted'), fail('muted must be dimmer than fg')).toBeLessThan(c('fg'))
  })

  it('keeps surface distinct from bg and border readable but quiet', () => {
    expect(t.surface.toLowerCase(), fail('surface must differ from bg')).not.toBe(t.bg.toLowerCase())
    const border = t.border ?? deriveBorder(t)
    const cb = contrast(border, t.bg)
    expect(cb, fail(`border/bg contrast ${cb.toFixed(2)} is below 1.6: box lines would vanish`)).toBeGreaterThan(1.6)
    expect(cb, fail('border must be quieter than muted')).toBeLessThan(contrast(t.muted, t.bg))
  })

  it('has a readable label colour on a solid accent button', () => {
    const c = contrast(onAccent(t), t.accent)
    expect(c, fail(`text on accent contrast ${c.toFixed(2)} is below ${MIN.onAccent}`)).toBeGreaterThanOrEqual(MIN.onAccent)
  })

  it('has a valid background picture setup when it has one (spec §22)', () => {
    const wp = def.wallpaper
    if (!wp) return
    expect(Object.keys(SCENES), fail(`wallpaper.scene '${wp.scene}' is not a scene in src/ui/wallpaper/scenes/`)).toContain(wp.scene)
    expect(wp.panelAlpha, fail('wallpaper.panelAlpha must be between 0.72 and 0.85')).toBeGreaterThanOrEqual(0.72)
    expect(wp.panelAlpha, fail('wallpaper.panelAlpha must be between 0.72 and 0.85')).toBeLessThanOrEqual(0.85)
    if (wp.dim !== undefined) {
      expect(wp.dim, fail('wallpaper.dim must be between 0 and 0.8')).toBeGreaterThanOrEqual(0)
      expect(wp.dim, fail('wallpaper.dim must be between 0 and 0.8')).toBeLessThanOrEqual(0.8)
    }
  })

  it('stays readable on its translucent panel over black and white pixels', () => {
    const wp = def.wallpaper
    if (!wp) return
    // A picture can be anything from black to white.
    const unders: ReadonlyArray<readonly [string, string]> = [['black', '#000000'], ['white', '#ffffff']]
    for (const [name, under] of unders) {
      // The panel is the surface colour at panelAlpha over the picture; a picture can be no darker than black or lighter than white.
      const panel = mix(under, t.surface, wp.panelAlpha)
      const c = (k: keyof typeof t) => contrast(t[k] as string, panel)
      expect(c('fg'), fail(`fg on the panel over ${name} has contrast ${c('fg').toFixed(2)}, below ${MIN.fg}`)).toBeGreaterThanOrEqual(MIN.fg)
      expect(c('muted'), fail(`muted on the panel over ${name} has contrast ${c('muted').toFixed(2)}, below ${MIN.muted}`)).toBeGreaterThanOrEqual(MIN.muted)
      expect(c('accent'), fail(`accent on the panel over ${name} has contrast ${c('accent').toFixed(2)}, below ${MIN.accent}`)).toBeGreaterThanOrEqual(MIN.accent)
      for (const k of ['accent2', 'warn', 'error'] as const) {
        expect(c(k), fail(`${k} on the panel over ${name} has contrast ${c(k).toFixed(2)}, below ${MIN.status}`)).toBeGreaterThanOrEqual(MIN.status)
      }
    }
  })
})
