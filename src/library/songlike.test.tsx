// Liked songs: ♡ on the song playing (player bar, Now playing, full screen, `l`) and on each row of Library → Songs;
// a liked song is marked, can be listed and exported on its own, and stays past the keep time while Keep liked songs is on.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'

vi.mock('../core/util', async (orig) => ({ ...(await orig<typeof import('../core/util')>()), downloadBlob: vi.fn() }))

import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, activeTab, cursors, favorites, history, nowPlaying, settings, status } from '../core/store'
import type { NowPlaying, Station } from '../core/types'
import { setMemoryOnly } from '../core/storage'
import { downloadBlob } from '../core/util'
import { canLike, currentSongIndex, nowLiked, pruneSongs, sanitizeSongs, songLog, toggleLike, toggleLikeNow, type SongEntry } from './songlog'
import { initLibrary } from '.'
import { LibraryView } from './LibraryView'
import { libraryFilter, likedOnly } from './state'
import { songsNoteText } from './SongsView'
import { closedNotes } from '../ui/Note'
import { dispatchKey } from '../ui/keymap'
import { keyGuide } from '../ui/keyGuide'
import { sectionRows } from '../ui/settingsModel'
import { viewport } from '../ui/mobile'

const DAY = 86_400_000
const st = (uuid: string): Station => ({ uuid, name: `Station ${uuid}`, url: `https://${uuid}.example/s`, tags: [] })
const np = (station: Station | null, f: Partial<NowPlaying> = {}): NowPlaying => ({ ...IDLE_NOW_PLAYING, station, state: 'playing', access: 'cors', ...f })
const entry = (at: number, uuid: string, title: string, extra: Partial<SongEntry> = {}): SongEntry => ({ at, uuid, station: `Station ${uuid}`, title, ...extra })
const key = (k: string) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1 })

beforeEach(() => {
  setMemoryOnly(true)
  settings.value = { ...DEFAULT_SETTINGS }
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  songLog.value = []
})
afterEach(() => {
  setMemoryOnly(null)
  settings.value = { ...DEFAULT_SETTINGS }
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  libraryFilter.value = 'favorites'
  likedOnly.value = false
})

describe('like: pure parts', () => {
  it('pruneSongs keeps an old liked song while keepLiked, and drops it when not', () => {
    const now = 100 * DAY
    const list = [entry(now - DAY, 'a', 'new'), entry(now - 40 * DAY, 'a', 'old liked', { liked: true }), entry(now - 41 * DAY, 'a', 'old')]
    expect(pruneSongs(list, 30, now).map((e) => e.title)).toEqual(['new', 'old liked'])
    expect(pruneSongs(list, 30, now, false).map((e) => e.title)).toEqual(['new'])
  })
  it('sanitizeSongs keeps liked: true and nothing else under that key', () => {
    const out = sanitizeSongs([
      { at: 2, uuid: 'a', station: 'A', title: 'x', liked: true },
      { at: 1, uuid: 'a', station: 'A', title: 'y', liked: 'yes' },
    ])
    expect(out.map((e) => e.liked)).toEqual([true, undefined])
    expect('liked' in out[1]!).toBe(false)
  })
  it('currentSongIndex: the newest line of the Station when it is the song playing or paused', () => {
    const list = [entry(3, 'b', 'B - Two', { artist: 'B', track: 'Two' }), entry(2, 'a', 'A - One', { artist: 'A', track: 'One' }), entry(1, 'a', 'Older')]
    expect(currentSongIndex(list, np(st('a'), { title: 'A - One' }))).toBe(1)
    expect(currentSongIndex(list, np(st('a'), { title: 'A - One', state: 'paused' }))).toBe(1)
    expect(currentSongIndex(list, np(st('a'), { title: 'Older' }))).toBe(-1) // not the Station's newest line
    expect(currentSongIndex(list, np(st('c'), { title: 'A - One' }))).toBe(-1)
    expect(currentSongIndex(list, np(null))).toBe(-1)
  })
})

describe('like the song playing', () => {
  it('logs the song if needed, likes it, and a second press unlikes it', () => {
    nowPlaying.value = np(st('a'), { title: 'A - One', artist: 'A', track: 'One' })
    expect(canLike.value).toBe(true)
    expect(toggleLikeNow(5)).toBe(true)
    expect(songLog.value).toEqual([{ at: 5, uuid: 'a', station: 'Station a', artist: 'A', track: 'One', title: 'A - One', liked: true }])
    expect(nowLiked.value).toBe(true)
    expect(canLike.value).toBe(true)
    expect(toggleLikeNow(6)).toBe(false)
    expect(songLog.value[0]!.liked).toBeUndefined()
    expect(nowLiked.value).toBe(false)
  })
  it('nothing to like: the log is off, or the Station sent no title', () => {
    nowPlaying.value = np(st('a'))
    expect(toggleLikeNow()).toBeNull()
    settings.value = { ...settings.value, trackLog: false }
    nowPlaying.value = np(st('a'), { title: 'A - One' })
    expect(toggleLikeNow()).toBeNull()
    expect(canLike.value).toBe(false)
    expect(songLog.value).toEqual([])
  })
  it('l likes from anywhere, and says so', () => {
    activeTab.value = 'library'
    nowPlaying.value = np(st('a'), { title: 'A - One', artist: 'A', track: 'One' })
    dispatchKey(key('l'))
    expect(nowLiked.value).toBe(true)
    expect(status.value?.text).toBe('♥ saved to your songs: A - One')
    settings.value = { ...settings.value, trackLog: false }
    dispatchKey(key('l'))
    expect(status.value?.level).toBe('warn')
  })
  it('the key guide offers l only while there is a song to like; on Songs while the log is on', () => {
    const has = (page: 'station' | 'library', focus: 'panel' | 'songs') => keyGuide(page, focus).some((g) => g.keys === 'l')
    nowPlaying.value = np(st('a')) // the Station sends no titles
    expect(has('station', 'panel')).toBe(false)
    expect(has('library', 'songs')).toBe(true)
    nowPlaying.value = np(st('a'), { title: 'A - One' })
    expect(has('station', 'panel')).toBe(true)
    settings.value = { ...settings.value, trackLog: false }
    expect(has('station', 'panel')).toBe(false)
    expect(has('library', 'songs')).toBe(false)
  })
})

describe('Library → Songs: liked songs', () => {
  let root: HTMLElement
  let stop: () => void
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    cursors.value = {}
    activeTab.value = 'library'
    favorites.value = []
    history.value = []
    stop = initLibrary()
    songLog.value = [entry(Date.now(), 'b', 'C - Three', { artist: 'C', track: 'Three', liked: true }), entry(Date.now() - 60_000, 'a', 'Jingle')]
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<LibraryView />, root))
    act(() => void (libraryFilter.value = 'tracks'))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    stop()
    vi.mocked(downloadBlob).mockClear()
  })
  const btn = (label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(label)) as HTMLButtonElement
  const hearts = () => [...root.querySelectorAll('.lib-song__like')].map((n) => n.textContent?.trim())

  it('a liked song is marked ♥, the others ♡', () => {
    expect(hearts()).toEqual(['♥', '♡'])
    expect(root.querySelector('.lib-song.is-liked .lib-song__line')!.textContent).toBe('C – Three')
  })
  it('a click on the heart likes the song and does not copy it', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await act(async () => (root.querySelectorAll('.lib-song__like')[1] as HTMLElement).click())
    expect(hearts()).toEqual(['♥', '♥'])
    expect(writeText).not.toHaveBeenCalled()
  })
  it('l on the cursor row likes or unlikes it', () => {
    act(() => void dispatchKey(key('l')))
    expect(hearts()).toEqual(['♡', '♡'])
    expect(toggleLike(songLog.value[1]!)).toBe(true)
  })
  it('[ show liked only ] lists and exports only the liked songs', () => {
    act(() => btn('show liked only').click())
    expect([...root.querySelectorAll('.lib-song__line')].map((n) => n.textContent)).toEqual(['C – Three'])
    expect(root.querySelector('.mr-box__title, .mr-box')!.textContent).toContain('Liked songs')
    act(() => btn('export text').click())
    const [blob, name] = vi.mocked(downloadBlob).mock.calls[0]!
    expect(name).toMatch(/^monkalefm-liked-songs-\d{4}-\d\d-\d\d\.txt$/)
    expect(blob.size).toBe('C - Three\n'.length)
  })
  it('on a phone: the note and an even row of four finger-sized buttons', () => {
    act(() => void (viewport.value = { w: 390, h: 844, coarse: true }))
    try {
      const bar = root.querySelector('.lib__songs.lib__songs--touch')!
      expect(bar.querySelector('.lib__note')!.textContent).toContain("They're wiped after 24 hours unless you ♥ save them.")
      expect([...bar.querySelectorAll('.lib__songs-acts button')].map((b) => b.textContent)).toEqual(['♡ liked', '⇩ CSV', '⇩ text', 'clear'])
    } finally {
      act(() => void (viewport.value = { w: 1280, h: 800, coarse: false }))
    }
  })
  it('the note says ♥ saves a song while liked ones stay; its close ✕ hides it for good', () => {
    expect(root.querySelector('.lib__note')!.textContent).toContain('unless you ♥ save them')
    expect(songsNoteText(1, false)).not.toContain('unless')
    expect(songsNoteText(0, true)).not.toContain('♥')
    act(() => (root.querySelector('.lib__note .mr-sheet__close') as HTMLButtonElement).click())
    expect(root.querySelector('.lib__note')).toBeNull()
    expect(closedNotes.value).toContain('songs')
    act(() => void (closedNotes.value = []))
  })
})

describe('Settings → Data: Keep liked songs', () => {
  const row = (k: string) => sectionRows('data').find((r) => r.key === k)
  it('on by default, shown while the log keeps songs for a time, and off prunes old liked songs at once', () => {
    const stop = initLibrary()
    expect(row('keepLiked')!.value).toBe('on')
    songLog.value = [entry(Date.now() - 40 * DAY, 'a', 'old liked', { liked: true })]
    row('keepLiked')!.activate!()
    expect(settings.value.keepLiked).toBe(false)
    expect(songLog.value).toEqual([])
    settings.value = { ...settings.value, trackLogDays: 0 }
    expect(row('keepLiked')).toBeUndefined()
    stop()
  })
})
