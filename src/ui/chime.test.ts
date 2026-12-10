import { afterEach, describe, expect, it, vi } from 'vitest'
import { CHIME_GAP_MS, playChime, resetChimeForTest } from './chime'

class FakeParam {
  value = 0
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime() {}
}
class FakeCtx {
  static made = 0
  state = 'running'
  currentTime = 0
  destination = {}
  constructor() {
    FakeCtx.made++
  }
  resume() {
    return Promise.resolve()
  }
  createOscillator() {
    return { type: '', frequency: new FakeParam(), connect: (n: unknown) => n, start: vi.fn(), stop: vi.fn() }
  }
  createGain() {
    return { gain: new FakeParam(), connect: (n: unknown) => n }
  }
}

describe('chime', () => {
  afterEach(() => {
    resetChimeForTest()
    vi.unstubAllGlobals()
  })
  it('plays once, then stays quiet inside the gap; one AudioContext, reused', () => {
    vi.stubGlobal('AudioContext', FakeCtx)
    FakeCtx.made = 0
    expect(playChime(1000)).toBe(true)
    expect(playChime(1000 + CHIME_GAP_MS - 1)).toBe(false)
    expect(playChime(1000 + CHIME_GAP_MS)).toBe(true)
    expect(FakeCtx.made).toBe(1)
  })
  it('no Web Audio: no sound, no throw', () => {
    vi.stubGlobal('AudioContext', undefined)
    expect(playChime(5000)).toBe(false)
  })
})
