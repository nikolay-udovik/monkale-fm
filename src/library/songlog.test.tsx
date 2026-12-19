import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'

vi.mock('../core/util', async (orig) => ({ ...(await orig<typeof import('../core/util')>()), downloadBlob: vi.fn() }))

import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, activeTab, cursors, favorites, history, nowPlaying, settings, status } from '../core/store'
import type { NowPlaying, Station } from '../core/types'
import { setMemoryOnly, kv } from '../core/storage'
import { downloadBlob } from '../core/util'
import {
  SONGLOG_KEY,
  SONGLOG_MAX,
  addSong,
  captureSong,
  csvCell,
  initSongLog,
  loadSongLog,
  pruneSongs,
  clearSongLog,
  sanitizeSongs,
  songLog,
  songOf,
  songTime,
  songsAt,
  songsCsv,
  songsFileName,
  songsText,
  type SongEntry,
} from './songlog'
import { initLibrary } from '.'
import { LibraryView } from './LibraryView'
import { libraryFilter, shownFilter } from './state'
import { rowTime, songsNoteText } from './SongsView'
import { dispatchKey } from '../ui/keymap'
import { sectionRows } from '../ui/settingsModel'
import { dataDangerOpen } from '../ui/state'
import { confirmRequest } from '../social/modals'

const DAY = 86_400_000
const st = (uuid: string, name = `Station ${uuid}`): Station => ({ uuid, name, url: `https://${uuid}.example/s`, tags: [] })
const np = (station: Station | null, f: Partial<NowPlaying> = {}): NowPlaying => ({ ...IDLE_NOW_PLAYING, station, state: 'playing', access: 'cors', ...f })
const raw = (t: string) => {
  const i = t.indexOf(' - ')
  return i > 0 ? { title: t, artist: t.slice(0, i), track: t.slice(i + 3) } : { title: t, artist: undefined, track: t }
}
const entry = (at: number, uuid: string, title: string, extra: Partial<SongEntry> = {}): SongEntry => ({ at, uuid, station: `Station ${uuid}`, title, ...extra })
const key = (k: string, extra: object = {}) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1, ...extra })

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
  songLog.value = []
})

describe('songOf: what is worth a line', () => {
  const a = st('a', 'Mango Radio')
  it('a playing Station with a title; split into artist and track when it splits', () => {
    expect(songOf(np(a, raw('Daft Punk - Da Funk')), 5)).toEqual({ at: 5, uuid: 'a', station: 'Mango Radio', artist: 'Daft Punk', track: 'Da Funk', title: 'Daft Punk - Da Funk' })
    expect(songOf(np(a, raw('Jingle')), 5)).toEqual({ at: 5, uuid: 'a', station: 'Mango Radio', title: 'Jingle' })
  })
  it('skips no Station, not playing, an empty title, and the Station name as title (any case)', () => {
    expect(songOf(np(null, raw('X - Y')), 1)).toBeNull()
    expect(songOf(np(a, { ...raw('X - Y'), state: 'loading' }), 1)).toBeNull()
    expect(songOf(np(a, { ...raw('X - Y'), state: 'paused' }), 1)).toBeNull()
    expect(songOf(np(a, { title: '  ' }), 1)).toBeNull()
    expect(songOf(np(a, raw('mango radio')), 1)).toBeNull()
  })
})

describe('addSong: no song twice', () => {
  it('a consecutive repeat on the same Station is not added; another Station may log the same song', () => {
    let l = addSong([], entry(1, 'a', 'X - Y', { artist: 'X', track: 'Y' }))
    expect(addSong(l, entry(2, 'a', 'X - Y', { artist: 'X', track: 'Y' }))).toBe(l)
    l = addSong(l, entry(3, 'b', 'X - Y', { artist: 'X', track: 'Y' }))
    expect(l.map((e) => e.uuid)).toEqual(['b', 'a'])
    // back on a, still the same song: the last one logged for a
    expect(addSong(l, entry(4, 'a', 'x - y'))).toBe(l)
    expect(addSong(l, entry(5, 'a', 'Z')).length).toBe(3)
  })
  it('the raw title first, then the same song split: one line, with the artist and track filled in', () => {
    const l = addSong([], entry(1, 'a', 'X – Y'))
    const m = addSong(l, entry(2, 'a', 'X – Y', { artist: 'X', track: 'Y' }))
    expect(m).toHaveLength(1)
    expect(m[0]).toEqual({ at: 1, uuid: 'a', station: 'Station a', title: 'X – Y', artist: 'X', track: 'Y' })
  })
  it('the same song by its artist and track under another raw spelling is a repeat', () => {
    const l = addSong([], entry(1, 'a', 'X - Y', { artist: 'X', track: 'Y' }))
    expect(addSong(l, entry(2, 'a', 'X — Y', { artist: 'X', track: 'Y' }))).toBe(l)
  })
})

describe('capture (initSongLog)', () => {
  let stop: () => void
  afterEach(() => stop?.())

  it('logs each new song while on, newest first, saved under its own key', () => {
    stop = initSongLog()
    const a = st('a')
    nowPlaying.value = np(a, raw('A - One'))
    nowPlaying.value = { ...nowPlaying.value, thumb: 'https://x/1.jpg' } // a cover: same song
    nowPlaying.value = np(a, raw('B - Two'))
    expect(songLog.value.map((e) => e.track)).toEqual(['Two', 'One'])
    expect(JSON.parse(kv.getItem(SONGLOG_KEY)!)).toHaveLength(2)
    expect(songsAt('a', 1).map((e) => e.track)).toEqual(['Two'])
    expect(songsAt('zzz')).toEqual([])
  })
  it('off: nothing is logged, and what was logged stays', () => {
    kv.setItem(SONGLOG_KEY, JSON.stringify([entry(Date.now(), 'a', 'Old')]))
    settings.value = { ...settings.value, trackLog: false }
    stop = initSongLog()
    nowPlaying.value = np(st('a'), raw('A - One'))
    expect(songLog.value.map((e) => e.title)).toEqual(['Old'])
  })
  it('a pause and resume, or a clear, does not log the same song again', () => {
    stop = initSongLog()
    const a = st('a')
    nowPlaying.value = np(a, raw('A - One'))
    nowPlaying.value = { ...nowPlaying.value, state: 'paused' }
    nowPlaying.value = { ...nowPlaying.value, state: 'playing' }
    expect(songLog.value).toHaveLength(1)
    clearSongLog()
    expect(songLog.value).toEqual([])
    expect(kv.getItem(SONGLOG_KEY)).toBeNull()
    nowPlaying.value = { ...nowPlaying.value, thumb: 'https://x/2.jpg' }
    expect(songLog.value).toEqual([])
  })
  it('captureSong ignores a Station that sends its own name', () => {
    nowPlaying.value = np(st('a', 'Radio X'), raw('RADIO X'))
    expect(captureSong()).toBe(false)
  })
})

describe('keep time and cap', () => {
  const now = 1_000 * DAY
  it('pruneSongs drops what is older than the days; 0 keeps all; at most SONGLOG_MAX', () => {
    const l = [entry(now - 1 * DAY, 'a', '1'), entry(now - 8 * DAY, 'a', '8'), entry(now - 40 * DAY, 'a', '40')]
    expect(pruneSongs(l, 7, now).map((e) => e.title)).toEqual(['1'])
    expect(pruneSongs(l, 30, now).map((e) => e.title)).toEqual(['1', '8'])
    expect(pruneSongs(l, 0, now)).toHaveLength(3)
    const many = Array.from({ length: SONGLOG_MAX + 10 }, (_, i) => entry(now - i, 'a', `t${i}`))
    const kept = pruneSongs(many, 0, now)
    expect(kept).toHaveLength(SONGLOG_MAX)
    expect(kept[0]!.title).toBe('t0')
  })
  it('on load: old songs go, and storage is rewritten', () => {
    kv.setItem(SONGLOG_KEY, JSON.stringify([entry(now - DAY, 'a', 'new'), entry(now - 31 * DAY, 'a', 'old')]))
    loadSongLog(now)
    expect(songLog.value.map((e) => e.title)).toEqual(['new'])
    expect(JSON.parse(kv.getItem(SONGLOG_KEY)!)).toHaveLength(1)
  })
  it('when the setting changes: a shorter keep time prunes at once', () => {
    const t = Date.now()
    kv.setItem(SONGLOG_KEY, JSON.stringify([entry(t - DAY, 'a', 'new'), entry(t - 20 * DAY, 'a', 'mid')]))
    settings.value = { ...settings.value, trackLogDays: 30 }
    const stop = initSongLog()
    expect(songLog.value).toHaveLength(2)
    settings.value = { ...settings.value, trackLogDays: 7 }
    expect(songLog.value.map((e) => e.title)).toEqual(['new'])
    stop()
  })
})

describe('sanitizeSongs: stored data is untrusted', () => {
  it('drops bad entries, cleans text, keeps artist and track only together, sorts newest first', () => {
    const out = sanitizeSongs([
      { at: 1, uuid: 'a', station: 'S', title: 'one' },
      { at: 3, uuid: 'b', station: 'S‮\u0007', title: 'two\nlines', artist: 'A', track: 'T', extra: 'x' },
      { at: 2, uuid: 'c', station: 'S', title: 'half', artist: 'A' },
      { at: 'now', uuid: 'd', station: 'S', title: 'x' },
      { at: 4, uuid: '../evil', station: 'S', title: 'x' },
      { at: 5, uuid: 'e', station: '', title: 'x' },
      { at: 6, uuid: 'f', station: 'S' },
      null,
      'str',
      [1],
    ])
    expect(out).toEqual([
      { at: 3, uuid: 'b', station: 'S', artist: 'A', track: 'T', title: 'two lines' },
      { at: 2, uuid: 'c', station: 'S', title: 'half' },
      { at: 1, uuid: 'a', station: 'S', title: 'one' },
    ])
    expect(sanitizeSongs({ not: 'an array' })).toEqual([])
    expect(sanitizeSongs(JSON.parse('[{"__proto__":{"x":1},"at":1,"uuid":"a","station":"S","title":"t"}]'))).toEqual([{ at: 1, uuid: 'a', station: 'S', title: 't' }])
  })
  it('caps a long title', () => {
    expect([...sanitizeSongs([{ at: 1, uuid: 'a', station: 'S', title: 'x'.repeat(1000) }])[0]!.title]).toHaveLength(300)
  })
})

describe('export builders', () => {
  const t0 = new Date(2026, 11, 17, 9, 5).getTime()
  const list = [
    entry(t0 + 120_000, 'b', '=HYPERLINK("x")', { station: 'Rock, "Live"' }),
    entry(t0 + 60_000, 'a', 'Jingle'),
    entry(t0, 'a', 'X - Y', { artist: 'X', track: 'Y' }),
  ]
  it('csvCell quotes per RFC 4180 and neutralises formulas', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
    expect(csvCell('=1+1')).toBe("'=1+1")
    expect(csvCell('+1')).toBe("'+1")
    expect(csvCell('-1')).toBe("'-1")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('=A1,B1')).toBe(`"'=A1,B1"`)
  })
  it('CSV: header, oldest first, local time, artist empty when not split', () => {
    expect(songsCsv(list).split('\r\n')).toEqual([
      'time,station,artist,title',
      '2026-12-17 09:05,Station a,X,Y',
      '2026-12-17 09:06,Station a,,Jingle',
      `2026-12-17 09:07,"Rock, ""Live""",,"'=HYPERLINK(""x"")"`,
      '',
    ])
    expect(songTime(t0)).toBe('2026-12-17 09:05')
  })
  it('text: one Artist - Title per line, oldest first, each song once', () => {
    const dup = [entry(5, 'b', 'x - y', { artist: 'x', track: 'y' }), ...list]
    expect(songsText(dup)).toBe('X - Y\nJingle\n=HYPERLINK("x")\n')
    expect(songsText([])).toBe('')
  })
  it('file names', () => {
    expect(songsFileName('csv', new Date(2026, 0, 2))).toBe('monkalefm-songs-2026-01-02.csv')
    expect(songsFileName('txt', new Date(2026, 0, 2))).toBe('monkalefm-songs-2026-01-02.txt')
  })
  it('row time: hh:mm today, mm-dd hh:mm before; the note says what the log is and when it is wiped', () => {
    const now = new Date(2026, 11, 17, 12, 0).getTime()
    expect(rowTime(t0, now)).toBe('09:05')
    expect(rowTime(t0 - DAY, now)).toBe('12-16 09:05')
    expect(songsNoteText(1)).toBe("Songs you hear on the radio land here. They're wiped after 24 hours unless you ♥ save them. Export them to build a playlist in another app.")
    expect(songsNoteText(30)).toContain("wiped after 30 days unless you ♥ save them")
    expect(songsNoteText(7, false)).toContain("wiped after 7 days, ♥ saved ones too.")
    expect(songsNoteText(0)).toContain('They stay until you clear them.')
  })
})

describe('Library → Songs', () => {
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
    songLog.value = [entry(Date.now(), 'b', 'C - Three', { artist: 'C', track: 'Three', station: 'Bravo FM' }), entry(Date.now() - 60_000, 'a', 'Jingle', { station: 'Alpha' })]
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<LibraryView />, root))
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    stop()
    vi.mocked(downloadBlob).mockClear()
  })
  const chips = () => [...root.querySelectorAll('.mr-subtab')].map((c) => c.textContent?.replace(/\s+/g, ' ').trim())
  const btn = (label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(label)) as HTMLButtonElement

  it('the tab shows with its count while on, and hides when off', () => {
    expect(chips()).toEqual(['[ ★ Favorites 0 ]', '[ ⟲ Recent 0 ]', '[ ♪ Songs 2 ]'])
    act(() => void (settings.value = { ...settings.value, trackLog: false }))
    expect(chips()).toEqual(['[ ★ Favorites 0 ]', '[ ⟲ Recent 0 ]'])
  })
  it('lists the songs newest first with the Station muted, under the note', () => {
    act(() => void (libraryFilter.value = 'tracks'))
    expect([...root.querySelectorAll('.lib-song__line')].map((n) => n.textContent)).toEqual(['C – Three', 'Jingle'])
    expect([...root.querySelectorAll('.lib-song__station')].map((n) => n.textContent)).toEqual(['Bravo FM', 'Alpha'])
    expect(root.querySelector('.lib__note')!.textContent).toContain('Songs you hear on the radio land here.')
    expect(root.querySelector('.mr-box__right')!.textContent).toBe('2 songs')
  })
  it('turning the log off while on Songs falls back to Favorites', () => {
    act(() => void (libraryFilter.value = 'tracks'))
    act(() => void (settings.value = { ...settings.value, trackLog: false }))
    expect(libraryFilter.value).toBe('favorites')
    expect(shownFilter.value).toBe('favorites')
    expect(root.querySelector('.lib__songs')).toBeNull()
  })
  it('export CSV and text download the right files', () => {
    act(() => void (libraryFilter.value = 'tracks'))
    act(() => btn('export CSV').click())
    act(() => btn('export text').click())
    const calls = vi.mocked(downloadBlob).mock.calls
    expect(calls.map((c) => c[1])).toEqual([expect.stringMatching(/^monkalefm-songs-\d{4}-\d\d-\d\d\.csv$/), expect.stringMatching(/\.txt$/)])
    expect(calls[0]![0].type).toContain('text/csv')
  })
  it("clear asks in the app's own dialog (no browser dialog); Cancel keeps the log, Clear empties it", async () => {
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    act(() => void (libraryFilter.value = 'tracks'))
    act(() => btn('[ clear ]').click())
    expect(confirmRequest.value?.title).toBe('Clear the song log?')
    expect(confirmRequest.value?.body.join(' ')).toContain('2 songs')
    await act(async () => confirmRequest.value!.resolve(false))
    expect(songLog.value).toHaveLength(2)
    act(() => btn('[ clear ]').click())
    await act(async () => confirmRequest.value!.resolve(true))
    expect(songLog.value).toEqual([])
    expect(root.textContent).toContain('No songs yet')
    expect(confirm).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
  it('j/k move and Enter copies the song under the cursor; a click copies too', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    act(() => void (libraryFilter.value = 'tracks'))
    act(() => void dispatchKey(key('j')))
    expect(root.querySelector('.lib-song.is-sel .lib-song__line')!.textContent).toBe('Jingle')
    await act(async () => void dispatchKey(key('Enter')))
    expect(writeText).toHaveBeenLastCalledWith('Jingle')
    await act(async () => (root.querySelector('.mr-vl__row[data-i="0"]') as HTMLElement).click())
    expect(writeText).toHaveBeenLastCalledWith('C - Three')
    expect(status.value?.text).toBe('copied: C - Three')
  })
})

describe('Settings → Data: Song log rows', () => {
  const row = (k: string) => sectionRows('data').find((r) => r.key === k)
  it('a switch, the keep time (only while on), and a clear that asks first', async () => {
    expect(row('trackLog')!.value).toBe('on')
    expect(row('trackLogDays')!.value).toBe('24 hours')
    row('trackLogDays')!.adjust!(1)
    expect(settings.value.trackLogDays).toBe(7)
    row('trackLogDays')!.adjust!(1)
    row('trackLogDays')!.adjust!(1)
    expect(settings.value.trackLogDays).toBe(90)
    row('trackLogDays')!.adjust!(1)
    expect(settings.value.trackLogDays).toBe(0)
    expect(row('trackLogDays')!.value).toBe('forever')
    row('trackLog')!.activate!()
    expect(settings.value.trackLog).toBe(false)
    expect(row('trackLogDays')).toBeUndefined()
    songLog.value = [entry(1, 'a', 'x')]
    dataDangerOpen.value = true // the clears live in the danger zone
    row('songlog:clear')!.activate!()
    expect(confirmRequest.value?.body.join(' ')).toContain('the song kept on this device')
    confirmRequest.value!.resolve(true)
    await Promise.resolve()
    expect(songLog.value).toEqual([])
    dataDangerOpen.value = false
  })
})
