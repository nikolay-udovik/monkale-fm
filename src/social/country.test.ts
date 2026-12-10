import { describe, expect, it } from 'vitest'
import {
  ISO_COUNTRIES,
  TIMEZONE_COUNTRIES,
  countryEntries,
  countryLabel,
  countryOfTimeZone,
  filterCountries,
  regionOfLocale,
  resolveListenerCountry,
  validCc,
} from './country'

const auto = { listenerCountry: 'auto' }

describe('resolveListenerCountry', () => {
  it("'off' gives null, whatever the browser says", () => {
    expect(resolveListenerCountry({ listenerCountry: 'off' }, { languages: ['en-US'] }, 'Europe/Berlin')).toBeNull()
  })
  it('an ISO code gives that code', () => {
    expect(resolveListenerCountry({ listenerCountry: 'FR' }, { languages: ['en-US'] }, 'Europe/Berlin')).toBe('FR')
  })
  it('a malformed stored code gives null', () => {
    expect(resolveListenerCountry({ listenerCountry: 'fr' }, { languages: ['en-US'] }, 'Europe/Berlin')).toBeNull()
    expect(resolveListenerCountry({ listenerCountry: 'FRA' }, undefined, null)).toBeNull()
  })
  it("auto: the region of the first language (en-US -> US) wins over the time zone", () => {
    expect(resolveListenerCountry(auto, { languages: ['en-US', 'de'] }, 'Europe/Berlin')).toBe('US')
    expect(resolveListenerCountry(auto, { languages: ['pt-BR'] }, 'Europe/Lisbon')).toBe('BR')
    expect(resolveListenerCountry(auto, { languages: ['zh-Hans-CN'] }, null)).toBe('CN')
  })
  it('auto: a language with no region (de) falls back to the time zone', () => {
    expect(resolveListenerCountry(auto, { languages: ['de'] }, 'Europe/Berlin')).toBe('DE')
    expect(resolveListenerCountry(auto, { languages: ['de'] }, 'Asia/Tokyo')).toBe('JP')
  })
  it('auto: no region and no known zone gives none; a later language with a region is the last resort', () => {
    expect(resolveListenerCountry(auto, { languages: ['de'] }, 'Mars/Olympus')).toBeNull()
    expect(resolveListenerCountry(auto, { languages: ['de'] }, null)).toBeNull()
    expect(resolveListenerCountry(auto, { languages: ['de', 'en-GB'] }, null)).toBe('GB')
    expect(resolveListenerCountry(auto, undefined, null)).toBeNull()
  })
  it('auto: falls back to navigator.language when languages is missing', () => {
    expect(resolveListenerCountry(auto, { language: 'fr-CA' }, null)).toBe('CA')
  })
})

describe('regionOfLocale', () => {
  it('reads the region subtag only', () => {
    expect(regionOfLocale('en-US')).toBe('US')
    expect(regionOfLocale('en_gb')).toBe('GB')
    expect(regionOfLocale('sr-Latn-RS')).toBe('RS')
    expect(regionOfLocale('de')).toBeNull()
    expect(regionOfLocale('es-419')).toBeNull()
    expect(regionOfLocale('')).toBeNull()
    expect(regionOfLocale(undefined)).toBeNull()
  })
})

describe('time zone table', () => {
  it('covers the main zones', () => {
    expect(Object.keys(TIMEZONE_COUNTRIES).length).toBeGreaterThanOrEqual(150)
    expect(countryOfTimeZone('Europe/Moscow')).toBe('RU')
    expect(countryOfTimeZone('America/Sao_Paulo')).toBe('BR')
    expect(countryOfTimeZone('Australia/Sydney')).toBe('AU')
    expect(countryOfTimeZone('Nope/Nowhere')).toBeNull()
    expect(countryOfTimeZone(undefined)).toBeNull()
  })
  it('only maps to real ISO codes', () => {
    const iso = new Set(ISO_COUNTRIES)
    for (const [z, cc] of Object.entries(TIMEZONE_COUNTRIES)) expect(iso.has(cc), `${z} -> ${cc}`).toBe(true)
  })
})

describe('country list and search', () => {
  it('has every ISO code once, with names', () => {
    expect(ISO_COUNTRIES.length).toBe(249)
    expect(new Set(ISO_COUNTRIES).size).toBe(249)
    expect(ISO_COUNTRIES.every((c) => /^[A-Z]{2}$/.test(c))).toBe(true)
    expect(countryEntries().find((c) => c.cc === 'DE')?.name).toBe('Germany')
  })
  it('searches by name or code, case-insensitively', () => {
    expect(filterCountries('germ').map((c) => c.cc)).toContain('DE')
    expect(filterCountries('de')[0]!.cc).toBe('DE')
    expect(filterCountries('ZZZZ')).toEqual([])
    expect(filterCountries('').length).toBe(249)
  })
  it('validCc accepts exactly two uppercase letters', () => {
    expect(validCc('DE')).toBe('DE')
    for (const v of ['de', 'DEU', '', 'D', null, undefined, 5, 'D1']) expect(validCc(v)).toBeNull()
  })
})

describe('countryLabel (the Settings value)', () => {
  it('shows auto with the detected flag, off, or the pick', () => {
    expect(countryLabel({ listenerCountry: 'auto' }, 'DE')).toBe('auto (🇩🇪 DE)')
    expect(countryLabel({ listenerCountry: 'auto' }, null)).toBe('auto (🏴‍☠️ none found)')
    expect(countryLabel({ listenerCountry: 'off' }, 'DE')).toBe('🏴‍☠️ off · not shared')
    expect(countryLabel({ listenerCountry: 'FR' }, 'FR')).toBe('🇫🇷 FR · France')
  })
})

// ---- IP lookup (opt-out), user request 2026-12-10 ----
import { afterEach, beforeEach, vi } from 'vitest'
import { IP_CC_KEY, IP_CC_TTL_MS, IP_COUNTRY_URL, forgetIpCountry, ipCountry, lookupIpCountry, myCountry, shownCountry, startIpCountry } from './country'
import { settings } from '../core/store'

function fakeFetch(body: unknown, ok = true) {
  return vi.fn(async (_url: string, _init?: RequestInit) => ({ ok, json: async () => body }) as Response) as unknown as typeof fetch & ReturnType<typeof vi.fn>
}

describe('country from IP', () => {
  let saved: typeof settings.value
  beforeEach(() => {
    saved = settings.peek()
    localStorage.clear()
    forgetIpCountry()
  })
  afterEach(() => {
    settings.value = saved
    forgetIpCountry()
  })

  it('auto prefers the IP country over language and time zone; a fixed code or off ignore it', () => {
    expect(resolveListenerCountry({ listenerCountry: 'auto' }, { languages: ['en-US'] }, 'Asia/Jerusalem', 'IL')).toBe('IL')
    expect(resolveListenerCountry({ listenerCountry: 'auto' }, { languages: ['en-US'] }, 'Asia/Jerusalem', null)).toBe('US')
    expect(resolveListenerCountry({ listenerCountry: 'auto' }, { languages: ['en-US'] }, null, 'nope')).toBe('US')
    expect(resolveListenerCountry({ listenerCountry: 'FR' }, undefined, null, 'IL')).toBe('FR')
    expect(resolveListenerCountry({ listenerCountry: 'off' }, undefined, null, 'IL')).toBeNull()
  })

  it('keeps only the country code: no IP, city or ISP is stored; no cookies or referrer are sent', async () => {
    const f = fakeFetch({ YourFuckingCountryCode: 'IL', YourFuckingIPAddress: '203.0.113.7', YourFuckingCity: 'Haifa', YourFuckingISP: 'X' })
    await lookupIpCountry(f, 1000)
    expect(ipCountry.value).toBe('IL')
    const [url, init] = f.mock.calls[0]!
    expect(url).toBe(IP_COUNTRY_URL)
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' })
    const stored = localStorage.getItem(IP_CC_KEY)!
    expect(JSON.parse(stored)).toEqual({ cc: 'IL', at: 1000 })
    expect(stored).not.toContain('203.0.113.7')
    expect(stored).not.toContain('Haifa')
  })

  it('uses the cached code for 12 hours, then asks again', async () => {
    localStorage.setItem(IP_CC_KEY, JSON.stringify({ cc: 'DE', at: 0 }))
    const f = fakeFetch({ YourFuckingCountryCode: 'IL' })
    await lookupIpCountry(f, IP_CC_TTL_MS - 1)
    expect(f).not.toHaveBeenCalled()
    expect(ipCountry.value).toBe('DE')
    await lookupIpCountry(f, IP_CC_TTL_MS + 1)
    expect(f).toHaveBeenCalledTimes(1)
    expect(ipCountry.value).toBe('IL')
  })

  it('fails silently on network errors, bad status and junk', async () => {
    await lookupIpCountry(vi.fn(async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch)
    await lookupIpCountry(fakeFetch({}, false))
    await lookupIpCountry(fakeFetch({ YourFuckingCountryCode: '<script>' }))
    expect(ipCountry.value).toBeNull()
  })

  it('looks up only while Social mode is on and the flag is auto; switching the lookup off forgets the code', async () => {
    const f = fakeFetch({ YourFuckingCountryCode: 'IL' })
    settings.value = { ...settings.peek(), socialEnabled: false, listenerCountry: 'auto', countryLookup: true }
    const stop = startIpCountry(f)
    expect(f).not.toHaveBeenCalled()
    settings.value = { ...settings.peek(), listenerCountry: 'FR', socialEnabled: true }
    expect(f).not.toHaveBeenCalled()
    settings.value = { ...settings.peek(), listenerCountry: 'auto' }
    expect(f).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
    expect(ipCountry.value).toBe('IL')
    expect(myCountry.value).toBe('IL')
    settings.value = { ...settings.peek(), countryLookup: false }
    expect(ipCountry.value).toBeNull()
    expect(localStorage.getItem(IP_CC_KEY)).toBeNull()
    expect(myCountry.value).not.toBe('IL')
    stop()
  })
})

describe('shownCountry: the flag on your own screen (header, Persona row)', () => {
  it('is null (so 🏴‍☠️) while Social mode is off, whatever auto would find; the real code once it is on', () => {
    const saved = settings.peek()
    settings.value = { ...saved, listenerCountry: 'JP', socialEnabled: false }
    expect(shownCountry.value).toBeNull()
    settings.value = { ...saved, listenerCountry: 'JP', socialEnabled: true }
    expect(shownCountry.value).toBe('JP')
    settings.value = { ...saved, listenerCountry: 'off', socialEnabled: true }
    expect(shownCountry.value).toBeNull()
    settings.value = saved
  })
})
