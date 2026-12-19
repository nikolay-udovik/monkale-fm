import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { activeTab, backupSnoozedUntil, cursors, favorites, history, lastBackupAt, settings, status } from '../core/store'
import { resetDurability, storagePersisted, storageUsage } from '../core/durability'
import { BUILD_COMMIT, BUILD_DATE, buildCopyText, buildLabel } from '../core/build'
import { sectionRows } from './settingsModel'
import { StatusLine } from './StatusLine'
import { BackupReminder } from '../library/LibraryView'
import { libraryFilter } from '../library/state'
import * as data from '../data'

vi.mock('../data', async (orig) => ({ ...(await orig<typeof import('../data')>()), exportJson: vi.fn() }))

const fav = (i: number) => ({ station: { uuid: `u${i}`, name: `S${i}`, url: `https://s${i}.example/`, tags: [] }, addedAt: i })

describe('Settings → Data: the storage line', () => {
  afterEach(() => resetDurability())
  const row = (k: string) => sectionRows('data').find((r) => r.key === k)
  it('says how much is used; no [ keep permanently ] button (user, 2026-12-19: it read as nothing)', () => {
    storagePersisted.value = true
    storageUsage.value = { usage: 2_500_000, quota: 1e9 }
    expect(row('storage')).toMatchObject({ label: 'Storage', value: '2.5 MB used', tone: 'muted' })
    expect(row('storage:keep')).toBeUndefined()
  })
  it('in a browser that may clear it, says so in the warn colour', () => {
    storagePersisted.value = false
    storageUsage.value = { usage: 2_500_000, quota: 1e9 }
    expect(row('storage')).toMatchObject({ value: '2.5 MB used · the browser may clear it', tone: 'warn' })
  })
  it('storage, then the folded danger zone, come last in Data; opened, it holds the three clears', () => {
    const keys = () => sectionRows('data').map((r) => r.key)
    expect(keys().slice(-2)).toEqual(['storage', 'grp:data:danger'])
    sectionRows('data').find((r) => r.key === 'grp:data:danger')!.activate!()
    expect(keys().slice(-4)).toEqual(['grp:data:danger', 'songlog:clear', 'recent:clear', 'erase:all'])
    sectionRows('data').find((r) => r.key === 'grp:data:danger')!.activate!()
  })
  it('has no one-address note (About says it), and has a backup reminder switch (default on)', () => {
    expect(row('storage:note')).toBeUndefined()
    const sw = row('backupReminder')!
    expect(sw).toMatchObject({ label: 'Backup reminder', kind: 'toggle', value: 'on' })
    sw.activate!()
    expect(settings.value.backupReminder).toBe(false)
    expect(row('backupReminder')!.value).toBe('off')
    sw.activate!()
  })
})

describe('Library → Favorites: the backup reminder', () => {
  let root: HTMLElement
  const mount = () => {
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<BackupReminder />, root))
  }
  beforeEach(() => {
    favorites.value = Array.from({ length: 12 }, (_, i) => fav(i))
    lastBackupAt.value = 0
    backupSnoozedUntil.value = 0
    vi.mocked(data.exportJson).mockClear()
  })
  afterEach(() => {
    render(null, root)
    root.remove()
    favorites.value = []
    lastBackupAt.value = 0
    backupSnoozedUntil.value = 0
  })
  it('shows the count, the last backup and two buttons', () => {
    mount()
    expect(root.textContent).toBe('[--] 12 Favorites, last backup: never · [ back up ] [ later ]')
  })
  it('[ back up ] runs the export; [ later ] snoozes 30 days and hides it', () => {
    mount()
    const [backUp, later] = [...root.querySelectorAll('button')]
    act(() => (backUp as HTMLButtonElement).click())
    expect(data.exportJson).toHaveBeenCalledWith({ includeAccountKey: false })
    act(() => (later as HTMLButtonElement).click())
    expect(backupSnoozedUntil.value).toBeGreaterThan(Date.now() + 29 * 24 * 3600 * 1000)
    expect(root.textContent).toBe('')
  })
  it('is absent with 9 Favorites, after a recent export, and when switched off', () => {
    favorites.value = favorites.value.slice(0, 9)
    mount()
    expect(root.textContent).toBe('')
    favorites.value = Array.from({ length: 12 }, (_, i) => fav(i))
    act(() => void (lastBackupAt.value = Date.now() - 24 * 3600 * 1000))
    expect(root.textContent).toBe('')
    lastBackupAt.value = 0
    act(() => void (settings.value = { ...settings.value, backupReminder: false }))
    expect(root.textContent).toBe('')
    settings.value = { ...settings.value, backupReminder: true }
  })
  it('mentions how long ago the last backup was', () => {
    lastBackupAt.value = Date.now() - 40 * 24 * 3600 * 1000
    mount()
    expect(root.textContent).toContain('last backup: 6w ago')
  })
})

describe('the build in the status line and About', () => {
  let root: HTMLElement
  beforeEach(() => {
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<StatusLine />, root))
    status.value = null
  })
  afterEach(() => {
    render(null, root)
    root.remove()
    status.value = null
    activeTab.value = 'library'
    libraryFilter.value = 'favorites'
    cursors.value = {}
    history.value = []
  })
  const tag = () => root.querySelector<HTMLButtonElement>('.mr-status__build')!
  it('shows the commit, muted, as the last thing on the right', () => {
    const right = root.querySelector('.mr-status__right')!
    expect(right.lastElementChild).toBe(tag())
    expect(tag().textContent).toBe(BUILD_COMMIT)
    expect(tag().classList.contains('tone-muted')).toBe(true)
  })
  it('has the build and its date as the tooltip', () => {
    expect(tag().title).toBe(buildLabel())
    expect(buildLabel('231b78e', '2026-12-10')).toBe('build 231b78e · 2026-12-10')
    expect(tag().title).toMatch(/^build \S+( · \d{4}-\d{2}-\d{2})?$/)
  })
  it('a click copies "MonkaleFM build <commit> (<date>)" and says so', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    expect(buildCopyText('231b78e', '2026-12-10')).toBe('MonkaleFM build 231b78e (2026-12-10)')
    act(() => tag().click())
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(buildCopyText()))
    await vi.waitFor(() => expect(status.value?.text).toBe(`copied: ${buildCopyText()}`))
    expect(status.value?.level).toBe('ok')
    expect(BUILD_DATE === '' || /^\d{4}-\d{2}-\d{2}$/.test(BUILD_DATE)).toBe(true)
  })
  it('Settings → About shows `build <commit> · <date>`', () => {
    const row = sectionRows('about').find((r) => r.key === 'about:build')!
    expect(row.value).toBe(buildLabel())
    expect(row.value).toMatch(/^build /)
  })
})
