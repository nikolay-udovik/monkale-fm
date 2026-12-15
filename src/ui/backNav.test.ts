import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signal } from '@preact/signals'
import { activeTab, status } from '../core/store'
import { viewport } from './mobile'
import { EXIT_MS, initBackNav, onBack, resetBackNavForTest } from './backNav'

const back = (state: unknown = null) => window.dispatchEvent(new PopStateEvent('popstate', { state }))

describe('the phone back button steps back inside the app', () => {
  let push: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    vi.useFakeTimers()
    viewport.value = { w: 390, h: 844, coarse: true }
    activeTab.value = 'discover'
    history.replaceState(null, '', location.pathname)
    push = vi.spyOn(history, 'pushState')
    initBackNav()
  })
  afterEach(() => {
    resetBackNavForTest()
    push.mockRestore()
    vi.useRealTimers()
  })

  it('puts a guard entry on top, so back does not leave the app', () => {
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('closes the topmost open thing first (a sheet before the pane under it), and puts the guard back', () => {
    const sheet = signal(true)
    const pane = signal(true)
    onBack({ open: () => sheet.value, close: () => (sheet.value = false) })
    onBack({ open: () => pane.value, close: () => (pane.value = false) })
    back()
    expect([sheet.value, pane.value]).toEqual([false, true])
    back()
    expect(pane.value).toBe(false)
    expect(push).toHaveBeenCalledTimes(3)
  })

  it('with nothing open, returns to the page before, page by page', () => {
    activeTab.value = 'station'
    activeTab.value = 'settings'
    back()
    expect(activeTab.value).toBe('station')
    back()
    expect(activeTab.value).toBe('discover')
  })

  it('on the first page: says so, and leaves the guard off for a moment so a second back closes the app', () => {
    back()
    expect(status.value?.text).toMatch(/back again/)
    expect(push).toHaveBeenCalledTimes(1) // no new guard: the next back leaves
    back() // the app is closing: nothing is taken
    expect(activeTab.value).toBe('discover')
    vi.advanceTimersByTime(EXIT_MS)
    expect(push).toHaveBeenCalledTimes(2) // stayed: the guard is back
  })

  it('a #link opening is not a back', () => {
    const open = signal(true)
    onBack({ open: () => open.value, close: () => (open.value = false) })
    history.replaceState(null, '', '#station=abc')
    back()
    expect(open.value).toBe(true)
    history.replaceState(null, '', location.pathname)
  })

  it('back onto a guard (from a later entry): the step is taken, no second guard', () => {
    const open = signal(true)
    onBack({ open: () => open.value, close: () => (open.value = false) })
    back({ mrBack: 1 })
    expect(open.value).toBe(false)
    expect(push).toHaveBeenCalledTimes(1)
  })
})

describe('desktop', () => {
  it('keeps the browser back as it is', () => {
    viewport.value = { w: 1280, h: 800, coarse: false }
    const push = vi.spyOn(history, 'pushState')
    initBackNav()
    expect(push).not.toHaveBeenCalled()
    push.mockRestore()
    resetBackNavForTest()
  })
})
