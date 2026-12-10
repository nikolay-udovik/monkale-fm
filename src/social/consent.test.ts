// M1, H2 and L8: Social mode never connects without a stored consent, on a shared gateway path, or inside a frame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const fake = {
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(),
    publishPresence: vi.fn(async () => {}),
    publishRoom: vi.fn(async () => {}),
    status: () => ({ connected: 4, total: 4 }),
    subscribePresence: vi.fn(() => () => {}),
    subscribeRoom: vi.fn(() => () => {}),
  }
  return { fake, create: vi.fn(() => fake) }
})

vi.mock('./nostr', () => ({ createNostrTransport: h.create }))
vi.mock('../audio', () => ({ playStation: vi.fn(async () => {}) }))
vi.mock('../api', () => ({ stationsByUuid: vi.fn(async () => []) }))

async function load() {
  vi.resetModules()
  const store = await import('../core/store')
  const engine = await import('./engine')
  const account = await import('./account')
  const origin = await import('../core/origin')
  return { store, engine, account, origin }
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  h.create.mockClear()
  h.fake.connect.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('M1: initSocial only connects when a stored consent exists', () => {
  it('socialEnabled set without consent (an import, a copied state) does not connect and is switched back off', async () => {
    const { store, engine, account } = await load()
    store.settings.value = { ...store.DEFAULT_SETTINGS, socialEnabled: true, relays: ['wss://evil.example'] }
    account.initAccount()
    engine.initSocial()
    await vi.advanceTimersByTimeAsync(2000)
    expect(h.create).not.toHaveBeenCalled()
    expect(h.fake.connect).not.toHaveBeenCalled()
    expect(store.settings.value.socialEnabled).toBe(false)
    expect(store.socialState.value.conn).toBe('off')
    expect(store.status.value?.text).toMatch(/without your consent/)
  })

  it('with a stored consent the same setting connects', async () => {
    const { store, engine, account } = await load()
    localStorage.setItem(engine.CONSENT_KEY, JSON.stringify({ v: 1, at: Date.now() }))
    store.settings.value = { ...store.DEFAULT_SETTINGS, socialEnabled: true }
    account.initAccount()
    engine.initSocial()
    await vi.advanceTimersByTimeAsync(50)
    expect(h.create).toHaveBeenCalledTimes(1)
    expect(h.fake.connect).toHaveBeenCalledTimes(1)
    expect(store.settings.value.socialEnabled).toBe(true)
  })

  it('a garbage consent record does not count', async () => {
    const { store, engine, account } = await load()
    localStorage.setItem(engine.CONSENT_KEY, JSON.stringify({ v: 1 }))
    expect(engine.hasConsent()).toBe(false)
    localStorage.setItem(engine.CONSENT_KEY, '"yes"')
    expect(engine.hasConsent()).toBe(false)
    store.settings.value = { ...store.DEFAULT_SETTINGS, socialEnabled: true }
    account.initAccount()
    engine.initSocial()
    await vi.advanceTimersByTimeAsync(50)
    expect(h.create).not.toHaveBeenCalled()
  })

  it('applying an imported backup (replace) cannot turn Social mode on', async () => {
    const { store } = await load()
    const data = await import('../data')
    const logic = await import('../data/logic')
    const text = JSON.stringify({ app: 'monkale-fm', favorites: [], settings: { socialEnabled: true, relays: ['wss://evil.example'], theme: 'amber' } })
    const p = logic.previewFromText('b.json', text, [])
    data.applyImport(p, 'replace')
    expect(store.settings.value.theme).toBe('amber')
    expect(store.settings.value.socialEnabled).toBe(false)
    expect(store.settings.value.relays).toEqual(store.DEFAULT_RELAYS)
    // the relay list is only taken with the explicit option, and then only valid ones
    const p2 = logic.previewFromText('b.json', JSON.stringify({ app: 'monkale-fm', settings: { relays: ['wss://mine.example', 'ws://plain.example'] } }), [])
    data.applyImport(p2, 'merge', { importRelays: true })
    expect(store.settings.value.relays).toEqual(['wss://mine.example'])
    expect(store.settings.value.socialEnabled).toBe(false)
  })
})

describe('H2: shared gateway path', () => {
  it('never connects, even with a stored consent, and the Account key is neither created nor loaded', async () => {
    const { store, engine, account, origin } = await load()
    origin.setSharedGatewayForTest({ kind: 'ipfs', id: 'bafyx', subdomainUrl: null })
    localStorage.setItem(engine.CONSENT_KEY, JSON.stringify({ v: 1, at: Date.now() }))
    localStorage.setItem(account.ACCOUNT_KEY, JSON.stringify({ sk: 'a'.repeat(64), createdAt: 1 }))
    store.settings.value = { ...store.DEFAULT_SETTINGS, socialEnabled: true }
    account.initAccount()
    expect(store.account.value).toBeNull()
    expect(() => account.getSigner()).toThrow()
    engine.initSocial()
    await vi.advanceTimersByTimeAsync(50)
    expect(h.create).not.toHaveBeenCalled()
    expect(store.settings.value.socialEnabled).toBe(false)
    await engine.setSocialEnabled(true)
    expect(store.settings.value.socialEnabled).toBe(false)
    expect(store.status.value?.text).toMatch(/shared gateway path/)
    expect(account.newPersona()).toBe(false)
    origin.setSharedGatewayForTest(undefined)
  })

  it('no Account key is written to storage when there was none', async () => {
    const { account, origin } = await load()
    origin.setSharedGatewayForTest({ kind: 'ipfs', id: 'bafyx', subdomainUrl: null })
    account.initAccount()
    expect(localStorage.getItem(account.ACCOUNT_KEY)).toBeNull()
    origin.setSharedGatewayForTest(undefined)
  })
})

describe('L8: framed', () => {
  it('refuses Social mode', async () => {
    const { store, engine } = await load()
    localStorage.setItem(engine.CONSENT_KEY, JSON.stringify({ v: 1, at: Date.now() }))
    const spy = vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window & typeof globalThis)
    expect(engine.socialBlockedReason()).toMatch(/frame/)
    await engine.setSocialEnabled(true)
    expect(store.settings.value.socialEnabled).toBe(false)
    spy.mockRestore()
    expect(engine.socialBlockedReason()).toBeNull()
  })
})
