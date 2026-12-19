// Radio Monte Carlo packs its track data into the stream title with `~` (user, 2026-12-19: one song logged 4 times, 46 lines
// in 10 minutes): the times in it change on every update, so each update looked like a new song.
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, nowPlaying, settings } from '../core/store'
import type { Station } from '../core/types'
import { cleanStreamTitle } from '../core/util'
import { titleFields } from '../audio/icy'
import { addSong, repairSongs, songOf, type SongEntry } from './songlog'

const RMC = (start: string, end: string, pos: string) =>
  `Let's Go~Jaden Bojsen & David Guetta~~2024~UKWLG2400097~158~2026-12-19T${start}~2026-12-19T${end}~Radio Monte Carlo Running~${pos}~a7f9f973-d626-48ca-bec5-1cb2239598f7`
const ST: Station = { uuid: 'a1622d2e-280f-4b21-ac4c-6ff3daf3971e', name: 'RMC Running', url: 'http://edge.radiomontecarlo.net/rmcweb021', tags: [] }

afterEach(() => {
  settings.value = { ...DEFAULT_SETTINGS }
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
})

describe('cleanStreamTitle', () => {
  it('a packed title becomes Artist - Title, whatever its times', () => {
    expect(cleanStreamTitle(RMC('09:09:19', '09:11:00', '101.68'))).toBe("Jaden Bojsen & David Guetta - Let's Go")
    expect(cleanStreamTitle(RMC('09:09:49', '09:11:30', '71.1'))).toBe("Jaden Bojsen & David Guetta - Let's Go")
  })
  it('anything else stays as it was', () => {
    expect(cleanStreamTitle('  Miles Davis - So What ')).toBe('Miles Davis - So What')
    expect(cleanStreamTitle('Artist ~ Remix~2')).toBe('Artist ~ Remix~2') // a tilde in a name, no packed fields
    expect(cleanStreamTitle('a~b~c~d')).toBe('a~b~c~d')
  })
  it('nowPlaying gets the artist and track split out', () => {
    expect(titleFields(RMC('09:09:19', '09:11:00', '101.68'))).toEqual({ title: "Jaden Bojsen & David Guetta - Let's Go", artist: 'Jaden Bojsen & David Guetta', track: "Let's Go" })
  })
})

describe('the Song log keeps one line per song', () => {
  it('updates of one song with new times log once', () => {
    let log: SongEntry[] = []
    for (const [s, e, p] of [['09:09:19', '09:11:00', '101.68'], ['09:09:39', '09:11:20', '81'], ['09:10:19', '09:12:00', '41']]) {
      const e2 = songOf({ ...IDLE_NOW_PLAYING, station: ST, state: 'playing', ...titleFields(RMC(s!, e!, p!)) }, Date.now())!
      log = addSong(log, e2)
    }
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ artist: 'Jaden Bojsen & David Guetta', track: "Let's Go" })
  })
  it('a log written before this is repaired on load: repeats fold, a like is kept, other songs stay', () => {
    const raw = (at: number, title: string, extra: Partial<SongEntry> = {}): SongEntry => ({ at, uuid: ST.uuid, station: 'RMC Running', title, ...extra })
    const stored = [
      raw(5, 'Dua Lipa - Levitating', { artist: 'Dua Lipa', track: 'Levitating' }),
      raw(4, RMC('09:10:19', '09:12:00', '41')),
      raw(3, RMC('09:09:59', '09:11:40', '61'), { liked: true }),
      raw(2, RMC('09:09:39', '09:11:20', '81')),
      raw(1, RMC('09:09:19', '09:11:00', '101.68')),
    ]
    const fixed = repairSongs(stored)
    expect(fixed.map((e) => e.title)).toEqual(['Dua Lipa - Levitating', "Jaden Bojsen & David Guetta - Let's Go"])
    expect(fixed[1]).toMatchObject({ at: 1, liked: true, artist: 'Jaden Bojsen & David Guetta' })
    expect(repairSongs(fixed)).toBe(fixed) // nothing left to repair: the same list
  })
})
