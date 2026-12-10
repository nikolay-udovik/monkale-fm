// The command palette (spec §29): `:` opens it, the text filters it, ↑/↓ and Tab move through it, Enter runs it.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { disclaimerOpen, helpOpen, mode, settings, DEFAULT_SETTINGS, status } from '../core/store'
import { App } from './App'
import { COMMANDS } from './commands'
import { initKeymap, openPrompt, toggleKeys } from './keymap'
import { PALETTE_ROWS, allPaletteCommands, argHint, needsArgument, paletteItems, paletteWindow } from './palette'
import { keysShown, paletteSel, promptText } from './state'
import { viewport } from './mobile'

vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

const names = (t: string) => paletteItems(t).map((c) => c.name)

describe('palette model', () => {
  it('lists every command with :help first', () => {
    const all = allPaletteCommands()
    expect(all[0]!.name).toBe('help')
    expect(all.length).toBe(COMMANDS.length)
    expect(new Set(all.map((c) => c.name)).size).toBe(COMMANDS.length)
    expect(names('')).toEqual(all.map((c) => c.name))
    for (const c of all) {
      expect(c.summary.length, c.name).toBeGreaterThan(5) // a one-line description each
      expect(c.usage.startsWith(`:${c.name}`), c.name).toBe(true)
    }
  })

  it('the §28 commands are there, and the key duplicates are not', () => {
    const n = names('')
    for (const w of ['theme', 'viz', 'vol', 'goto', 'nick', 'save', 'unsave', 'saved', 'export', 'import', 'newpersona', 'relay', 'social', 'vote', 'install', 'reload', 'about', 'help', 'mute']) expect(n, w).toContain(w)
    for (const w of ['play', 'pause', 'stop', 'next', 'prev', 'add', 'del', 'refresh', 'tab', 'facets', 'fps']) expect(n, w).not.toContain(w)
  })

  it('filters by prefix first, then substring, then (3+ letters) by description', () => {
    expect(names('th')[0]).toBe('theme')
    expect(names('vo')).toEqual(['vol', 'vote'])
    const sub = names('ave')
    expect(sub).toEqual(expect.arrayContaining(['save', 'unsave']))
    expect(names('q')[0]).toBe('q') // prefix before substring (eq, unsave …)
    expect(names('q').length).toBeGreaterThan(1)
    expect(names('backup')).toContain('import') // from the description
    expect(names('zzzz')).toEqual([])
    expect(names('THEME')).toEqual(['theme']) // case does not matter
  })

  it('an alias counts as a prefix, and a space narrows to that one command (its usage is the hint)', () => {
    expect(names('volu')).toEqual(['vol'])
    expect(names('theme ')).toEqual(['theme'])
    expect(names('theme matrix')).toEqual(['theme'])
    expect(names('nonsense arg')).toEqual([])
    expect(argHint(COMMANDS.find((c) => c.name === 'vol')!)).toBe('<0-100|+n|-n>')
    expect(needsArgument(COMMANDS.find((c) => c.name === 'vol')!)).toBe(true)
    expect(needsArgument(COMMANDS.find((c) => c.name === 'about')!)).toBe(false)
  })

  it('shows a window of rows that keeps the highlight in sight', () => {
    expect(paletteWindow(30, 0)).toEqual({ start: 0, count: PALETTE_ROWS })
    expect(paletteWindow(30, 29)).toEqual({ start: 30 - PALETTE_ROWS, count: PALETTE_ROWS })
    const w = paletteWindow(30, 15)
    expect(15).toBeGreaterThanOrEqual(w.start)
    expect(15).toBeLessThan(w.start + w.count)
    expect(paletteWindow(3, 1)).toEqual({ start: 0, count: 3 })
    expect(paletteWindow(0, 0)).toEqual({ start: 0, count: 0 })
  })
})

describe('palette in the shell', () => {
  let root: HTMLElement
  beforeAll(() => {
    initKeymap()
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    mode.value = 'normal'
    promptText.value = ''
    helpOpen.value = false
    disclaimerOpen.value = false
    keysShown.value = false
    status.value = null
    settings.value = { ...DEFAULT_SETTINGS }
    viewport.value = { w: 1280, h: 800, coarse: false }
  })
  const mount = () => {
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<App />, root))
  }
  const press = (key: string, init: KeyboardEventInit = {}) =>
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })))
  const type = (s: string) => [...s].forEach((c) => press(c))
  const rows = () => [...root.querySelectorAll('.mr-pal')] as HTMLElement[]
  const rowNames = () => rows().map((r) => r.querySelector('.mr-pal__name')!.textContent)
  const sel = () => root.querySelector('.mr-pal.is-sel .mr-pal__name')?.textContent

  it('`:` opens it with every command listed, :help first and highlighted, each with a description', () => {
    mount()
    expect(root.querySelector('.mr-palette')).toBeNull()
    press(':', { shiftKey: true })
    expect(mode.value).toBe('command')
    expect(root.querySelector('.mr-palette')).not.toBeNull()
    expect(rowNames()[0]).toBe(':help')
    expect(sel()).toBe(':help')
    expect(rows().length).toBe(PALETTE_ROWS) // a window; the rest scroll
    for (const r of rows()) expect(r.querySelector('.mr-pal__sum')!.textContent!.length).toBeGreaterThan(5)
    expect(root.querySelector('.mr-palette__foot')!.textContent).toContain(`1/${COMMANDS.length}`)
    press('Escape')
    expect(root.querySelector('.mr-palette')).toBeNull()
  })

  it('the list is filtered live as you type, prefix before substring, and shows the argument hint', () => {
    mount()
    press(':', { shiftKey: true })
    type('vo')
    expect(rowNames()).toEqual([':vol', ':vote'])
    expect(root.querySelector('.mr-pal__arg')!.textContent).toBe('<0-100|+n|-n>')
    press('Backspace')
    press('Backspace')
    expect(rowNames()[0]).toBe(':help')
    type('zzz')
    expect(rows().length).toBe(0)
    expect(root.querySelector('.mr-palette__none')).not.toBeNull()
  })

  it('↑/↓ move the highlight (wrapping), Tab takes it into the line, a typed change resets it', () => {
    mount()
    press(':', { shiftKey: true })
    type('s')
    const first = rowNames()
    expect(first.length).toBeGreaterThan(3)
    press('ArrowDown')
    expect(sel()).toBe(first[1])
    press('ArrowUp')
    press('ArrowUp')
    expect(sel()).toBe(first[first.length - 1]) // wraps; the window follows
    press('ArrowDown')
    press('Tab')
    expect(promptText.value).toBe(`${first[0]!.slice(1)} `)
    expect(paletteSel.value).toBe(0)
    expect(rowNames()).toEqual([first[0]]) // the line has a name and a space: only that command, with its usage
  })

  it('Enter runs the highlighted command: `:help` opens the reference', () => {
    mount()
    press(':', { shiftKey: true })
    press('Enter')
    expect(helpOpen.value).toBe(true)
    expect(mode.value).toBe('normal')
  })

  it('Enter on a typed name runs it, and on a partial word runs the highlighted match', () => {
    mount()
    press(':', { shiftKey: true })
    type('abo')
    expect(sel()).toBe(':about')
    press('Enter')
    expect(disclaimerOpen.value).toBe(true)
    act(() => void (disclaimerOpen.value = false))
    press(':', { shiftKey: true })
    type('about')
    press('Enter')
    expect(disclaimerOpen.value).toBe(true)
  })

  it('a command that needs a value waits for it; the line then runs as typed', () => {
    mount()
    press(':', { shiftKey: true })
    type('the')
    press('Enter')
    expect(mode.value).toBe('command')
    expect(promptText.value).toBe('theme ')
    type('matrix')
    press('Enter')
    expect(settings.value.theme).toBe('matrix')
    expect(mode.value).toBe('normal')
  })

  it('↓ then Enter runs a neighbour, not the typed word', () => {
    mount()
    press(':', { shiftKey: true })
    press('ArrowDown')
    expect(sel()).toBe(rowNames()[1])
    press('ArrowUp')
    press('Enter')
    expect(helpOpen.value).toBe(true)
  })

  it('clicking a row runs it', () => {
    mount()
    press(':', { shiftKey: true })
    type('abo')
    act(() => void (rows()[0] as HTMLButtonElement).click())
    expect(disclaimerOpen.value).toBe(true)
    expect(mode.value).toBe('normal')
  })

  it('history stays reachable: Ctrl-p walks it, and ↑/↓ do once the line is a single command', () => {
    mount()
    press(':', { shiftKey: true })
    type('theme magenta')
    press('Enter')
    press(':', { shiftKey: true })
    press('p', { ctrlKey: true })
    expect(promptText.value).toBe('theme magenta')
    press('Escape')
    press(':', { shiftKey: true })
    type('theme ')
    press('ArrowUp') // one row: walks the history
    expect(promptText.value).toBe('theme magenta')
  })

  it('the status line always shows clickable `[?] keys` and `[:] commands`; the second opens the palette, the first the labels', () => {
    mount()
    const btns = [...root.querySelectorAll('.mr-status__right button')] as HTMLButtonElement[]
    const keysBtn = btns.find((b) => b.textContent === '? keys')!
    const cmdBtn = btns.find((b) => b.textContent === ': commands')!
    expect(keysBtn.querySelector('kbd.mr-kbd')!.textContent).toBe('?') // the badge draws the brackets
    expect(cmdBtn.querySelector('kbd.mr-kbd')!.textContent).toBe(':')
    act(() => cmdBtn.click())
    expect(mode.value).toBe('command')
    expect(root.querySelector('.mr-palette')).not.toBeNull()
    press('Escape')
    expect(root.querySelector('.mr-palette')).toBeNull()
    act(() => keysBtn.click())
    expect(keysShown.value).toBe(true)
    // still there with the labels on
    expect([...root.querySelectorAll('.mr-status__right button')].map((b) => b.textContent)).toEqual(expect.arrayContaining(['? keys', ': commands']))
  })

  it('has no palette on a phone (no status line, no keys), and `/` search mode has none either', () => {
    viewport.value = { w: 390, h: 800, coarse: true }
    mount()
    expect(root.querySelector('.mr-status')).toBeNull()
    act(() => openPrompt())
    act(() => void (mode.value = 'search'))
    expect(root.querySelector('.mr-palette')).toBeNull()
    toggleKeys()
  })
})
