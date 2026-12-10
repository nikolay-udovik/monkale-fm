import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOAD_TIMEOUT_MS, clearGridCache, loadGrid, peekGrid } from './pixelload'

/** An Image that never loads by itself; the test fires onload or onerror. */
class FakeImage {
  static last: FakeImage | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  crossOrigin = ''
  referrerPolicy = ''
  decoding = ''
  naturalWidth = 0
  naturalHeight = 0
  src = ''
  constructor() {
    FakeImage.last = this
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('Image', FakeImage)
  clearGridCache()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('loadGrid fallbacks', () => {
  it('a blocked or failed load (CORS, CSP, network) resolves null at once, and is remembered', async () => {
    const p = loadGrid('https://blocked.example/a.png', 32)
    FakeImage.last!.onerror!()
    expect(await p).toBeNull()
    expect(peekGrid('https://blocked.example/a.png', 32)).toBeNull()
  })

  it('a load that never answers resolves null within 3 s, is not remembered, and can be tried again', async () => {
    expect(LOAD_TIMEOUT_MS).toBeLessThanOrEqual(3000)
    const url = 'https://hang.example/a.png'
    const p = loadGrid(url, 40)
    let settled = false
    void p.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await p).toBeNull()
    expect(peekGrid(url, 40)).toBeUndefined()
    const first = FakeImage.last
    void loadGrid(url, 40)
    expect(FakeImage.last).not.toBe(first) // a fresh attempt
  })

  it('an unreadable picture (zero size) resolves null', async () => {
    const p = loadGrid('https://zero.example/a.png', 64)
    FakeImage.last!.onload!()
    expect(await p).toBeNull()
  })

  it('caches per url and grid size', async () => {
    const url = 'https://sizes.example/a.png'
    const a = loadGrid(url, 32)
    FakeImage.last!.onerror!()
    await a
    expect(peekGrid(url, 32)).toBeNull()
    expect(peekGrid(url, 80)).toBeUndefined()
  })
})
