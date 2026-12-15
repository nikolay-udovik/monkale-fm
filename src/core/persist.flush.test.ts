// A change made just before the page goes away is saved: the 500 ms wait is cut short on pagehide and when the page is hidden.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { initPersistence, STATE_KEY } from './persist'
import { settings } from './store'

const storedTheme = () => (JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}') as { settings?: { theme?: string } }).settings?.theme

beforeAll(() => {
  vi.useFakeTimers()
  localStorage.clear()
  initPersistence()
})
afterAll(() => {
  vi.useRealTimers()
  localStorage.clear()
})

describe('settings survive closing the page right after a change', () => {
  it('waits 500 ms after a change, as before', () => {
    settings.value = { ...settings.value, theme: 'amber' }
    expect(storedTheme()).not.toBe('amber')
    vi.advanceTimersByTime(500)
    expect(storedTheme()).toBe('amber')
  })

  it('a Theme picked just before the window closes (pagehide) is written at once', () => {
    settings.value = { ...settings.value, theme: 'paper' }
    window.dispatchEvent(new Event('pagehide'))
    expect(storedTheme()).toBe('paper')
  })

  it('also when the page is hidden (a phone switching apps, a laptop lid)', () => {
    settings.value = { ...settings.value, theme: 'tokyo' }
    const vis = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState')
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(storedTheme()).toBe('tokyo')
    if (vis) Object.defineProperty(document, 'visibilityState', vis)
    else delete (document as { visibilityState?: unknown }).visibilityState
  })
})
