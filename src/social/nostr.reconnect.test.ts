import { describe, expect, it, vi } from 'vitest'

// A pool whose relays are unreachable until `h.up` is set (a machine asleep, then awake).
const h = vi.hoisted(() => ({ up: false, tried: [] as string[] }))
vi.mock('nostr-tools/pool', async () => {
  const { normalizeURL } = await import('nostr-tools/utils')
  return {
    SimplePool: class {
      maxWaitForConnection = 0
      onRelayConnectionFailure?: (u: string) => void
      onRelayConnectionSuccess?: (u: string) => void
      private ok = new Set<string>()
      async ensureRelay(u: string) {
        h.tried.push(u)
        if (!h.up) throw new Error('unreachable')
        this.ok.add(normalizeURL(u))
      }
      listConnectionStatus() {
        return new Map([...this.ok].map((u) => [u, true]))
      }
      destroy() {}
    },
  }
})

import { createNostrTransport } from './nostr'

const RELAYS = ['wss://a.example', 'wss://b.example', 'wss://c.example']

describe('relays after a sleep or a network drop', () => {
  it('when every relay has struck out, the next connect tries the whole list again (no stuck "relays 0/0")', async () => {
    h.up = false
    const t = createNostrTransport(() => RELAYS)
    await expect(t.connect()).rejects.toThrow() // two rounds: every relay fails twice
    expect(t.status()).toEqual({ connected: 0, total: 0 })
    h.tried = []
    h.up = true
    await t.connect()
    expect(h.tried.length).toBeGreaterThan(0)
    expect(t.status()).toEqual({ connected: 3, total: 3 })
  })

  it('resetFailures puts every relay back in the list', async () => {
    h.up = false
    const t = createNostrTransport(() => RELAYS)
    await expect(t.connect()).rejects.toThrow()
    expect(t.status().total).toBe(0)
    t.resetFailures!()
    expect(t.status().total).toBe(3)
  })
})
