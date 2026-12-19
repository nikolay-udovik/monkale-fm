import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, cover, nowPlaying, settings } from '../core/store'
import type { Station } from '../core/types'
import { PlayerBar } from './PlayerBar'

const st = (extra: Partial<Station> = {}): Station => ({ uuid: 'u1', name: 'Radio Paradise', url: 'https://r.example/live', tags: [], ...extra }) as unknown as Station

let host: HTMLElement
beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  settings.value = { ...DEFAULT_SETTINGS }
  cover.value = null
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
})
afterEach(() => {
  render(null, host)
  host.remove()
})

const thumb = () => host.querySelector('.mr-thumb')
const art = () => host.querySelector<HTMLElement>('.mr-cover__frame')?.dataset.art

describe('player bar thumbnail: never empty and never a note while a Station is loaded', () => {
  it('no Station: the note glyph', () => {
    render(<PlayerBar />, host)
    expect(thumb()?.textContent).toBe('♪')
  })

  for (const style of ['pixel', 'image'] as const) {
    it(`${style} mode, Station without favicon: seeded art`, () => {
      settings.value = { ...DEFAULT_SETTINGS, coverStyle: style }
      nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(), state: 'playing' }
      render(<PlayerBar />, host)
      expect(thumb()?.textContent).not.toContain('♪')
      expect(art()).toBe('seed')
      expect(thumb()?.querySelector('canvas')).not.toBeNull()
    })

    it(`${style} mode, favicon that is blocked or fails: seeded art, not the note`, async () => {
      settings.value = { ...DEFAULT_SETTINGS, coverStyle: style }
      nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st({ favicon: 'http://nocors.example/f.png' }), state: 'playing' }
      render(<PlayerBar />, host)
      // Image mode tries a cross-origin load, then a plain one: both fail here.
      for (let i = 0; i < 2; i++) {
        const img = thumb()?.querySelector('img')
        if (img) await act(() => void img.dispatchEvent(new Event('error')))
      }
      expect(thumb()?.querySelector('img')).toBeNull()
      expect(thumb()?.textContent).not.toContain('♪')
      expect(art()).toBe('seed')
      expect(thumb()?.querySelector('canvas')).not.toBeNull()
    })
  }

  it('image mode: seeded art is under the picture from the start, and the picture replaces it once loaded', async () => {
    settings.value = { ...DEFAULT_SETTINGS, coverStyle: 'image' }
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(), state: 'playing' }
    cover.value = { url: 'https://img.example/a.jpg', source: 'itunes' }
    render(<PlayerBar />, host)
    expect(art()).toBe('seed')
    await act(() => void thumb()!.querySelector('img')!.dispatchEvent(new Event('load')))
    expect(art()).toBe('image')
  })
})
