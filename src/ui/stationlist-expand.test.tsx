import { beforeEach, describe, expect, it } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, favorites, nowPlaying, setCursor } from '../core/store'
import type { Station } from '../core/types'
import { shareTarget } from '../share'
import { StationList, expandedIndex, stationFacts } from './StationList'

const st = (uuid: string, extra: Partial<Station> = {}): Station => ({
  uuid,
  name: `Station ${uuid}`,
  url: `https://${uuid}.example/s`,
  tags: ['jazz', 'lounge'],
  country: 'Germany',
  countrycode: 'DE',
  language: 'german',
  codec: 'mp3',
  bitrate: 128,
  votes: 1234,
  homepage: `https://${uuid}.example/`,
  ...extra,
})

function mount(stations: Station[], tab: 'library' | 'discover' = 'library'): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  act(() => render(<StationList tab={tab} stations={stations} />, el))
  return el
}

beforeEach(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  favorites.value = []
  shareTarget.value = null
  document.body.innerHTML = ''
})

describe('expansion state', () => {
  it('the selected row is the expanded one, clamped into the list', () => {
    expect(expandedIndex(0, 3)).toBe(0)
    expect(expandedIndex(2, 3)).toBe(2)
    expect(expandedIndex(9, 3)).toBe(2)
    expect(expandedIndex(-1, 3)).toBe(0)
    expect(expandedIndex(0, 0)).toBe(-1)
  })

  it('exactly one row expands and it follows the cursor', () => {
    const list = [st('a'), st('b'), st('c')]
    setCursor('library', 1)
    const el = mount(list)
    expect(el.querySelectorAll('.mr-row__detail').length).toBe(1)
    const row = el.querySelector('.mr-vl__row[data-i="1"]')!
    expect(row.querySelector('.mr-row__detail')).toBeTruthy()
    expect(row.querySelector('.mr-row.is-sel')).toBeTruthy()
    el.remove()
    setCursor('library', 2)
    const el2 = mount(list)
    expect(el2.querySelector('.mr-vl__row[data-i="2"] .mr-row__detail')).toBeTruthy()
    expect(el2.querySelector('.mr-vl__row[data-i="1"] .mr-row__detail')).toBeNull()
  })

  it('the expanded row is taller by the detail height', () => {
    setCursor('library', 0)
    const el = mount([st('a'), st('b')])
    const h = (i: number) => (el.querySelector(`.mr-vl__row[data-i="${i}"]`) as HTMLElement).style.height
    expect(h(0)).toBe('60px')
    expect(h(1)).toBe('20px')
  })
})

describe('what the expanded row shows', () => {
  it('facts: country (no second flag), language, bitrate and codec, votes as ▲ (not a Favorite ♥)', () => {
    const f = stationFacts(st('a'))
    expect(f.map((x) => x.key)).toEqual(['country', 'language', 'quality', 'votes'])
    expect(f[0]!.text).toBe('Germany')
    expect(f[3]!.text).toMatch(/^▲ \S+ votes?$/)
    expect(f[1]!.text).toBe('german')
    expect(f[2]!.text).toBe('128k MP3')
    expect(stationFacts(st('b', { country: undefined, countrycode: undefined, language: undefined, bitrate: 0, codec: undefined, votes: 0 })).map((x) => x.text)).toEqual(['no stream info'])
  })

  it('a flag goes before the name in every row', () => {
    setCursor('library', 0)
    const el = mount([st('a'), st('b', { countrycode: 'FR' })])
    const flags = [...el.querySelectorAll('.c-namecell .c-flag')].map((n) => n.textContent)
    expect(flags).toEqual(['🇩🇪', '🇫🇷'])
    const cell = el.querySelector('.c-namecell')!
    expect(cell.firstElementChild?.classList.contains('c-flag')).toBe(true)
  })

  it('has the four buttons: play, favorite, share, homepage', () => {
    setCursor('library', 0)
    const el = mount([st('a')])
    const d = el.querySelector('.mr-row__detail')!
    const labels = [...d.querySelectorAll('button')].map((b) => b.textContent)
    expect(labels).toEqual(['▶ play', '♡', '⤴ share', '⌂ homepage'])
    expect(d.textContent).toContain('[jazz] [lounge]')
  })

  it('the homepage button is disabled without a homepage', () => {
    setCursor('library', 0)
    const el = mount([st('a', { homepage: undefined })])
    const b = [...el.querySelectorAll('.mr-row__detail button')].find((x) => x.textContent === '⌂ homepage') as HTMLButtonElement
    expect(b.disabled).toBe(true)
  })

  it('the favorite button toggles and the share button opens the share sheet', () => {
    setCursor('library', 0)
    const s = st('a')
    const el = mount([s])
    const btn = (t: string) => [...el.querySelectorAll('.mr-row__detail button')].find((x) => x.textContent === t) as HTMLButtonElement
    act(() => btn('♡').click())
    expect(favorites.value.map((f) => f.station.uuid)).toEqual(['a'])
    act(() => btn('⤴ share').click())
    expect(shareTarget.value?.uuid).toBe('a')
  })

  it('the play button says pause on the Station that is playing', () => {
    const s = st('a')
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: s, state: 'playing' }
    setCursor('library', 0)
    const el = mount([s])
    expect(el.querySelector('.mr-row__detail .mr-act.is-primary')?.textContent).toBe('❚❚ pause')
  })
})

describe('an http-only Station that failed here', () => {
  it('its drawer offers "↗ open stream" (a browser tab can play it) instead of play; other failures keep play', async () => {
    const { markPlayFailure, clearPlayFailure, HTTP_ONLY_TEXT } = await import('../audio')
    const http = st('h', { url: 'http://h.example/s' })
    setCursor('library', 0)
    markPlayFailure('h', HTTP_ONLY_TEXT)
    const el = mount([http])
    const open = el.querySelector('.mr-row__detail a.mr-act.is-primary') as HTMLAnchorElement
    expect(open.textContent).toBe('↗ open stream')
    expect(open.getAttribute('href')).toBe('http://h.example/s')
    expect(open.getAttribute('target')).toBe('_blank')
    clearPlayFailure('h')
    markPlayFailure('h', 'Could not play (1 URL tried): timeout')
    const el2 = mount([http])
    expect(el2.querySelector('.mr-row__detail .mr-act.is-primary')?.textContent).toBe('▶ play')
    clearPlayFailure('h')
  })
})
