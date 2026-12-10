import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CACHE_KEY,
  CACHE_MAX,
  HIT_TTL_MS,
  MISS_TTL_MS,
  cacheKey,
  cleanArtist,
  cleanQuery,
  cleanTitle,
  entryFresh,
  evictLru,
  lookupCover,
  pickItunes,
  pickWiki,
  wikiHitFromSummary,
  type WikiPage,
  primaryArtist,
  rankReleaseGroups,
  scoreCandidate,
  scriptOf,
  type CacheEntry,
  type ItunesResult,
  type MbRecording,
} from './covers'

const q = (a: string, t: string) => {
  const r = cleanQuery(a, t)
  if (!r) throw new Error('query rejected')
  return r
}

describe('title clean-up', () => {
  it('drops feat. and bracket noise from the artist', () => {
    expect(cleanArtist('MAJOR LAZER FEAT. MØ & DJ SNAKE')).toBe('MAJOR LAZER')
    expect(cleanArtist('Daft Punk (live)')).toBe('Daft Punk')
    expect(cleanArtist('Artist ft. Someone')).toBe('Artist')
  })
  it('primary artist is the part before & , x vs', () => {
    expect(primaryArtist('Khruangbin & Leon Bridges')).toBe('Khruangbin')
    expect(primaryArtist('A, B')).toBe('A')
    expect(primaryArtist('Solo')).toBe('Solo')
  })
  it('drops (Radio Edit), [Official Audio] and edition tails', () => {
    expect(cleanTitle('Blinding Lights (Radio Edit)').title).toBe('Blinding Lights')
    expect(cleanTitle('Song [Official Audio]').title).toBe('Song')
    expect(cleanTitle('Is This Love - 2001 Remaster').title).toBe('Is This Love')
    expect(cleanTitle('Lean On (feat. MØ & DJ Snake)').title).toBe('Lean On')
    expect(cleanTitle('Title feat. Guest').title).toBe('Title')
  })
  it('keeps non-noise bracket text as an alternate title', () => {
    const r = cleanTitle('뚜두뚜두 (DDU-DU DDU-DU)')
    expect(r.title).toBe('뚜두뚜두')
    expect(r.alts).toEqual(['DDU-DU DDU-DU'])
  })
  it('keeps meaningful dash parts', () => {
    expect(cleanTitle('Part I - The Beginning').title).toBe('Part I - The Beginning')
  })
  it('skips idents, news, adverts, urls, phone numbers, empties', () => {
    expect(cleanQuery('NEWS', 'Headlines at the top of the hour')).toBeNull()
    expect(cleanQuery('Radio X', 'visit www.radiox.com')).toBeNull()
    expect(cleanQuery('Radio X', 'call 0800 123 4567 now')).toBeNull()
    expect(cleanQuery('', 'Track')).toBeNull()
    expect(cleanQuery('Artist', '(Radio Edit)')).toBeNull()
    expect(cleanQuery('Radiohead', 'Karma Police')).not.toBeNull()
  })
  it('detects scripts, treating Han/Kana as one', () => {
    expect(scriptOf('Kino')).toBe('latin')
    expect(scriptOf('Кино')).toBe('cyrillic')
    expect(scriptOf('블랙핑크')).toBe('hangul')
    expect(scriptOf('宇多田ヒカル')).toBe('cjk')
    expect(scriptOf('123')).toBe('none')
  })
})

describe('match scoring', () => {
  it('accepts the exact song and artist', () => {
    const s = scoreCandidate(q('The Weeknd', 'Blinding Lights'), { artist: 'The Weeknd', title: 'Blinding Lights' })
    expect(s).toBeGreaterThanOrEqual(100)
  })
  it('accepts accent and case differences', () => {
    expect(scoreCandidate(q('SEZEN AKSU', 'Firuze'), { artist: 'Sezen Aksu', title: 'FİRUZE' })).not.toBeNull()
  })
  it('rejects a different artist', () => {
    expect(scoreCandidate(q('Daily Voice', 'Headlines'), { artist: 'Rage Against the Machine', title: 'Headlines' })).toBeNull()
  })
  it('rejects a different title', () => {
    expect(scoreCandidate(q('Radiohead', 'Karma Police'), { artist: 'Radiohead', title: 'Creep' })).toBeNull()
  })
  it('accepts fuzzy titles at Jaccard >= 0.75 only', () => {
    expect(scoreCandidate(q('Artist', 'one two three four'), { artist: 'Artist', title: 'one two three' })).not.toBeNull()
    expect(scoreCandidate(q('Artist', 'one two three four'), { artist: 'Artist', title: 'one two' })).toBeNull()
  })
  it('penalises remixes, karaoke and compilations unless asked for', () => {
    const query = q('The Weeknd', 'Blinding Lights')
    const orig = scoreCandidate(query, { artist: 'The Weeknd', title: 'Blinding Lights' })!
    const remix = scoreCandidate(query, { artist: 'The Weeknd', title: 'Blinding Lights (Remix)' })!
    const comp = scoreCandidate(query, { artist: 'The Weeknd', title: 'Blinding Lights', album: 'Hits 2020 Vol. 3' })!
    expect(remix).toBeLessThan(orig)
    expect(comp).toBeLessThan(orig)
    const wantsRemix = q('The Weeknd', 'Blinding Lights (Remix)')
    expect(scoreCandidate(wantsRemix, { artist: 'The Weeknd', title: 'Blinding Lights (Remix)' })).toBeGreaterThanOrEqual(100)
  })
  it('later ranks score lower', () => {
    const query = q('A B', 'Song')
    expect(scoreCandidate(query, { artist: 'A B', title: 'Song' }, 0)!).toBeGreaterThan(
      scoreCandidate(query, { artist: 'A B', title: 'Song' }, 4)!,
    )
  })
  it('cross-script artist: accept on title within the top 3 only', () => {
    const query = q('Кино', 'Gruppa krovi')
    expect(scoreCandidate(query, { artist: 'Kino', title: 'Gruppa krovi' }, 1)).not.toBeNull()
    expect(scoreCandidate(query, { artist: 'Kino', title: 'Gruppa krovi' }, 3)).toBeNull()
  })
  it('matches via the bracket alternate title', () => {
    const query = q('블랙핑크', '뚜두뚜두 (DDU-DU DDU-DU)')
    expect(scoreCandidate(query, { artist: 'BLACKPINK', title: 'DDU-DU DDU-DU' }, 1)).not.toBeNull()
  })
})

describe('iTunes picking (fixture)', () => {
  const fixture: ItunesResult[] = [
    {
      artistName: 'The Weeknd',
      trackName: 'Blinding Lights (Remix)',
      collectionName: 'Blinding Lights (Remix) - Single',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/a/100x100bb.jpg',
      trackViewUrl: 'https://music.apple.com/remix',
    },
    {
      artistName: 'The Weeknd',
      trackName: 'Blinding Lights',
      collectionName: 'After Hours',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/b/100x100bb.jpg',
      trackViewUrl: 'https://music.apple.com/orig',
    },
    { artistName: 'Lullaby Band', trackName: 'Blinding Lights', collectionName: 'Lullaby Hits' , artworkUrl100: 'https://x/100x100bb.jpg' },
  ]
  it('prefers the original over a higher-ranked remix, upsizes the art, and keeps the link', () => {
    const hit = pickItunes(q('The Weeknd', 'Blinding Lights'), fixture)
    expect(hit).toEqual({
      url: 'https://is1-ssl.mzstatic.com/image/thumb/Music/b/300x300bb.jpg',
      source: 'itunes',
      link: 'https://music.apple.com/orig',
    })
  })
  it('returns null when nothing verifies', () => {
    expect(pickItunes(q('Radiohead', 'Karma Police'), fixture)).toBeNull()
    expect(pickItunes(q('The Weeknd', 'Blinding Lights'), [])).toBeNull()
  })
})

describe('MusicBrainz release ranking (fixture)', () => {
  const rec = (title: string, artist: string, releases: MbRecording['releases']): MbRecording => ({
    title,
    'artist-credit': [{ name: artist }],
    releases,
  })
  const fixture: MbRecording[] = [
    rec('Karma Police', 'Radiohead', [
      { status: 'Official', date: '2016-01-01', title: 'Les 50 Plus Belles Chansons', 'release-group': { id: 'comp', 'primary-type': 'Album', 'secondary-types': ['Compilation'] } },
      { status: 'Bootleg', date: '1997-01-01', title: 'Boot', 'release-group': { id: 'boot', 'primary-type': 'Album' } },
      { status: 'Official', date: '1997-05-21', title: 'OK Computer', 'release-group': { id: 'okc', 'primary-type': 'Album' } },
      { status: 'Official', date: '1997-08-25', title: 'Karma Police', 'release-group': { id: 'single', 'primary-type': 'Single' } },
    ]),
    rec('Karma Police', 'Some Cover Band', [{ status: 'Official', date: '1990', title: 'X', 'release-group': { id: 'wrong', 'primary-type': 'Album' } }]),
  ]
  it('orders Official album/single, no secondary types, earliest first, and ignores unverified recordings', () => {
    const ids = rankReleaseGroups(q('Radiohead', 'Karma Police'), fixture)
    expect(ids).toEqual(['okc', 'single', 'comp'])
    expect(ids).not.toContain('wrong')
  })
  it('limits the number of groups', () => {
    expect(rankReleaseGroups(q('Radiohead', 'Karma Police'), fixture, 1)).toEqual(['okc'])
  })
})

describe('cache policy', () => {
  it('keys on normalised artist|title', () => {
    expect(cacheKey('Sezen Aksu', 'FİRUZE')).toBe(cacheKey('sezen  aksu', 'Firuze!'))
  })
  it('hits live 30 days, misses 1 day', () => {
    const now = 1_000_000_000_000
    const hit: CacheEntry = { t: now - HIT_TTL_MS + 1000, a: now, url: 'u', src: 'caa' }
    const oldHit: CacheEntry = { t: now - HIT_TTL_MS - 1, a: now, url: 'u', src: 'caa' }
    const miss: CacheEntry = { t: now - MISS_TTL_MS + 1000, a: now }
    const oldMiss: CacheEntry = { t: now - MISS_TTL_MS - 1, a: now }
    expect(entryFresh(hit, now)).toBe(true)
    expect(entryFresh(oldHit, now)).toBe(false)
    expect(entryFresh(miss, now)).toBe(true)
    expect(entryFresh(oldMiss, now)).toBe(false)
  })
  it('evicts least recently used beyond the cap', () => {
    const c: Record<string, CacheEntry> = {}
    for (let i = 0; i < CACHE_MAX + 10; i++) c[`k${i}`] = { t: 1, a: i }
    evictLru(c)
    expect(Object.keys(c)).toHaveLength(CACHE_MAX)
    expect(c.k0).toBeUndefined()
    expect(c[`k${CACHE_MAX + 9}`]).toBeDefined()
  })
})

describe('lookupCover (mocked fetch, never network)', () => {
  beforeEach(() => localStorage.removeItem(CACHE_KEY))
  afterEach(() => vi.unstubAllGlobals())

  it('returns a verified iTunes hit, passes the country, and caches it', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toContain('itunes.apple.com')
      expect(url).toContain('country=DE')
      return new Response(
        JSON.stringify({
          results: [
            {
              artistName: 'Kraftwerk',
              trackName: 'Autobahn',
              collectionName: 'Autobahn',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/x/100x100bb.jpg',
              trackViewUrl: 'https://music.apple.com/t',
            },
          ],
        }),
        { status: 200 },
      )
    })
    vi.stubGlobal('fetch', fetchMock)
    const a = await lookupCover('Kraftwerk', 'Autobahn (Radio Edit)', 'de')
    expect(a).toEqual({ url: 'https://is1-ssl.mzstatic.com/x/300x300bb.jpg', source: 'itunes', link: 'https://music.apple.com/t' })
    const b = await lookupCover('KRAFTWERK', 'Autobahn', 'de')
    expect(b).toEqual(a)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const stored = JSON.parse(localStorage.getItem(CACHE_KEY)!)
    expect(Object.keys(stored)).toEqual(['kraftwerk|autobahn'])
  })

  it('returns null without network for idents', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await lookupCover('NEWS', 'Headlines at the top of the hour')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('Wikipedia fallback (fixture)', () => {
  const pages: WikiPage[] = [
    { title: 'List of songs recorded by Radiohead', description: 'Songs by English rock band', index: 3 },
    { title: 'OK Computer', description: '1997 studio album by Radiohead', index: 2 },
    { title: 'Karma Police', description: '1997 single by Radiohead', fullurl: 'https://en.wikipedia.org/wiki/Karma_Police', index: 1 },
    { title: 'Karma Police (Some Other Band song)', description: '2003 song by Other Band', index: 4 },
  ]
  it('picks the song article by title and artist in the description', () => {
    expect(pickWiki(q('Radiohead', 'Karma Police (Radio Edit)'), pages)?.title).toBe('Karma Police')
  })
  it('strips a (song) suffix when matching the title', () => {
    const p: WikiPage[] = [{ title: 'Get Lucky (Daft Punk song)', description: '2013 song by Daft Punk', index: 1 }]
    expect(pickWiki(q('Daft Punk feat. Pharrell Williams', 'Get Lucky'), p)?.title).toBe('Get Lucky (Daft Punk song)')
  })
  it('rejects pages by another artist or with another title', () => {
    expect(pickWiki(q('Blur', 'Karma Police'), pages)).toBeNull()
    expect(pickWiki(q('Radiohead', 'Creep'), pages)).toBeNull()
    expect(pickWiki(q('Radiohead', 'Karma Police'), [{ title: 'Karma Police', index: 1 }])).toBeNull()
  })
  it('reads the image and link from a REST summary', () => {
    const sum = {
      thumbnail: { source: 'https://upload.wikimedia.org/wikipedia/en/3/37/KarmaPolice.jpg?utm_source=en.wikipedia.org&utm_campaign=api' },
      content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Karma_Police' } },
    }
    expect(wikiHitFromSummary(sum)).toEqual({
      url: 'https://upload.wikimedia.org/wikipedia/en/3/37/KarmaPolice.jpg',
      source: 'wiki',
      link: 'https://en.wikipedia.org/wiki/Karma_Police',
    })
    expect(wikiHitFromSummary({})).toBeNull()
    expect(wikiHitFromSummary({ thumbnail: { source: 'https://evil.test/x.png' } })).toBeNull()
  })
})

describe('L3: cover links are https only', () => {
  it('drops a javascript: or http: link from iTunes and Wikipedia', () => {
    const base = { artistName: 'Kraftwerk', trackName: 'Autobahn', collectionName: 'Autobahn', artworkUrl100: 'https://is1-ssl.mzstatic.com/x/100x100bb.jpg' }
    const hit = pickItunes(cleanQuery('Kraftwerk', 'Autobahn')!, [{ ...base, trackViewUrl: 'javascript:alert(1)', collectionViewUrl: 'http://music.apple.com/c' }] as never)
    expect(hit?.link).toBeUndefined()
    expect(wikiHitFromSummary({ thumbnail: { source: 'https://upload.wikimedia.org/a.jpg' }, content_urls: { desktop: { page: 'javascript:alert(1)' } } })?.link).toBeUndefined()
  })
})
