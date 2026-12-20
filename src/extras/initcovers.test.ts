import { beforeAll, describe, expect, it } from 'vitest'
import { cover, nowPlaying, settings } from '../core/store'
import type { Station } from '../core/types'
import { CACHE_KEY, initCovers } from './covers'

const station = (uuid: string, favicon?: string): Station => ({ uuid, name: `S ${uuid}`, url: 'https://x', tags: [], favicon })

describe('initCovers', () => {
  beforeAll(() => {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ 'kraftwerk|autobahn': { t: Date.now(), a: Date.now(), url: 'https://c/1.jpg', src: 'caa' } }),
    )
    initCovers()
  })

  it('clears with no Station', () => {
    expect(cover.value).toBeNull()
  })

  it('uses the Station favicon (https) when there is no track', () => {
    nowPlaying.value = { ...nowPlaying.value, station: station('a', 'http://a.test/i.png'), state: 'playing' }
    expect(cover.value).toEqual({ url: 'https://a.test/i.png', source: 'favicon' })
  })

  it('uses a cached cover at once when the track is known', () => {
    nowPlaying.value = { ...nowPlaying.value, artist: 'Kraftwerk', track: 'Autobahn' }
    expect(cover.value).toEqual({ url: 'https://c/1.jpg', source: 'caa', link: undefined })
  })

  it('keeps the cover while the title stays (reconnect, access change, same title again)', () => {
    nowPlaying.value = { ...nowPlaying.value, state: 'reconnecting', access: 'none' }
    nowPlaying.value = { ...nowPlaying.value, state: 'playing', access: 'opaque', title: 'Kraftwerk - Autobahn' }
    expect(cover.value).toEqual({ url: 'https://c/1.jpg', source: 'caa', link: undefined })
    nowPlaying.value = { ...nowPlaying.value, title: undefined }
  })

  it('falls back to the favicon when the track clears, and clears on Station change', () => {
    nowPlaying.value = { ...nowPlaying.value, artist: undefined, track: undefined }
    expect(cover.value?.source).toBe('favicon')
    nowPlaying.value = { ...nowPlaying.value, station: station('b') }
    expect(cover.value).toBeNull()
  })

  it('an artist with the Station\'s name still gets its cover ("Slipknot - XIX" on the Station "Slipknot")', () => {
    nowPlaying.value = { ...nowPlaying.value, station: { ...station('k'), name: 'Kraftwerk' }, artist: 'Kraftwerk', track: 'Autobahn' }
    expect(cover.value).toEqual({ url: 'https://c/1.jpg', source: 'caa', link: undefined })
  })

  it('shows only the favicon when covers are off', () => {
    settings.value = { ...settings.value, covers: false }
    nowPlaying.value = { ...nowPlaying.value, station: station('c', 'https://c.test/i.png'), artist: 'Kraftwerk', track: 'Autobahn' }
    expect(cover.value?.source).toBe('favicon')
  })
})
