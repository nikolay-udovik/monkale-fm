import { beforeEach, describe, expect, it } from 'vitest'
import type { FavoriteEntry, HistoryEntry, Station } from '../core/types'
import { emptyState } from '../core/persist'
import { favorites, history } from '../core/store'
import {
  buildBackup,
  buildM3u,
  buildShareLink,
  countSecretUrls,
  decodeShare,
  detectFormat,
  encodeShare,
  fingerprint,
  fingerprintBar,
  mergeFavorites,
  mergeHistory,
  parseM3u,
  parsePls,
  previewFromLink,
  previewFromText,
  renderQrText,
  shareFromHash,
  syntheticUuid,
} from './logic'
import { applyImport, previewImportFile } from './index'

const KEY_A = 'a'.repeat(64)
const KEY_B = 'b'.repeat(64)

const st = (n: number, over: Partial<Station> = {}): Station => ({
  uuid: `uuid-${n}`,
  name: `Station ${n}`,
  url: `https://s${n}.example/stream`,
  tags: ['jazz', 'lounge', 'chill', 'extra'],
  countrycode: 'DE',
  country: 'Germany',
  favicon: `https://s${n}.example/logo.png`,
  https: true,
  ...over,
})
const fav = (n: number, over: Partial<Station> = {}): FavoriteEntry => ({ station: st(n, over), addedAt: 1000 + n })
const hist = (n: number, at: number): HistoryEntry => ({ station: st(n), playedAt: at })

describe('M3U / M3U8', () => {
  it('parses EXTINF names, logo, group and URLs', () => {
    const txt = `#EXTM3U
#EXTINF:-1 tvg-logo="https://x/l.png" group-title="Germany",Radio, with comma
https://a.example/live
#EXTVLCOPT:foo=bar
#EXTINF:-1 group-title="DE",Second
http://b.example/s
not-a-url
#EXTINF:-1,Orphan
`
    const s = parseM3u(txt)
    expect(s).toHaveLength(2)
    expect(s[0].name).toBe('Radio, with comma')
    expect(s[0].favicon).toBe('https://x/l.png')
    expect(s[0].country).toBe('Germany')
    expect(s[0].https).toBe(true)
    expect(s[1].countrycode).toBe('DE')
    expect(s[1].uuid).toMatch(/^url:/)
  })
  it('parses bare URL lists and uses host as name', () => {
    const s = parseM3u('http://h.example/a\r\nhttp://i.example/b\r\n')
    expect(s.map((x) => x.name)).toEqual(['h.example', 'i.example'])
  })
  it('synthetic uuid is stable', () => {
    expect(syntheticUuid('http://a/b')).toBe(syntheticUuid(' http://a/b '))
    expect(syntheticUuid('http://a/b')).not.toBe(syntheticUuid('http://a/c'))
  })
  it('export then parse round-trips names and URLs', () => {
    const txt = buildM3u([fav(1), fav(2)])
    expect(txt.startsWith('#EXTM3U\n#EXTINF:-1 tvg-logo="https://s1.example/logo.png" group-title="Germany",Station 1\nhttps://s1.example/stream')).toBe(true)
    const back = parseM3u(txt)
    expect(back.map((s) => [s.name, s.url])).toEqual([
      ['Station 1', 'https://s1.example/stream'],
      ['Station 2', 'https://s2.example/stream'],
    ])
  })
})

describe('PLS', () => {
  it('parses File/Title pairs in numeric order', () => {
    const txt = `[playlist]
NumberOfEntries=3
File2=http://two.example/s
Title2=Two
File1=http://one.example/s
Title1=One
File3=http://three.example/s
Length1=-1
`
    const s = parsePls(txt)
    expect(s.map((x) => x.name)).toEqual(['One', 'Two', 'three.example'])
    expect(s[0].url).toBe('http://one.example/s')
  })
})

describe('format detection and preview', () => {
  it('detects formats', () => {
    expect(detectFormat('x', '{"a":1}')).toBe('json')
    expect(detectFormat('x', '[playlist]\nFile1=a')).toBe('pls')
    expect(detectFormat('x', '#EXTM3U\n')).toBe('m3u')
    expect(detectFormat('a.pls', 'File1=http://a')).toBe('pls')
  })
  it('JSON backup round-trips through export and preview', () => {
    const s = { ...emptyState(), favorites: [fav(1), fav(2)], history: [hist(3, 50)], mutes: [KEY_B], savedSearches: [{ name: 'n', query: 'q' }] }
    const account = { sk: KEY_A, nick: 'bob', createdAt: 5 }
    const b = buildBackup(s, account, true, new Date('2026-01-02T03:04:05Z'))
    expect(b.app).toBe('monkale-fm')
    expect(b.exportedAt).toBe('2026-01-02T03:04:05.000Z')
    const p = previewFromText('b.json', JSON.stringify(b), [fav(1)])
    expect(p.source).toBe('json')
    expect(p.favorites).toEqual(s.favorites)
    expect(p.history).toEqual(s.history)
    expect(p.state?.mutes).toEqual([KEY_B])
    expect(p.newCount).toBe(1)
    expect(p.dupCount).toBe(1)
    expect(p.hasAccountKey).toBe(true)
    expect(p.account).toEqual(account)
  })
  it('omits the Account key unless asked', () => {
    const b = buildBackup(emptyState(), { sk: KEY_A }, false)
    expect('account' in b).toBe(false)
    expect(previewFromText('b.json', JSON.stringify(b), []).hasAccountKey).toBe(false)
  })
  it('still reads the Account key from an older backup, where the field was called guest', () => {
    const old = { app: 'monkale-fm', schema: 1, favorites: [], history: [], guest: { sk: KEY_A } }
    const p = previewFromText('old.json', JSON.stringify(old), [])
    expect(p.hasAccountKey).toBe(true)
    expect(p.account).toMatchObject({ sk: KEY_A })
  })
  it('counts duplicates by URL as well as uuid', () => {
    const p = previewFromText('x.m3u', '#EXTM3U\n#EXTINF:-1,A\nhttps://s1.example/stream\n#EXTINF:-1,B\nhttp://new.example/x', [fav(1)])
    expect(p.newCount).toBe(1)
    expect(p.dupCount).toBe(1)
  })
  it('rejects foreign JSON and empty playlists', () => {
    expect(() => previewFromText('x.json', '{"app":"other"}', [])).toThrow()
    expect(() => previewFromText('x.json', '{"foo":1}', [])).toThrow()
    expect(() => previewFromText('x.json', '{bad', [])).toThrow()
    expect(() => previewFromText('x.m3u', '#EXTM3U\n', [])).toThrow()
  })
})

describe('share link', () => {
  it('encode/decode round-trips minimal fields', () => {
    const favs = [fav(1), fav(2, { countrycode: undefined, tags: [] })]
    const back = decodeShare(encodeShare(favs))
    expect(back).toHaveLength(2)
    expect(back[0].station).toMatchObject({ uuid: 'uuid-1', name: 'Station 1', url: 'https://s1.example/stream', countrycode: 'DE', tags: ['jazz', 'lounge', 'chill'] })
    expect(back[1].station.countrycode).toBeUndefined()
    expect(back[1].station.tags).toEqual([])
  })
  it('builds a link and parses its hash', () => {
    const link = buildShareLink([fav(1)], { origin: 'https://r.example', pathname: '/app/' })
    expect(link.startsWith('https://r.example/app/#import=')).toBe(true)
    expect(link.split('#import=')[1]).toMatch(/^[A-Za-z0-9_-]+$/)
    const payload = shareFromHash('#' + link.split('#')[1])
    expect(payload).toBeTruthy()
    const p = previewFromLink(payload!, [])
    expect(p.source).toBe('link')
    expect(p.favorites[0].station.uuid).toBe('uuid-1')
  })
  it('rejects garbage payloads', () => {
    expect(() => decodeShare('!!!')).toThrow()
    expect(() => decodeShare('AAAA')).toThrow()
    expect(shareFromHash('#other')).toBeNull()
  })
})

describe('merge', () => {
  it('dedupes Favorites by uuid and URL, keeps existing', () => {
    const existing = [fav(1)]
    const incoming = [fav(1, { name: 'renamed' }), fav(9, { url: 'https://s1.example/stream' }), fav(2), fav(2)]
    const out = mergeFavorites(existing, incoming)
    expect(out.map((f) => f.station.uuid)).toEqual(['uuid-1', 'uuid-2'])
    expect(out[0].station.name).toBe('Station 1')
  })
  it('dedupes History, sorts recent first, caps', () => {
    const out = mergeHistory([hist(1, 100), hist(2, 90)], [hist(1, 500), hist(3, 300), hist(4, 10)], 3)
    expect(out.map((h) => h.station.uuid)).toEqual(['uuid-3', 'uuid-1', 'uuid-2'])
    expect(out[1].playedAt).toBe(100)
  })
})

describe('applyImport and previewImportFile', () => {
  beforeEach(() => {
    favorites.value = [fav(1)]
    history.value = []
  })
  it('previews a File and merges', async () => {
    const file = new File(['[playlist]\nFile1=http://one.example/s\nTitle1=One\n'], 'x.pls')
    const p = await previewImportFile(file)
    expect(p.source).toBe('pls')
    expect(p.newCount).toBe(1)
    applyImport(p, 'merge')
    expect(favorites.value.map((f) => f.station.name)).toEqual(['Station 1', 'One'])
  })
  it('replace of a playlist swaps Favorites only', () => {
    const p = previewFromText('x.m3u', '#EXTM3U\n#EXTINF:-1,Z\nhttp://z.example/s', favorites.value)
    applyImport(p, 'replace')
    expect(favorites.value.map((f) => f.station.name)).toEqual(['Z'])
  })
  it('restores the Account key only on opt-in', () => {
    const b = buildBackup(emptyState(), { sk: KEY_A }, true)
    const p = previewFromText('b.json', JSON.stringify(b), [])
    applyImport(p, 'merge')
    expect(localStorage.getItem('mr:v1:guest')).toBeNull()
    applyImport(p, 'merge', { restoreAccount: true })
    expect(JSON.parse(localStorage.getItem('mr:v1:guest')!)).toMatchObject({ sk: KEY_A })
  })
})

describe('QR text', () => {
  it('renders half-block rows with a quiet zone', () => {
    const q = renderQrText('https://example.com/#import=abc', 'L', 2)
    const total = q.modules + 4
    expect(q.lines).toHaveLength(Math.ceil(total / 2))
    for (const l of q.lines) {
      expect([...l]).toHaveLength(total)
      expect(l).toMatch(/^[ ▀▄█]+$/)
    }
    expect(q.lines[0].slice(0, 2)).toBe('  ')
    expect(q.lines.join('')).toContain('█')
    // version 1 = 21 modules
    expect(renderQrText('hi', 'L', 0).modules).toBe(21)
  })
  it('throws when data is too large', () => {
    expect(() => renderQrText('x'.repeat(4000), 'L')).toThrow()
  })
})

describe('fingerprint', () => {
  it('is 16 hex chars, stable, with a 16-glyph bar', async () => {
    const a = await fingerprint('hello')
    expect(a).toMatch(/^[0-9a-f]{16}$/)
    expect(a).toBe(await fingerprint('hello'))
    expect(a).not.toBe(await fingerprint('hellp'))
    expect([...fingerprintBar(a)]).toHaveLength(16)
  })
})

describe('M2: imports go through the shared sanitizer', () => {
  it('M3U and PLS entries with a non-http scheme are dropped; names and logos are cleaned', () => {
    const s = parseM3u('#EXTM3U\n#EXTINF:-1 tvg-logo="javascript:alert(1)",Good\u202E One\nhttps://a.example/s\n#EXTINF:-1,Bad\nftp://b.example/s\n#EXTINF:-1,Worse\njavascript://x/%0Aalert(1)\n')
    expect(s).toHaveLength(1)
    expect(s[0].name).toBe('Good One')
    expect(s[0].favicon).toBeUndefined()
    expect(parsePls('[playlist]\nFile1=data://x\nFile2=http://ok.example/s\n').map((x) => x.url)).toEqual(['http://ok.example/s'])
  })
  it('a backup with __proto__ keys is refused whole', () => {
    expect(() => previewFromText('b.json', '{"app":"monkale-fm","favorites":[],"__proto__":{"x":1}}', [])).toThrow(/forbidden/)
    expect(() => previewFromText('b.json', '{"app":"monkale-fm","favorites":[{"station":{"uuid":"abcdef12","url":"https://a","constructor":{"a":1}},"addedAt":1}]}', [])).toThrow(/forbidden/)
  })
  it('bad types in a backup cannot reach the app: no crash-inducing favorites, settings or relays', () => {
    const p = previewFromText('b.json', JSON.stringify({
      app: 'monkale-fm',
      favorites: [{ station: { uuid: 'abcdef12', name: {}, tags: 'x', url: 'https://a.example/s' }, addedAt: 'now' }, { station: { uuid: 'zzzzzzzz', name: 'x', url: 'javascript:1' } }],
      settings: { relays: 'x', covers: 'yes' },
      savedSearches: 'x',
      mutes: [1, 'zz'],
    }), [])
    expect(p.favorites).toHaveLength(1)
    expect(typeof p.favorites[0].station.name).toBe('string')
    expect(Array.isArray(p.favorites[0].station.tags)).toBe(true)
    expect(Array.isArray(p.state!.settings!.relays)).toBe(true)
    expect(p.state!.settings!.covers).toBe(true)
    expect(p.state!.savedSearches).toEqual([])
    expect(p.state!.mutes).toEqual([])
  })
  it('a share link drops non-http streams and cleans names', () => {
    const payload = encodeShare([fav(1), { station: { ...st(2), url: 'https://ok.example/s' }, addedAt: 1 }])
    expect(decodeShare(payload)).toHaveLength(2)
    const evil = encodeShare([{ station: { ...st(3), url: 'javascript://x%0Aalert(1)' }, addedAt: 1 }])
    expect(() => decodeShare(evil)).toThrow(/no stations/)
  })
})

describe('L12: share links never carry stream tokens', () => {
  it('strips query strings and logins from the stream URL in the encoded link, and counts them', () => {
    const f = fav(1, { url: 'https://user:pw@secret.example/live?token=abc123' })
    const back = decodeShare(encodeShare([f]))
    expect(back[0].station.url).toBe('https://secret.example/live')
    expect(countSecretUrls([f, fav(2)])).toBe(1)
  })
})
