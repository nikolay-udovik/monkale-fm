import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyUpdate, mayRegisterServiceWorker } from './pwa'

describe('mayRegisterServiceWorker', () => {
  it('skips Service Worker Gateways', () => {
    expect(mayRegisterServiceWorker('bafyabc.ipfs.inbrowser.link', null)).toBe(false)
    expect(mayRegisterServiceWorker('inbrowser.dev', null)).toBe(false)
  })
  it('skips when a foreign worker controls the page', () => {
    expect(mayRegisterServiceWorker('x.ipfs.dweb.link', 'https://x.ipfs.dweb.link/ipfs-sw-sw.js')).toBe(false)
  })
  it('allows normal gateways and our own worker', () => {
    expect(mayRegisterServiceWorker('bafyabc.ipfs.dweb.link', null)).toBe(true)
    expect(mayRegisterServiceWorker('radio.monkale.eth.limo', 'https://radio.monkale.eth.limo/sw.js')).toBe(true)
    expect(mayRegisterServiceWorker('bafyabc.ipfs.localhost', null)).toBe(true)
  })
})

describe('H2: no service worker on a shared gateway path', () => {
  it('skips /ipfs/ and /ipns/ paths on any host', () => {
    expect(mayRegisterServiceWorker('ipfs.io', null, '/ipfs/bafyabc/')).toBe(false)
    expect(mayRegisterServiceWorker('x.mypinata.cloud', null, '/ipfs/bafyabc/index.html')).toBe(false)
    expect(mayRegisterServiceWorker('127.0.0.1', null, '/ipns/k51abc/')).toBe(false)
  })
  it('still registers on a subdomain gateway or a plain host', () => {
    expect(mayRegisterServiceWorker('bafyabc.ipfs.dweb.link', null, '/')).toBe(true)
    expect(mayRegisterServiceWorker('127.0.0.1', null, '/')).toBe(true)
  })
})

describe('applyUpdate (:reload, "new Release ready")', () => {
  const realSw = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
  const realLoc = window.location
  afterEach(() => {
    if (realSw) Object.defineProperty(navigator, 'serviceWorker', realSw)
    else delete (navigator as { serviceWorker?: unknown }).serviceWorker
    Object.defineProperty(window, 'location', { configurable: true, value: realLoc })
    vi.useRealTimers()
  })
  function fake(waiting: { postMessage: (m: unknown) => void } | null) {
    const listeners: Record<string, () => void> = {}
    const sw = {
      getRegistration: async () => ({ waiting }),
      addEventListener: (t: string, f: () => void) => void (listeners[t] = f),
    }
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: sw })
    const reload = vi.fn()
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLoc, reload } })
    return { listeners, reload }
  }

  it('tells the waiting worker to take over, and reloads once it has (a plain reload keeps the old one)', async () => {
    const post = vi.fn()
    const { listeners, reload } = fake({ postMessage: post })
    await applyUpdate()
    expect(post).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(reload).not.toHaveBeenCalled()
    listeners.controllerchange!()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads anyway when the worker does not take over in time, and only once', async () => {
    vi.useFakeTimers()
    const { listeners, reload } = fake({ postMessage: () => {} })
    await applyUpdate()
    vi.advanceTimersByTime(3000)
    listeners.controllerchange!()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('no worker waiting: a plain reload', async () => {
    const { reload } = fake(null)
    await applyUpdate()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
