// Refreshing Presence (Discover → Live): a manual refresh and the automatic ones close and re-open the subscription.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const subs: { closed: boolean }[] = []
  const fake = {
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(),
    publishPresence: vi.fn(async () => {}),
    publishRoom: vi.fn(async () => {}),
    status: vi.fn(() => ({ connected: 4, total: 6 })),
    subscribePresence: vi.fn(() => {
      const entry = { closed: false }
      subs.push(entry)
      return () => {
        entry.closed = true
      }
    }),
    subscribeRoom: vi.fn(() => () => {}),
  }
  return { fake, subs }
})

vi.mock('./nostr', () => ({ createNostrTransport: () => h.fake }))
vi.mock('../audio', () => ({ playStation: vi.fn(async () => {}) }))
vi.mock('../api', () => ({ stationsByUuid: vi.fn(async () => []) }))

import { DEFAULT_SETTINGS, settings, socialState } from '../core/store'
import { initAccount } from './account'
import { CONSENT_KEY, initSocial, presenceSyncedAt, refreshPresence, setSocialEnabled } from './engine'

const opened = () => h.fake.subscribePresence.mock.calls.length
const open = () => h.subs.filter((s) => !s.closed).length
let visibility: DocumentVisibilityState = 'visible'

beforeAll(async () => {
  vi.useFakeTimers()
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  localStorage.clear()
  localStorage.setItem(CONSENT_KEY, JSON.stringify({ v: 1, at: 1 }))
  settings.value = { ...DEFAULT_SETTINGS }
  initAccount()
  initSocial()
  await setSocialEnabled(true)
  await vi.advanceTimersByTimeAsync(10)
})
beforeEach(() => {
  visibility = 'visible'
  h.fake.status.mockReturnValue({ connected: 4, total: 6 })
  h.fake.connect.mockClear()
})
afterAll(async () => {
  await setSocialEnabled(false)
  await vi.advanceTimersByTimeAsync(7000)
  vi.useRealTimers()
})

describe('refreshPresence', () => {
  it('closes the Presence subscription and opens a new one, with one subscription open at a time', () => {
    const before = opened()
    const first = h.subs.filter((s) => !s.closed)[0]!
    expect(refreshPresence()).toBe(true)
    expect(opened()).toBe(before + 1)
    expect(first.closed).toBe(true)
    expect(open()).toBe(1)
  })

  it('stamps the time of the refresh and shows the real relay count', () => {
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
    refreshPresence()
    expect(presenceSyncedAt.value).toBe(Date.now())
    expect(socialState.value).toMatchObject({ connected: 4, total: 6 })
  })

  it('reconnects the relays that are down, then asks again', async () => {
    const before = opened()
    refreshPresence()
    expect(h.fake.connect).toHaveBeenCalledTimes(1) // 4 of 6 connected
    await vi.advanceTimersByTimeAsync(5)
    expect(opened()).toBe(before + 2) // once now, once the relays are back
    h.fake.status.mockReturnValue({ connected: 6, total: 6 })
    h.fake.connect.mockClear()
    refreshPresence()
    expect(h.fake.connect).not.toHaveBeenCalled()
  })
})

describe('automatic refresh', () => {
  it('every 2 minutes', async () => {
    h.fake.status.mockReturnValue({ connected: 6, total: 6 })
    const before = opened()
    await vi.advanceTimersByTimeAsync(2 * 60_000 + 10)
    expect(opened()).toBe(before + 1)
    await vi.advanceTimersByTimeAsync(2 * 60_000)
    expect(opened()).toBe(before + 2)
    expect(open()).toBe(1)
  })

  it('not while the tab is hidden', async () => {
    h.fake.status.mockReturnValue({ connected: 6, total: 6 })
    visibility = 'hidden'
    const before = opened()
    await vi.advanceTimersByTimeAsync(2 * 60_000 + 10)
    expect(opened()).toBe(before)
  })

  it('when the tab is shown again, not when it is hidden', () => {
    h.fake.status.mockReturnValue({ connected: 6, total: 6 })
    const before = opened()
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(opened()).toBe(before)
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(opened()).toBe(before + 1)
  })

  it('when the network is back', () => {
    h.fake.status.mockReturnValue({ connected: 6, total: 6 })
    const before = opened()
    window.dispatchEvent(new Event('online'))
    expect(opened()).toBe(before + 1)
  })

  it('does nothing once Social mode is off', async () => {
    await setSocialEnabled(false)
    await vi.advanceTimersByTimeAsync(7000)
    const before = opened()
    expect(refreshPresence()).toBe(false)
    window.dispatchEvent(new Event('online'))
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(opened()).toBe(before)
    expect(presenceSyncedAt.value).toBe(0)
  })
})
