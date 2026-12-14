// No relay connected (a sleep, a network drop): the session keeps reconnecting, waiting longer after each failed round, and
// tries again at once, with every relay back in the list, when the network returns or the tab is shown again.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const fake = {
    connect: vi.fn(async (): Promise<void> => {
      throw new Error('no relay reachable')
    }),
    disconnect: vi.fn(),
    resetFailures: vi.fn(),
    publishPresence: vi.fn(async () => {}),
    publishRoom: vi.fn(async () => {}),
    status: vi.fn(() => ({ connected: 0, total: 0 })),
    subscribePresence: vi.fn(() => () => {}),
    subscribeRoom: vi.fn(() => () => {}),
  }
  return { fake }
})

vi.mock('./nostr', () => ({ createNostrTransport: () => h.fake }))
vi.mock('../audio', () => ({ playStation: vi.fn(async () => {}) }))
vi.mock('../api', () => ({ stationsByUuid: vi.fn(async () => []) }))

import { DEFAULT_SETTINGS, settings, socialState } from '../core/store'
import { initAccount } from './account'
import { CONSENT_KEY, initSocial, setSocialEnabled } from './engine'

beforeAll(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  localStorage.setItem(CONSENT_KEY, JSON.stringify({ v: 1, at: 1 }))
  settings.value = { ...DEFAULT_SETTINGS }
  initAccount()
  initSocial()
  await setSocialEnabled(true)
  await vi.advanceTimersByTimeAsync(10)
})
afterAll(async () => {
  await setSocialEnabled(false)
  await vi.advanceTimersByTimeAsync(7000)
  vi.useRealTimers()
})

describe('reconnecting with no relay connected', () => {
  it('retries forever, waiting longer after each failed round (15 s, then 30 s, 60 s, … up to 5 min)', async () => {
    expect(socialState.value.conn).toBe('error')
    h.fake.connect.mockClear()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(h.fake.connect).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(15_000) // the next round waits 30 s
    expect(h.fake.connect).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(h.fake.connect).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(45_000) // then 60 s
    expect(h.fake.connect).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(h.fake.connect).toHaveBeenCalledTimes(3)
    // capped: over an hour of failures it never waits more than 5 minutes
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    const n = h.fake.connect.mock.calls.length
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 15_000)
    expect(h.fake.connect.mock.calls.length).toBeGreaterThan(n)
  })

  it('back online: every relay back in the list and a try at once; once connected, no more tries', async () => {
    h.fake.connect.mockClear()
    h.fake.connect.mockImplementationOnce(async () => {
      h.fake.status.mockReturnValue({ connected: 4, total: 4 })
    })
    window.dispatchEvent(new Event('online'))
    expect(h.fake.resetFailures).toHaveBeenCalled()
    expect(h.fake.connect).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10)
    expect(socialState.value).toMatchObject({ conn: 'online', connected: 4 })
    h.fake.connect.mockClear()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(h.fake.connect).not.toHaveBeenCalled()
  })
})
