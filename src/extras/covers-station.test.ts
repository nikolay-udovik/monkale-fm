import { beforeEach, describe, expect, it } from 'vitest'
import { cover, nowPlaying, settings, DEFAULT_SETTINGS, IDLE_NOW_PLAYING } from '../core/store'
import type { Station } from '../core/types'
import { initCovers } from './covers'

const st = (uuid: string, favicon?: string): Station =>
  ({ uuid, name: uuid, url: `https://${uuid}.example/live`, tags: [], favicon }) as unknown as Station

describe('cover follows the Station, not the old stream', () => {
  beforeEach(() => {
    settings.value = { ...DEFAULT_SETTINGS, covers: false } // no network: only the favicon logic
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    cover.value = null
  })

  it('swaps to the new Station favicon at once, and to nothing when it has none', () => {
    initCovers()
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st('a', 'https://a.example/a.png'), state: 'playing', title: 'X - Y', artist: 'X', track: 'Y' }
    expect(cover.value).toEqual({ url: 'https://a.example/a.png', source: 'favicon' })
    // a song cover for A, as a lookup would have set it
    cover.value = { url: 'https://img.example/song.jpg', source: 'itunes' }
    // the Listener plays B: loading, no title yet
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st('b', 'https://b.example/b.png'), state: 'loading' }
    expect(cover.value).toEqual({ url: 'https://b.example/b.png', source: 'favicon' })
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st('c'), state: 'loading' }
    expect(cover.value).toBeNull()
  })

  it('a failed new Station shows its own favicon, not the previous song cover', () => {
    initCovers()
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st('a', 'https://a.example/a.png'), state: 'playing', artist: 'X', track: 'Y' }
    cover.value = { url: 'https://img.example/song.jpg', source: 'itunes' }
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st('b', 'https://b.example/b.png'), state: 'error', error: 'no route' }
    expect(cover.value?.url).toBe('https://b.example/b.png')
  })
})
