// The three ways in to "I'm feeling lucky" (the [ ⚄ lucky ] button, the L key, :lucky [query]) and where it is listed.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { activeTab, lastQuery } from '../core/store'

const lucky = vi.hoisted(() => vi.fn(async (_q?: string) => null))
vi.mock('./lucky', async (orig) => ({ ...(await orig<object>()), feelLucky: lucky }))
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { SearchBar } from './SearchBar'
import { discoverTab } from './index'
import { dispatchKey } from '../ui/keymap'
import { executeCommand, resolveCommand } from '../ui/commands'
import { keyGuide } from '../ui/keyGuide'
import { KEY_SECTIONS } from '../ui/Help'
import { viewport } from '../ui/mobile'
import { discoverView, leaveSearching, setRegion } from './map/state'
import { luckyBusy } from './lucky'

const key = (k: string, extra: object = {}) => ({ key: k, ctrl: false, shift: k !== k.toLowerCase(), alt: false, meta: false, count: 1, ...extra })
const css = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8')

beforeEach(() => {
  lucky.mockClear()
  lastQuery.value = ''
  discoverView.value = 'search'
  leaveSearching()
  setRegion('list')
  viewport.value = { w: 1280, h: 800, coarse: false }
})
afterEach(() => {
  activeTab.value = 'library'
})

describe('the button', () => {
  let root: HTMLElement
  beforeEach(() => {
    root = document.createElement('div')
    document.body.appendChild(root)
  })
  afterEach(() => {
    render(null, root)
    root.remove()
  })
  const btn = () => root.querySelector('.dc-query__lucky') as HTMLButtonElement | null

  it('sits in the query bar, next to the clear button, with its key', () => {
    lastQuery.value = 'jazz'
    act(() => render(<SearchBar />, root))
    expect(btn()?.textContent).toBe('[ ⚄ lucky ]')
    expect(btn()?.dataset.key).toBe('L')
    const clear = root.querySelector('.dc-query__clear')!
    expect(clear.nextElementSibling).toBe(btn())
  })

  it('shows with an empty query too, when there is no clear button', () => {
    act(() => render(<SearchBar />, root))
    expect(root.querySelector('.dc-query__clear')).toBeNull()
    expect(btn()).not.toBeNull()
  })

  it('is on the phone and the tablet too', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    act(() => render(<SearchBar />, root))
    expect(btn()).not.toBeNull()
    viewport.value = { w: 900, h: 1200, coarse: true }
    act(() => render(<SearchBar />, root))
    expect(btn()).not.toBeNull()
  })

  it('has a touch-sized target on touch screens', () => {
    expect(css('ui/mobile.css')).toMatch(/html\.is-touch \.dc-query__lucky \{[^}]*min-height: 40px/)
  })

  it('runs a press on click', () => {
    act(() => render(<SearchBar />, root))
    act(() => btn()!.click())
    expect(lucky).toHaveBeenCalledTimes(1)
    expect(lucky).toHaveBeenCalledWith()
  })

  it('is disabled while a press runs', () => {
    act(() => render(<SearchBar />, root))
    act(() => void (luckyBusy.value = true))
    expect(btn()!.disabled).toBe(true)
    act(() => void (luckyBusy.value = false))
    expect(btn()!.disabled).toBe(false)
  })
})

describe('the key', () => {
  it('L on the Discover list runs it', () => {
    expect(discoverTab.onKey!(key('L'))).toBe(true)
    expect(lucky).toHaveBeenCalledTimes(1)
  })

  it('works on the map and in the Live view too', () => {
    setRegion('map')
    expect(discoverTab.onKey!(key('L'))).toBe(true)
    setRegion('list')
    discoverView.value = 'live'
    expect(discoverTab.onKey!(key('L'))).toBe(true)
    expect(lucky).toHaveBeenCalledTimes(2)
  })

  it('is typed text in the query input, not the key', () => {
    setRegion('query')
    expect(discoverTab.onKey!(key('L'))).toBe(false)
    expect(lucky).not.toHaveBeenCalled()
  })

  it('comes through the shell on the Discover page, and does nothing on the other pages', () => {
    activeTab.value = 'discover'
    expect(dispatchKey(key('L'))).toBe(true)
    expect(lucky).toHaveBeenCalledTimes(1)
    activeTab.value = 'library'
    expect(dispatchKey(key('L'))).toBe(false)
    expect(lucky).toHaveBeenCalledTimes(1)
  })

  it('lowercase l still pans the map: only Shift-L is lucky', () => {
    setRegion('map')
    expect(discoverTab.onKey!(key('l'))).toBe(true)
    expect(lucky).not.toHaveBeenCalled()
  })

  it('is in the key guide of every Discover pane that can use it, and in :help', () => {
    for (const focus of ['list', 'search', 'live', 'map'] as const) expect(keyGuide('discover', focus).some((g) => g.keys === 'L' && /lucky/.test(g.label)), focus).toBe(true)
    const rows = KEY_SECTIONS.find((s) => s.title === 'Keys · Discover')!.rows
    expect(rows.some(([keys, text]) => keys.includes('L') && /lucky/i.test(text))).toBe(true)
  })
})

describe('the command', () => {
  it(':lucky runs it, on Discover, with nothing added', async () => {
    activeTab.value = 'library'
    await executeCommand('lucky')
    expect(activeTab.value).toBe('discover')
    expect(lucky).toHaveBeenCalledWith('')
  })

  it(':lucky jazz narrows it', async () => {
    await executeCommand('lucky jazz')
    expect(lucky).toHaveBeenCalledWith('jazz')
    await executeCommand('lucky #jazz cc:DE')
    expect(lucky).toHaveBeenLastCalledWith('#jazz cc:DE')
  })

  it('is listed with its optional query', () => {
    const c = resolveCommand('lucky')!
    expect(c.usage).toBe(':lucky [query]')
    expect(c.group).toBe('Stations and search')
  })
})
