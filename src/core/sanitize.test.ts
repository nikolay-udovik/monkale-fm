import { describe, expect, it } from 'vitest'
import { DEFAULT_RELAYS, DEFAULT_SETTINGS } from './store'
import { migrate } from './persist'
import {
  cleanText,
  hasForbiddenKeys,
  relaysOfBackup,
  safeHttpUrl,
  safeHttpsUrl,
  sanitizeAccountRecord,
  sanitizeSettings,
  sanitizeStation,
  stripUrlSecrets,
  validRelayUrl,
} from './sanitize'

const OK = { uuid: '96062a7b-0601-11e8-ae97-52543be04c81', name: 'Jazz FM', url: 'https://s.example/stream', tags: ['jazz'] }

describe('M2: URL schemes', () => {
  it('allows http and https only', () => {
    expect(safeHttpUrl('https://a.example/x?y=1')).toBe('https://a.example/x?y=1')
    expect(safeHttpUrl('http://a.example')).toBe('http://a.example')
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://a.example', 'file:///etc/passwd', 'blob:https://a/x', '//a.example', 'a.example', 'https://', '', 'https://a.example/\u0000', 'https://a.example/\nx', 42, null, {}]) {
      expect(safeHttpUrl(bad), String(bad)).toBeUndefined()
    }
    expect(safeHttpUrl('https://a.example/' + 'x'.repeat(3000))).toBeUndefined()
  })
  it('safeHttpsUrl (cover links) refuses plain http', () => {
    expect(safeHttpsUrl('https://music.apple.com/x')).toBe('https://music.apple.com/x')
    expect(safeHttpsUrl('http://music.apple.com/x')).toBeUndefined()
    expect(safeHttpsUrl('javascript:alert(1)')).toBeUndefined()
  })
  it('a Station needs an http(s) stream; other URL fields are dropped when not http(s)', () => {
    expect(sanitizeStation({ ...OK, url: 'javascript:alert(1)' })).toBeNull()
    expect(sanitizeStation({ ...OK, url: 'data:audio/mp3;base64,AA' })).toBeNull()
    const s = sanitizeStation({ ...OK, homepage: 'javascript:x', favicon: 'data:image/svg+xml,<svg onload=x>' })!
    expect(s.homepage).toBeUndefined()
    expect(s.favicon).toBeUndefined()
    expect(sanitizeStation({ ...OK, homepage: 'https://h.example', favicon: 'http://f.example/i.png' })).toMatchObject({ homepage: 'https://h.example', favicon: 'http://f.example/i.png' })
  })
})

describe('M2 / L11: control and bidi characters, lengths, types', () => {
  it('strips control, bidi override and zero-width characters, keeps emoji joiners', () => {
    expect(cleanText('Radio‮Evil‬​ Name\u0000\u0007')).toBe('RadioEvil Name')
    expect(cleanText('a⁦b⁩c')).toBe('abc')
    expect(cleanText('line1\nline2\ttab')).toBe('line1 line2 tab')
    expect(cleanText('\u{1F468}‍\u{1F469}')).toBe('\u{1F468}‍\u{1F469}')
    expect(cleanText('x y')).toBe('x y')
  })
  it('cleans and caps Station strings and tags', () => {
    const s = sanitizeStation({ ...OK, name: '‮gnp.rotacilbup‬' + 'n'.repeat(500), tags: ['A‮B', ...Array.from({ length: 40 }, (_, i) => `t${i}`)], country: 'x'.repeat(500), codec: 'MP3\u0000' })!
    expect(s.name).not.toMatch(/[‮‬]/)
    expect([...s.name].length).toBeLessThanOrEqual(200)
    expect(s.tags).toHaveLength(16)
    expect(s.tags[0]).toBe('ab')
    expect([...s.country!].length).toBeLessThanOrEqual(100)
    expect(s.codec).toBe('MP3')
  })
  it('type-checks: objects, arrays and numbers where strings belong are not accepted', () => {
    expect(sanitizeStation({ ...OK, name: {} })!.name).toBe('s.example')
    expect(sanitizeStation({ ...OK, tags: 'x' })!.tags).toEqual([])
    expect(sanitizeStation({ ...OK, uuid: { a: 1 } })).toBeNull()
    expect(sanitizeStation({ ...OK, uuid: '../../x' })).toBeNull()
    expect(sanitizeStation({ ...OK, uuid: 'a'.repeat(100) })).toBeNull()
    expect(sanitizeStation({ ...OK, bitrate: Infinity, votes: 'many', geo: { lat: 999, lon: NaN } })).toEqual(expect.not.objectContaining({ bitrate: expect.anything() }))
    const g = sanitizeStation({ ...OK, geo: { lat: 10, lon: 20 }, votes: 5, bitrate: 128.4 })!
    expect(g).toMatchObject({ geo: { lat: 10, lon: 20 }, votes: 5, bitrate: 128 })
    expect(sanitizeStation('x')).toBeNull()
    expect(sanitizeStation(null)).toBeNull()
    expect(sanitizeStation([])).toBeNull()
  })
  it('drops unknown keys', () => {
    const s = sanitizeStation({ ...OK, evil: 'x', onload: 'y', nested: { a: 1 } })!
    expect(Object.keys(s).sort()).toEqual(['https', 'name', 'tags', 'url', 'uuid'])
  })
})

describe('M2: __proto__, constructor and prototype keys are refused', () => {
  it('hasForbiddenKeys finds own keys at any depth, also from JSON.parse', () => {
    expect(hasForbiddenKeys(JSON.parse('{"__proto__":{"x":1}}'))).toBe(true)
    expect(hasForbiddenKeys(JSON.parse('{"a":[{"b":{"constructor":1}}]}'))).toBe(true)
    expect(hasForbiddenKeys(JSON.parse('{"a":{"prototype":1}}'))).toBe(true)
    expect(hasForbiddenKeys({ a: { b: [1, 2, { c: 3 }] } })).toBe(false)
    expect(hasForbiddenKeys('x')).toBe(false)
  })
  it('a Station, the settings and an Account record with such a key are rejected whole', () => {
    expect(sanitizeStation(JSON.parse('{"uuid":"abcdef12","name":"x","url":"https://a.example","__proto__":{"polluted":1}}'))).toBeNull()
    expect(sanitizeStation(JSON.parse('{"uuid":"abcdef12","name":"x","url":"https://a.example","constructor":{"a":1}}'))).toBeNull()
    expect(sanitizeSettings(JSON.parse('{"theme":"amber","__proto__":{"x":1}}')).theme).toBe(DEFAULT_SETTINGS.theme)
    expect(sanitizeAccountRecord(JSON.parse(`{"sk":"${'a'.repeat(64)}","prototype":1}`))).toBeNull()
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

describe('M2: settings', () => {
  it('checks every value against its own rule and falls back to the default', () => {
    const s = sanitizeSettings({ theme: { x: 1 }, volume: 7, fps: 24, covers: 'yes', coverStyle: 'weird', listenerCountry: 'de', relays: 'x', vizMode: '../x', unknownKey: 1 })
    expect(s).toEqual({ ...DEFAULT_SETTINGS, relays: [...DEFAULT_RELAYS], volume: 1 })
    expect(Object.keys(s)).not.toContain('unknownKey')
    expect(sanitizeSettings({ theme: 'amber', fps: 60, volume: 0.3, listenerCountry: 'DE', countPlays: false })).toMatchObject({ theme: 'amber', fps: 60, volume: 0.3, listenerCountry: 'DE', countPlays: false })
    expect(sanitizeSettings('x')).toEqual(sanitizeSettings(null))
  })
  it('defaults: country flag on (auto), plays counted', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ listenerCountry: 'auto', countPlays: true, socialEnabled: false })
  })
  it('freshPersona is gone: an old value (stored, imported or from a file) loads harmlessly and is dropped', () => {
    expect(DEFAULT_SETTINGS).not.toHaveProperty('freshPersona')
    for (const opts of [{}, { imported: true }, { keepUnknown: true }]) {
      const s = sanitizeSettings({ freshPersona: true, theme: 'amber' }, opts)
      expect(s).not.toHaveProperty('freshPersona')
      expect(s.theme).toBe('amber')
    }
  })
  it('idleStation: 0, 30, 60 or 120 seconds, default 120 (2 min); anything else falls back (an old state has no field)', () => {
    expect(DEFAULT_SETTINGS.idleStation).toBe(120)
    for (const v of [0, 30, 60, 120]) expect(sanitizeSettings({ idleStation: v }).idleStation).toBe(v)
    for (const v of [15, -1, '60', null, 9e9]) expect(sanitizeSettings({ idleStation: v }).idleStation).toBe(120)
    expect(sanitizeSettings({ theme: 'amber' }).idleStation).toBe(120)
  })
  it('keeps only valid relays', () => {
    const s = sanitizeSettings({ relays: ['wss://a.example', 'ws://evil.example', 'https://x', 'wss://a.example', 'ws://127.0.0.1:7777', 42, 'wss://u:p@x.example'] })
    expect(s.relays).toEqual(['wss://a.example', 'ws://127.0.0.1:7777'])
  })
})

describe('L6: relays', () => {
  it('wss anywhere; ws only for this machine', () => {
    expect(validRelayUrl('wss://nos.lol')).toBe(true)
    expect(validRelayUrl('ws://localhost:7777')).toBe(true)
    expect(validRelayUrl('ws://127.0.0.1:7777')).toBe(true)
    expect(validRelayUrl('ws://[::1]:7777')).toBe(true)
    expect(validRelayUrl('ws://relay.example')).toBe(false)
    expect(validRelayUrl('ws://192.168.1.5:7777')).toBe(false)
    expect(validRelayUrl('http://localhost')).toBe(false)
    expect(validRelayUrl('wss://')).toBe(false)
    expect(validRelayUrl('nope')).toBe(false)
  })
})

describe('M1: an import never sets socialEnabled or relays', () => {
  const evil = { favorites: [], settings: { socialEnabled: true, relays: ['wss://evil.example'], theme: 'amber' } }
  it('migrate with imported:true ignores both and keeps the rest', () => {
    const s = migrate(evil, { imported: true })
    expect(s.settings.socialEnabled).toBe(false)
    expect(s.settings.relays).toEqual(DEFAULT_RELAYS)
    expect(s.settings.theme).toBe('amber')
  })
  it('stored state (not imported) keeps them', () => {
    const s = migrate(evil)
    expect(s.settings.socialEnabled).toBe(true)
    expect(s.settings.relays).toEqual(['wss://evil.example'])
  })
  it('the backup relay list is offered separately, valid ones only', () => {
    expect(relaysOfBackup({ settings: { relays: ['wss://ok.example', 'ws://bad.example'] } })).toEqual(['wss://ok.example'])
    expect(relaysOfBackup({})).toEqual([])
  })
})

describe('account records and L12 URL secrets', () => {
  it('accepts a 64-hex key with a cleaned nickname', () => {
    expect(sanitizeAccountRecord({ sk: 'a'.repeat(64), nick: 'Bob‮', createdAt: 5 })).toEqual({ sk: 'a'.repeat(64), nick: 'Bob', createdAt: 5 })
    expect(sanitizeAccountRecord({ sk: 'xyz' })).toBeNull()
    expect(sanitizeAccountRecord(null)).toBeNull()
  })
  it('strips query strings and logins from stream URLs', () => {
    expect(stripUrlSecrets('https://s.example/live?token=abc&u=1')).toBe('https://s.example/live')
    expect(stripUrlSecrets('http://user:pass@s.example:8000/stream')).toBe('http://s.example:8000/stream')
    expect(stripUrlSecrets('https://s.example/live')).toBe('https://s.example/live')
  })
})

describe('sanitizeStation: languages', () => {
  const base = { uuid: 'u', name: 'n', url: 'https://x.example/s', tags: [] }
  it('keeps every language, cleaned and deduped, only when there is more than one', () => {
    expect(sanitizeStation({ ...base, language: 'english', languages: ['English', 'german', 'english', 7] })?.languages).toEqual(['english', 'german'])
    expect(sanitizeStation({ ...base, language: 'english', languages: ['english'] })?.languages).toBeUndefined()
    expect(sanitizeStation({ ...base, languages: 'english,german' })?.languages).toBeUndefined()
  })
})
