import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signal } from '@preact/signals'
import { activeTab, status } from '../core/store'
import { viewport } from './mobile'
import { EXIT_MS, GUARDS, initBackNav, onBack, resetBackNavForTest } from './backNav'

const back = (state: unknown = null) => window.dispatchEvent(new PopStateEvent('popstate', { state }))
/** A tap: its end carries the user activation. */
const tap = () => window.dispatchEvent(new Event('pointerup'))

describe('the phone back button steps back inside the app', () => {
  let push: ReturnType<typeof vi.spyOn>
  let go: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    vi.useFakeTimers()
    viewport.value = { w: 390, h: 844, coarse: true }
    activeTab.value = 'discover'
    history.replaceState(null, '', location.pathname)
    push = vi.spyOn(history, 'pushState')
    go = vi.spyOn(history, 'go').mockImplementation(() => {})
    initBackNav()
  })
  afterEach(() => {
    resetBackNavForTest()
    push.mockRestore()
    go.mockRestore()
    vi.useRealTimers()
  })

  it('adds no history entry at boot (Chrome would skip the page on back), only after a tap or a key', () => {
    expect(push).not.toHaveBeenCalled()
    tap()
    expect(push).toHaveBeenCalledTimes(GUARDS)
    tap()
    expect(push).toHaveBeenCalledTimes(GUARDS) // already topped up
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(push).toHaveBeenCalledTimes(GUARDS)
  })

  it('never inside a back: the guards come back with the next tap', () => {
    const sheet = signal(true)
    onBack({ open: () => sheet.value, close: () => (sheet.value = false) })
    tap()
    push.mockClear()
    back()
    expect(sheet.value).toBe(false)
    expect(push).not.toHaveBeenCalled()
    tap()
    expect(push).toHaveBeenCalledTimes(1) // one used, one put back
  })

  it('several backs in a row, with no tap between: each closes the next thing (a sheet, then the pane under it)', () => {
    const sheet = signal(true)
    const pane = signal(true)
    onBack({ open: () => sheet.value, close: () => (sheet.value = false) })
    onBack({ open: () => pane.value, close: () => (pane.value = false) })
    tap()
    back()
    expect([sheet.value, pane.value]).toEqual([false, true])
    back()
    expect(pane.value).toBe(false)
  })

  it('with nothing open, returns to the page before, page by page', () => {
    activeTab.value = 'station'
    activeTab.value = 'settings'
    tap()
    back()
    expect(activeTab.value).toBe('station')
    back()
    expect(activeTab.value).toBe('discover')
  })

  it('on the first page: says so and drops the guards left, so the next back really closes the app', () => {
    tap()
    back()
    expect(status.value?.text).toMatch(/back again/)
    expect(go).toHaveBeenCalledWith(-(GUARDS - 1))
    back() // our own history.go: not a back
    push.mockClear()
    tap()
    expect(push).not.toHaveBeenCalled() // no new guard while the app is about to close
    back() // the Listener's second back: the app closes, nothing is taken
    expect(activeTab.value).toBe('discover')
    vi.advanceTimersByTime(EXIT_MS)
    tap()
    expect(push).toHaveBeenCalledTimes(GUARDS) // stayed: guarded again after the next tap
  })

  it('a #link opening is not a back', () => {
    const open = signal(true)
    onBack({ open: () => open.value, close: () => (open.value = false) })
    tap()
    history.replaceState(null, '', '#station=abc')
    back()
    expect(open.value).toBe(true)
    history.replaceState(null, '', location.pathname)
  })
})

describe('desktop', () => {
  it('keeps the browser back as it is', () => {
    viewport.value = { w: 1280, h: 800, coarse: false }
    const push = vi.spyOn(history, 'pushState')
    initBackNav()
    window.dispatchEvent(new Event('pointerup'))
    expect(push).not.toHaveBeenCalled()
    push.mockRestore()
    resetBackNavForTest()
  })
})
