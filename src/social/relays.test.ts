import { describe, expect, it } from 'vitest'
import { DEFAULT_RELAYS } from '../core/store'
import { pickRelays } from './relays'

describe('pickRelays', () => {
  it('takes the first four of the defaults', () => {
    expect(pickRelays(DEFAULT_RELAYS, new Map(), new Set())).toEqual(DEFAULT_RELAYS.slice(0, 4))
  })
  it('swaps in fallbacks for blocked or twice-failed relays', () => {
    const got = pickRelays(DEFAULT_RELAYS, new Map([[DEFAULT_RELAYS[1], 2]]), new Set([DEFAULT_RELAYS[0]]))
    expect(got).toEqual([DEFAULT_RELAYS[2], DEFAULT_RELAYS[3], DEFAULT_RELAYS[4], DEFAULT_RELAYS[5]])
  })
  it('keeps a relay that failed once, skips junk and duplicates', () => {
    expect(pickRelays(['https://x', 'wss://a', 'wss://a', 'wss://b'], new Map([['wss://a', 1]]), new Set())).toEqual(['wss://a', 'wss://b'])
  })
})

describe('L6: plaintext relays', () => {
  it('skips ws:// relays except on this machine', () => {
    expect(pickRelays(['ws://relay.example', 'wss://ok.example', 'ws://127.0.0.1:7777', 'ws://localhost:1'], new Map(), new Set())).toEqual(['wss://ok.example', 'ws://127.0.0.1:7777', 'ws://localhost:1'])
  })
})
