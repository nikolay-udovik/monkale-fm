import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, account, settings } from '../core/store'
import { sanitizeSettings } from '../core/sanitize'
import { ACCOUNT_KEY, getSigner, initAccount, newPersona, personaOfAccount, setNick } from './account'
import { personaName } from './persona'

beforeEach(() => {
  localStorage.clear()
  account.value = null
})

describe('Account', () => {
  it('is created on first visit and kept', () => {
    initAccount()
    const a = account.value!
    expect(a.label).toBe(personaName(a.pubkey))
    expect(a).not.toHaveProperty('kind')
    const stored = JSON.parse(localStorage.getItem(ACCOUNT_KEY)!)
    expect(stored.sk).toMatch(/^[0-9a-f]{64}$/)
    expect(typeof stored.createdAt).toBe('number')
    initAccount()
    expect(account.value!.pubkey).toBe(a.pubkey)
  })

  it('keeps the historic storage key so existing Personas survive', () => {
    expect(ACCOUNT_KEY).toBe('mr:v1:guest')
    const sk = 'ab'.repeat(32)
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ sk, nick: 'old', createdAt: 1 }))
    initAccount()
    expect(account.value!.label).toBe('old')
    expect(getSigner().sk).toHaveLength(32)
  })

  it('recreates a corrupt record', () => {
    localStorage.setItem(ACCOUNT_KEY, '{"sk":"nope"}')
    initAccount()
    expect(JSON.parse(localStorage.getItem(ACCOUNT_KEY)!).sk).toMatch(/^[0-9a-f]{64}$/)
  })

  it('takes a sanitised nickname and shows the nick in place of the persona name', () => {
    initAccount()
    setNick('  bo\u0000b  ')
    expect(account.value!.label).toBe('bob')
    expect(getSigner().nick).toBe('bob')
    expect(JSON.parse(localStorage.getItem(ACCOUNT_KEY)!).nick).toBe('bob')
    setNick('')
    expect(account.value!.label).toBe(personaName(account.value!.pubkey))
  })

  it('removes the stored keys of the retired wallet and ENS features', () => {
    localStorage.setItem('mr:v1:wallet', '{"active":null,"sessions":{}}')
    localStorage.setItem('mr:v1:ens', '{}')
    initAccount()
    expect(localStorage.getItem('mr:v1:wallet')).toBeNull()
    expect(localStorage.getItem('mr:v1:ens')).toBeNull()
  })
})

describe('H1: linkability', () => {
  it('New Persona replaces the key, drops the nickname and publishes nothing', async () => {
    initAccount()
    setNick('bob')
    const old = account.value!.pubkey
    const oldStored = JSON.parse(localStorage.getItem(ACCOUNT_KEY)!)
    expect(newPersona()).toBe(true)
    expect(account.value!.pubkey).not.toBe(old)
    expect(account.value!.nick).toBeUndefined()
    const stored = JSON.parse(localStorage.getItem(ACCOUNT_KEY)!)
    expect(stored.sk).not.toBe(oldStored.sk)
    expect(stored.nick).toBeUndefined()
    expect(getSigner().pubkey).toBe(account.value!.pubkey)
  })

  it('the removed "fresh Persona every session" setting: an old stored value does nothing, the Account stays stored', () => {
    localStorage.clear()
    settings.value = sanitizeSettings({ freshPersona: true, theme: 'amber' }, { keepUnknown: true })
    expect(settings.value).not.toHaveProperty('freshPersona')
    expect(settings.value.theme).toBe('amber')
    initAccount()
    const a = account.value!.pubkey
    expect(JSON.parse(localStorage.getItem(ACCOUNT_KEY)!).sk).toMatch(/^[0-9a-f]{64}$/)
    initAccount()
    expect(account.value!.pubkey).toBe(a)
    expect(DEFAULT_SETTINGS).not.toHaveProperty('freshPersona')
  })

  it('shows the Persona a key file would make, and refuses a bad one', () => {
    const p = personaOfAccount({ sk: 'ab'.repeat(32), nick: 'zed' })!
    expect(p.pubkey).toMatch(/^[0-9a-f]{64}$/)
    expect(p.label).toBe('zed')
    expect(personaOfAccount({ sk: 'nope' })).toBeNull()
  })
})
