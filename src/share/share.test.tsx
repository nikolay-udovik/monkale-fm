import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, activeTab, nowPlaying, status } from '../core/store'
import type { Station } from '../core/types'

const byUuid = vi.hoisted(() => vi.fn())
vi.mock('../api', async (orig) => ({ ...(await orig<object>()), stationsByUuid: byUuid }))
vi.mock('../audio', async (orig) => ({ ...(await orig<object>()), playStation: vi.fn(async () => {}) }))

import { playStation } from '../audio'
import { ShareSheet, closeShare, copyStationLink, initShare, openShare, openStationLink, parseStationHash, previewStation, radioBrowserUrl, shareTarget, shareText, stationLink } from './index'

const UUID = '78012206-1aa1-11e9-a80b-52543be04c81'
const st = (uuid = UUID): Station => ({ uuid, name: 'MANGORADIO', url: 'https://x.example/s', tags: [] })

describe('stationLink', () => {
  it('is <origin><path>#station=<uuid>', () => {
    expect(stationLink({ uuid: UUID })).toBe(`${location.origin}${location.pathname}#station=${UUID}`)
  })
  it('escapes what is not url safe', () => {
    expect(stationLink({ uuid: 'a b/c' })).toContain('#station=a%20b%2Fc')
  })
  it('round-trips through parseStationHash', () => {
    const link = stationLink({ uuid: UUID })
    expect(parseStationHash(link.slice(link.indexOf('#')))).toBe(UUID)
  })
})

describe('parseStationHash', () => {
  it('reads #station=<uuid>', () => {
    expect(parseStationHash(`#station=${UUID}`)).toBe(UUID)
  })
  it('tolerates #/station= and #!station=, and extra params', () => {
    expect(parseStationHash(`#/station=${UUID}`)).toBe(UUID)
    expect(parseStationHash(`#!station=${UUID}`)).toBe(UUID)
    expect(parseStationHash(`#station=${UUID}&x=1`)).toBe(UUID)
  })
  it('decodes escapes', () => {
    expect(parseStationHash('#station=abc%2D123456')).toBe('abc-123456')
  })
  it('rejects anything else', () => {
    for (const h of ['', '#', '#station=', '#station=%E0%A4%A', '#station=../../etc', '#stations=abcdef12', '#other=1', '#station=a', `#station=${'a'.repeat(80)}`, '#station=<script>']) {
      expect(parseStationHash(h), h).toBeNull()
    }
  })
})

describe('radioBrowserUrl', () => {
  it('is the Station history page, keyed by the stationuuid', () => {
    expect(radioBrowserUrl({ uuid: UUID })).toBe(`https://www.radio-browser.info/history/${UUID}`)
  })
})

describe('deep link at boot', () => {
  beforeEach(() => {
    byUuid.mockReset()
    vi.mocked(playStation).mockClear()
    previewStation.value = null
    activeTab.value = 'library'
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    status.value = null
    history.replaceState(null, '', '/')
  })

  it('opens the Station page with the fetched Station as a pending preview, and clears the hash', async () => {
    byUuid.mockResolvedValue([st()])
    expect(await openStationLink(UUID)).toBe(true)
    expect(byUuid).toHaveBeenCalledWith([UUID])
    expect(activeTab.value).toBe('station')
    expect(previewStation.value?.uuid).toBe(UUID)
    expect(playStation).not.toHaveBeenCalled() // autoplay needs a tap
  })

  it('a Station that is gone says so and does not leave the page', async () => {
    byUuid.mockResolvedValue([])
    expect(await openStationLink(UUID)).toBe(false)
    expect(activeTab.value).toBe('library')
    expect(previewStation.value).toBeNull()
    expect(status.value?.level).toBe('warn')
  })

  it('a network failure is reported, not thrown', async () => {
    byUuid.mockRejectedValue(new Error('down'))
    expect(await openStationLink(UUID)).toBe(false)
    expect(status.value?.level).toBe('error')
  })

  it('initShare reads the hash, clears it, and a started Station clears the preview', async () => {
    byUuid.mockResolvedValue([st()])
    history.replaceState(null, '', `/#station=${UUID}`)
    initShare()
    expect(location.hash).toBe('')
    await vi.waitFor(() => expect(previewStation.value?.uuid).toBe(UUID))
    expect(activeTab.value).toBe('station')
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st('other-station-id'), state: 'playing' }
    expect(previewStation.value).toBeNull()
  })

  it('M5: with something already playing, a pasted link still never autoplays: it shows the Station and waits for play', async () => {
    byUuid.mockResolvedValue([st()])
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st('other-station-id'), state: 'playing' }
    Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: true }, configurable: true })
    await openStationLink(UUID)
    expect(playStation).not.toHaveBeenCalled()
    expect(previewStation.value?.uuid).toBe(UUID)
    // player state ticks do not drop the preview; only a different Station starting does
    nowPlaying.value = { ...nowPlaying.value, state: 'paused' }
    expect(previewStation.value?.uuid).toBe(UUID)
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st('third'), state: 'playing' }
    expect(previewStation.value).toBeNull()
  })

  it('M5: an active page (user activation) does not autoplay either', async () => {
    byUuid.mockResolvedValue([st()])
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: true }, configurable: true })
    await openStationLink(UUID)
    expect(playStation).not.toHaveBeenCalled()
    expect(previewStation.value?.uuid).toBe(UUID)
  })
})

describe('ShareSheet', () => {
  let root: HTMLElement
  beforeEach(() => {
    root = document.createElement('div')
    document.body.appendChild(root)
    shareTarget.value = null
  })
  afterEach(() => {
    act(() => render(null, root))
    root.remove()
    vi.unstubAllGlobals()
    closeShare()
  })

  it('renders nothing until a Station is shared', () => {
    act(() => render(<ShareSheet />, root))
    expect(root.innerHTML).toBe('')
  })

  it('shows the link, a QR code and the radio-browser.info button', () => {
    act(() => render(<ShareSheet />, root))
    act(() => openShare(st()))
    expect((root.querySelector('.mr-share__input') as HTMLInputElement).value).toBe(stationLink(st()))
    const qr = root.querySelector('.mr-share__qr')!.textContent!
    expect(qr.split('\n').length).toBeGreaterThan(8)
    expect(/[▀▄█]/.test(qr)).toBe(true)
    const labels = [...root.querySelectorAll('button')].map((b) => b.textContent)
    expect(labels).toContain('Copy link')
    expect(labels).toContain('Open on radio-browser.info')
  })

  it('offers the Web Share API only where it exists, and passes the link', () => {
    act(() => render(<ShareSheet />, root))
    act(() => openShare(st()))
    expect([...root.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Share…')
    closeShare()
    const share = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, share })
    act(() => openShare(st()))
    const b = [...root.querySelectorAll('button')].find((x) => x.textContent === 'Share…') as HTMLButtonElement
    expect(b).toBeTruthy()
    act(() => b.click())
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: stationLink(st()), title: 'MANGORADIO' }))
  })

  it('Open on radio-browser.info opens the history page in a new tab', () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    act(() => render(<ShareSheet />, root))
    act(() => openShare(st()))
    act(() => (([...root.querySelectorAll('button')].find((x) => x.textContent === 'Open on radio-browser.info')) as HTMLButtonElement).click())
    expect(open).toHaveBeenCalledWith(`https://www.radio-browser.info/history/${UUID}`, '_blank', 'noopener,noreferrer')
  })
})

describe('copying a station link', () => {
  it('copies one line naming the station, then the link (the messenger adds its preview card itself)', async () => {
    let copied = ''
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void (copied = t) } })
    expect(await copyStationLink(st())).toBe(true)
    expect(copied).toBe(`Listen to MANGORADIO on monkale-fm: ${stationLink(st())}`)
    expect(shareText({ uuid: UUID, name: '  ' })).toBe(`Listen to this station on monkale-fm: ${stationLink(st())}`)
  })
})
