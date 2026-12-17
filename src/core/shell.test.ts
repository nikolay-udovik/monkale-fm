import { afterEach, describe, expect, it, vi } from 'vitest'

/** The module reads the global once at import, so each case imports a fresh copy. */
async function load(stub?: unknown) {
  vi.resetModules()
  if (stub === undefined) delete (window as { monkaleShell?: unknown }).monkaleShell
  else (window as { monkaleShell?: unknown }).monkaleShell = stub
  return import('./shell')
}

afterEach(() => delete (window as { monkaleShell?: unknown }).monkaleShell)

describe('the native Shell flag', () => {
  it('is null in a browser', async () => {
    const m = await load()
    expect(m.shell).toBeNull()
    expect(m.isShell).toBe(false)
  })
  it('is the object the Shell defined', async () => {
    const stub = { platform: 'desktop', release: 'r642', updateHint: 'brew upgrade --cask monkale-fm' }
    const m = await load(stub)
    expect(m.shell).toBe(stub)
    expect(m.isShell).toBe(true)
  })
  it('ignores something that is not a Shell', async () => {
    expect((await load('x')).shell).toBeNull()
    expect((await load({ platform: 'ios', release: 'r1', updateHint: '' })).isShell).toBe(false)
  })
})
