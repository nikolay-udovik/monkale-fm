// Scrollbars look like a terminal's (spec §18): thin, square, flat; one rule set in kit.css, no per-list overrides.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(process.cwd(), 'src')
const walk = (d: string, out: string[] = []): string[] => {
  for (const n of readdirSync(d)) {
    const p = join(d, n)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}
const kit = readFileSync(join(SRC, 'ui/kit.css'), 'utf8')

describe('scrollbars', () => {
  it('WebKit: 9 px, a bordered page-colour track, a square muted thumb that turns accent, no arrows', () => {
    expect(kit).toMatch(/::-webkit-scrollbar \{ width: 9px; height: 9px; \}/)
    expect(kit).toMatch(/::-webkit-scrollbar-track \{ background: var\(--sb-track, var\(--bg\)\); border-left: 1px solid var\(--border\); border-radius: 0; \}/)
    expect(kit).toMatch(/::-webkit-scrollbar-thumb \{ background: var\(--muted\); border-radius: 0;/)
    expect(kit).toMatch(/::-webkit-scrollbar-thumb:hover[^{]*\{ background: var\(--accent\); \}/)
    expect(kit).toMatch(/::-webkit-scrollbar-button \{ display: none;/)
    expect(kit).toMatch(/::-webkit-scrollbar-corner \{ background: var\(--bg\); \}/)
    expect(kit).not.toMatch(/scrollbar[^}]*(box-shadow: [^n]|border-radius: [1-9]|linear-gradient)/)
  })

  it('Firefox gets the standard properties, only where the pseudo-elements do not exist', () => {
    expect(kit).toMatch(/@supports not selector\(::-webkit-scrollbar\) \{\s*html:not\(\.is-touch\) \* \{ scrollbar-width: thin; scrollbar-color: var\(--muted\) var\(--bg\); \}/)
  })

  it('touch screens keep the native overlay bars, and the wallpaper Themes use their translucent panel colour', () => {
    for (const l of kit.split('\n').filter((l) => l.includes('::-webkit-scrollbar') && !l.startsWith('@supports'))) expect(l, l).toContain('html:not(.is-touch)')
    expect(kit).toMatch(/html\.has-wallpaper \{ --sb-track: var\(--panel\); \}/)
  })

  it('no list sets its own thin or coloured scrollbar any more', () => {
    for (const f of walk(SRC).filter((x) => x.endsWith('.css') && !x.endsWith('kit.css'))) {
      const t = readFileSync(f, 'utf8')
      expect(t, f).not.toMatch(/scrollbar-color|scrollbar-width: thin/)
    }
  })
})
