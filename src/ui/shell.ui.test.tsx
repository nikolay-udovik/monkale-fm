// Shell gates in the UI: no install prompt, no `:install`, no service worker; and the browser path unchanged.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ shell: null as Record<string, unknown> | null }))
vi.mock('../core/shell', () => ({
  get shell() {
    return h.shell
  },
  get isShell() {
    return h.shell !== null
  },
}))

import { installPrompt } from '../core/store'
import { currentInstallMode, installMode } from './install'
import { initPwa } from './pwa'

const SHELL = { platform: 'desktop', release: 'r10', updateHint: 'brew upgrade --cask monkale-fm' }

afterEach(() => {
  h.shell = null
  installPrompt.value = null
  vi.unstubAllEnvs()
})

describe('install mode', () => {
  it('a Shell counts as installed, whatever else is true', () => {
    expect(installMode({ shell: true, standalone: false, hasPrompt: true, ios: true })).toBe('standalone')
  })
  it('a browser is unchanged', () => {
    expect(installMode({ standalone: false, hasPrompt: true, ios: false })).toBe('prompt')
    expect(installMode({ shell: false, standalone: false, hasPrompt: false, ios: false })).toBe('manual')
  })
  it('current mode follows the Shell', () => {
    expect(currentInstallMode()).not.toBe('standalone')
    h.shell = SHELL
    expect(currentInstallMode()).toBe('standalone')
  })
})

describe('initPwa', () => {
  const register = vi.fn(() => Promise.resolve({ scope: '/', addEventListener() {}, waiting: null }))
  beforeEach(() => {
    register.mockClear()
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: null, addEventListener() {}, register } })
    globalThis.fetch = (async () => new Response('{}', { status: 404 })) as unknown as typeof fetch
  })
  afterEach(() => delete (navigator as { serviceWorker?: unknown }).serviceWorker)
  const prompt = () => {
    const e = new Event('beforeinstallprompt', { cancelable: true })
    window.dispatchEvent(e)
    return e
  }

  it('in a Shell: the install prompt is ignored (and left alone)', () => {
    h.shell = SHELL
    initPwa()
    const e = prompt()
    expect(installPrompt.value).toBeNull()
    expect(e.defaultPrevented).toBe(false)
  })
  it('in a Shell: no service worker is registered, even in a production build', () => {
    vi.stubEnv('PROD', true)
    h.shell = SHELL
    initPwa()
    expect(register).not.toHaveBeenCalled()
  })
  it('in a browser: the service worker is registered in a production build', () => {
    vi.stubEnv('PROD', true)
    initPwa()
    expect(register).toHaveBeenCalledWith('./sw.js')
  })
  it('in a browser: the install prompt is kept', () => {
    initPwa()
    const e = prompt()
    expect(installPrompt.value).toBe(e)
    expect(e.defaultPrevented).toBe(true)
  })
})

describe(':install', () => {
  async function load(stub?: object) {
    vi.resetModules()
    if (stub) h.shell = stub as Record<string, unknown>
    else h.shell = null
    return import('./commands')
  }
  it('is a command in a browser', async () => {
    const m = await load()
    expect(m.COMMANDS.some((c) => c.name === 'install')).toBe(true)
  })
  it('is not a command in a Shell', async () => {
    const m = await load(SHELL)
    expect(m.COMMANDS.some((c) => c.name === 'install')).toBe(false)
    expect(m.resolveCommand('install')).toBeUndefined()
  })
})
