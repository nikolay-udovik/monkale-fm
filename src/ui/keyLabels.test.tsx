// The key-label layer (spec §28): one way to declare a key (`data-key`), one badge style (kit.css), hidden unless `?` is on.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { App } from './App'
import { SubTabs } from './SubTabs'
import { Box, Btn, WinKey } from './kit'
import { keysShown } from './state'
import { toggleKeys } from './keymap'
import { viewport } from './mobile'

const SRC = join(process.cwd(), 'src') + '/'

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}
const files = walk(SRC).filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\.tsx?$/.test(f))
const css = readFileSync(join(SRC, 'ui/kit.css'), 'utf8')

let root: HTMLElement
afterEach(() => {
  if (root) {
    render(null, root)
    root.remove()
  }
  keysShown.value = false
  viewport.value = { w: 1280, h: 800, coarse: false }
})
const mount = (v: preact.VNode) => {
  root = document.createElement('div')
  document.body.appendChild(root)
  act(() => render(v, root))
}

describe('key labels: one declaration, one badge style', () => {
  it('labels are part of the design: window keys are muted brackets plus an accent letter; other keys a themed badge only under .keys-on', () => {
    expect(css).toMatch(/\[data-key\]::before \{ content: none; \}/)
    expect(css).not.toContain('data-key-always') // the attribute is gone: window keys are the <WinKey> component
    expect(css).toMatch(/\.keys-on \[data-key\]::before \{ content: attr\(data-key\)/)
    expect(css).toMatch(/\.mr-kbd, \.keys-on \[data-key\]::before \{[^}]*color: var\(--accent\); background: transparent; border: 1px solid var\(--border\)/) // themed badge, not reverse video
    expect(css).toMatch(/\.mr-kbd, \.keys-on \[data-key\]::before \{[^}]*font: inherit/) // monospace like the rest
    expect(css.match(/attr\(data-key\)/g)?.length).toBe(1) // only the `?` badge
    expect(css).toMatch(/\.mr-wk__b \{ color: var\(--muted\); \}/) // muted brackets
    expect(css).toMatch(/\.mr-wk__k \{ color: var\(--accent\);/) // accent key letter
    expect(css).not.toMatch(/\.mr-wk[^{]*\{[^}]*(background|border|outline)/) // no box, no reverse video
    expect(css).toMatch(/html\.is-touch \.mr-wk \{ display: none; \}/) // touch screens (phone, tablet): no labels
    expect(css).toMatch(/html\.is-touch \[data-key\]::before \{ content: none; \}/)
  })

  it('a control declares its key with data-key and renders no key text of its own', () => {
    mount(<Btn k="P">preset</Btn>)
    const b = root.querySelector('button')!
    expect(b.getAttribute('data-key')).toBe('P')
    expect(b.textContent).toBe('[ preset ]')
    act(() => render(<Btn>plain</Btn>, root))
    expect(root.querySelector('button')!.hasAttribute('data-key')).toBe(false)
  })

  it('WinKey renders `[s] ` with muted brackets and an accent letter; Box boxKey puts it before the title', () => {
    mount(
      <div>
        <WinKey k="s" />
        <Box title="Stations" boxKey="s">
          x
        </Box>
        <Box title="Plain">y</Box>
      </div>,
    )
    const wk = root.querySelector('.mr-wk')!
    expect(wk.textContent).toBe('[s] ')
    expect([...wk.children].map((c) => [c.className, c.textContent])).toEqual([['mr-wk__b', '['], ['mr-wk__k', 's'], ['mr-wk__b', ']']])
    const titles = [...root.querySelectorAll('.mr-box__title')].map((t) => t.textContent)
    expect(titles).toEqual(['[s] Stations', 'Plain'])
    expect(root.querySelectorAll('.mr-box__title .mr-wk').length).toBe(1)
    mount(<WinKey k="Tab" />)
    expect(root.textContent).toBe('[Tab] ')
  })

  it('the sub-tab arrows carry [ and ] as ?-only labels (data-key, never always on)', () => {
    mount(<SubTabs items={[{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]} active="a" onChange={() => {}} />)
    expect([...root.querySelectorAll('[data-key]')].map((e) => e.getAttribute('data-key'))).toEqual(['[', ']'])
    expect(root.querySelectorAll('[data-key-always], .mr-wk').length).toBe(0)
    expect(css).toMatch(/\.keys-on \[data-key\]::before \{ content: attr/)
    expect(css).toMatch(/\[data-key\]::before \{ content: none; \}/) // so without `?` nothing shows
  })

  it('window keys sit only on window titles and the few focus controls the spec names; no source uses data-key-always', () => {
    for (const f of files.filter((x) => x.endsWith('.tsx'))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/data-key-always/)
    const allowed = new Set(['N', 's', 'm', 'f', 'i', 'v', 'e', 'h', '/', 'Tab', '+', '-', '0', 'k', 'x', 'props.k', 'props.boxKey', 'r', '★']) // f: the Filters tab beside [m] Map on Discover
    for (const f of files.filter((x) => x.endsWith('.tsx'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/<WinKey k=(?:"([^"]+)"|\{([^}]+)\})/g)) expect(allowed.has(m[1] ?? m[2]!), `${f}: ${m[0]}`).toBe(true)
      for (const m of readFileSync(f, 'utf8').matchAll(/boxKey=(?:"([^"]+)")/g)) expect(allowed.has(m[1]!), `${f}: ${m[0]}`).toBe(true)
    }
  })

  it('the app root has keys-on only while the labels are on; the DOM is the same either way', () => {
    mount(<App />)
    const app = () => root.querySelector('.mr-app')!
    const keysOff = [...root.querySelectorAll('[data-key]')].map((e) => e.getAttribute('data-key'))
    expect(app().classList.contains('keys-on')).toBe(false)
    act(() => toggleKeys())
    expect(app().classList.contains('keys-on')).toBe(true)
    expect([...root.querySelectorAll('[data-key]')].map((e) => e.getAttribute('data-key'))).toEqual(keysOff)
    act(() => toggleKeys())
    expect(app().classList.contains('keys-on')).toBe(false)
  })

  it('phones: toggleKeys does nothing and the root never gets keys-on', () => {
    viewport.value = { w: 390, h: 800, coarse: true }
    mount(<App />)
    act(() => toggleKeys())
    expect(keysShown.value).toBe(false)
    expect(root.querySelector('.keys-on')).toBeNull()
  })

  it('no source draws a key inline: Kbd is only for the Help reference and the status-line key list', () => {
    const users = files.filter((f) => f.endsWith('.tsx') && /<Kbd[ >]|class="mr-kbd"/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(SRC.length))
    expect(users.sort()).toEqual(['ui/Help.tsx', 'ui/StatusLine.tsx', 'ui/kit.tsx']) // kit.tsx defines it
  })
})

describe('hint mode is gone (spec §28)', () => {
  it('has no hints module', () => {
    expect(existsSync(join(SRC, 'ui/hints'))).toBe(false)
    expect(files.some((f) => /\/hints\//.test(f))).toBe(false)
  })
  it('no source mentions data-hint, the hint overlay or openHints', () => {
    for (const f of files) {
      const t = readFileSync(f, 'utf8')
      expect(t, f).not.toMatch(/data-hint|mr-hint(badge|s)\b|openHints|hintItems|mr-hint-focus/)
    }
  })
  it('renders no data-hint attribute and no hint layer', () => {
    mount(<App />)
    expect(root.querySelector('[data-hint]')).toBeNull()
    expect(root.querySelector('.mr-hints')).toBeNull()
  })
})
