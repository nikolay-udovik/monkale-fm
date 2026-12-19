// Settings → Data → Recent Stations (user, 2026-12-19): on by default, each Station kept 30 days after it last played
// (7, 90, forever); off remembers nothing, empties the list and hides the Recent tab. And [ erase everything ] starts fresh.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, history, settings } from '../core/store'
import type { HistoryEntry } from '../core/types'
import { kv, setMemoryOnly } from '../core/storage'
import { confirmClearRecent, initRecent, pruneRecent } from './recent'
import { libraryFilter, libraryFilters, shownFilter, watchSongsTab } from './state'
import { sectionRows } from '../ui/settingsModel'
import { confirmRequest } from '../social/modals'
import { confirmEraseEverything } from '../data/erase'
import { CACHE_KEY as COVERS_KEY } from '../extras/covers'
import { STATE_KEY } from '../core/persist'
import { SONGLOG_KEY } from './songlog'

const DAY = 86_400_000
const NOW = 100 * DAY
const h = (uuid: string, daysAgo: number): HistoryEntry => ({ station: { uuid, name: uuid, url: `https://${uuid}.example/`, tags: [] }, playedAt: NOW - daysAgo * DAY })

afterEach(() => {
  settings.value = { ...DEFAULT_SETTINGS }
  history.value = []
  libraryFilter.value = 'favorites'
  setMemoryOnly(null)
})

describe('Recent: how long it keeps a Station', () => {
  it('pruneRecent keeps what played within the days; 0 keeps all; nothing to drop returns the same list', () => {
    const list = [h('a', 1), h('b', 29), h('c', 31)]
    expect(pruneRecent(list, 30, NOW).map((x) => x.station.uuid)).toEqual(['a', 'b'])
    expect(pruneRecent(list, 0, NOW)).toBe(list)
    expect(pruneRecent(list.slice(0, 2), 30, NOW)).not.toBe(list)
  })
  it('on boot, and when the keep time changes, old Stations go; off empties the list', () => {
    history.value = [h('a', 1), h('b', 20), h('c', 40)]
    const stop = initRecent(() => NOW)
    expect(history.value.map((x) => x.station.uuid)).toEqual(['a', 'b']) // default 30 days
    settings.value = { ...settings.value, recentDays: 7 }
    expect(history.value.map((x) => x.station.uuid)).toEqual(['a'])
    settings.value = { ...settings.value, recentOn: false }
    expect(history.value).toEqual([])
    stop()
  })
  it('off: the Recent tab hides, and an open Recent falls back to Favorites', () => {
    const stop = watchSongsTab()
    libraryFilter.value = 'recent'
    expect(libraryFilters().map((f) => f.id)).toEqual(['favorites', 'recent', 'tracks'])
    settings.value = { ...settings.value, recentOn: false }
    expect(libraryFilters().map((f) => f.id)).toEqual(['favorites', 'tracks'])
    expect(shownFilter.value).toBe('favorites')
    expect(libraryFilter.value).toBe('favorites')
    stop()
  })
  it('Settings → Data: the switch (on by default) and the keep time while on', () => {
    const row = (k: string) => sectionRows('data').find((r) => r.key === k)
    expect(row('recentOn')).toMatchObject({ label: 'Recent Stations', value: 'on' })
    expect(row('recentDays')!.value).toBe('30 days')
    row('recentDays')!.adjust!(1)
    expect(settings.value.recentDays).toBe(90)
    row('recentOn')!.activate!()
    expect(row('recentDays')).toBeUndefined()
  })
})

describe('[ clear Recent ]', () => {
  it('asks first; Cancel keeps the list, Clear empties it; nothing to clear asks nothing', async () => {
    history.value = [h('a', 1), h('b', 2)]
    const no = confirmClearRecent()
    expect(confirmRequest.value?.body.join(' ')).toContain('2 Stations')
    confirmRequest.value!.resolve(false)
    expect(await no).toBe(false)
    expect(history.value).toHaveLength(2)
    const yes = confirmClearRecent()
    confirmRequest.value!.resolve(true)
    expect(await yes).toBe(true)
    expect(history.value).toEqual([])
    expect(await confirmClearRecent()).toBe(false)
  })
})

describe('[ erase everything ]', () => {
  it('asks first; Cancel keeps it all; Erase removes every key of the app (and only those), then reloads', async () => {
    setMemoryOnly(true)
    for (const k of [STATE_KEY, SONGLOG_KEY, COVERS_KEY, 'mr:v1:social-key-test']) kv.setItem(k, '1')
    kv.setItem('other-site', 'keep')
    const reload = vi.fn()
    const no = confirmEraseEverything(reload)
    expect(confirmRequest.value?.title).toBe('Erase everything?')
    expect(confirmRequest.value?.body.join(' ')).toContain('someone new')
    confirmRequest.value!.resolve(false)
    expect(await no).toBe(false)
    expect(kv.getItem(SONGLOG_KEY)).toBe('1')
    const yes = confirmEraseEverything(reload)
    confirmRequest.value!.resolve(true)
    expect(await yes).toBe(true)
    for (const k of [STATE_KEY, SONGLOG_KEY, COVERS_KEY, 'mr:v1:social-key-test']) expect(kv.getItem(k)).toBeNull()
    expect(kv.getItem('other-site')).toBe('keep')
    expect(reload).toHaveBeenCalledOnce()
  })
})
