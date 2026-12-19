// Every persistent reverse-video selection (fg fill, bg text) re-maps the colour tokens for what it holds (kit.css), so a
// button or tag inside a selected row stays readable in every Theme. A new reverse-video style that is not in that list fails here.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(process.cwd(), 'src')
const walk = (d: string, out: string[] = []): string[] => {
  for (const n of readdirSync(d)) {
    const p = join(d, n)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.css')) out.push(p)
  }
  return out
}
const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

/** Selectors of rules (also inside @media) that paint fg as background with bg as text. */
function reverseVideoSelectors(css: string): string[] {
  const out: string[] = []
  for (const m of strip(css).matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const body = m[2]!
    if (!/background:\s*var\(--fg\)/.test(body) || !/(^|[^-])color:\s*var\(--bg\)/.test(body)) continue
    for (const part of m[1]!.split(',')) out.push(norm(part))
  }
  return out
}

describe('reverse video keeps its children readable', () => {
  const kit = strip(readFileSync(join(SRC, 'ui/kit.css'), 'utf8'))
  const rule = /([^{}]+)\{\s*--accent: var\(--bg\);[^}]*\}/.exec(kit)
  const listed = new Set((rule?.[1] ?? '').split(',').map(norm))

  it('kit.css maps accent, accent2, muted, warn, error and border to bg inside a selection', () => {
    expect(rule, 'the token rule is missing from kit.css').not.toBeNull()
    for (const t of ['accent', 'accent2', 'muted', 'warn', 'error', 'border']) expect(rule![0]).toContain(`--${t}: var(--bg)`)
  })

  it('text selected inside a selection stays readable: its own tokens, the page colours there (accent is bg there)', () => {
    expect(kit).toContain('::selection { background: var(--sel-bg); color: var(--sel-fg); }')
    expect(rule![0]).toContain('--sel-bg: var(--bg); --sel-fg: var(--fg);')
  })

  it('lists every persistent reverse-video selector in the app (hover, active and focus states aside)', () => {
    const missing: string[] = []
    for (const f of walk(SRC)) {
      for (const sel of reverseVideoSelectors(readFileSync(f, 'utf8'))) {
        if (/:hover|:active|:focus-visible/.test(sel)) continue
        if (!listed.has(sel)) missing.push(`${f.replace(SRC, 'src')}: ${sel}`)
      }
    }
    expect(missing, `add these to the reverse-video token rule in src/ui/kit.css:\n${missing.join('\n')}`).toEqual([])
  })
})
