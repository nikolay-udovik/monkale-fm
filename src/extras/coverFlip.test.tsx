import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, cover, nowPlaying, settings } from '../core/store'
import type { Station } from '../core/types'
import { CoverView, coverFlip } from './CoverView'

const ST = { uuid: 'a', name: 'A', url: 'https://a.example/live', tags: [], favicon: 'https://a.example/logo.png' } as Station
let host: HTMLElement
beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  settings.value = { ...DEFAULT_SETTINGS, coverStyle: 'image' }
  nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing' }
  cover.value = { url: 'https://img.example/song.jpg', source: 'itunes' }
  coverFlip.value = null
})
afterEach(() => {
  render(null, host)
  host.remove()
})
const img = () => host.querySelector('img')?.getAttribute('src')

describe('the big cover flips between the song and the Station logo (user, 2026-12-18)', () => {
  it('starts on the song; a click shows the logo, another the song again', () => {
    render(<CoverView size="lg" flip />, host)
    expect(img()).toBe('https://img.example/song.jpg')
    act(() => host.querySelector<HTMLButtonElement>('.mr-cover-flip')!.click())
    expect(img()).toBe('https://a.example/logo.png')
    act(() => host.querySelector<HTMLButtonElement>('.mr-cover-flip')!.click())
    expect(img()).toBe('https://img.example/song.jpg')
  })
  it('Settings → Cover shows: Station logo starts on the logo', () => {
    settings.value = { ...settings.value, coverShows: 'logo' }
    render(<CoverView size="lg" flip />, host)
    expect(img()).toBe('https://a.example/logo.png')
  })
  it('no flip without both, nor where it is not asked for', () => {
    cover.value = { url: 'https://a.example/logo.png', source: 'favicon' }
    render(<CoverView size="lg" flip />, host)
    expect(host.querySelector('.mr-cover-flip')).toBeNull()
    cover.value = { url: 'https://img.example/song.jpg', source: 'itunes' }
    render(<CoverView size="lg" />, host)
    expect(host.querySelector('.mr-cover-flip')).toBeNull()
  })
  it('a flip belongs to its Station: the next one starts on the default', () => {
    coverFlip.value = { uuid: 'a', side: 'logo' }
    nowPlaying.value = { ...nowPlaying.value, station: { ...ST, uuid: 'b' } }
    render(<CoverView size="lg" flip />, host)
    expect(img()).toBe('https://img.example/song.jpg')
  })
})
