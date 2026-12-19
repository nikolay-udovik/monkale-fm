import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { DEFAULT_SETTINGS, IDLE_NOW_PLAYING, cover, nowPlaying, settings } from '../core/store'
import type { Station } from '../core/types'
import { CoverView, COVER_PX, trackSeed } from './CoverView'
import { gridFor } from './pixel'
import { clearGridCache } from './pixelload'

const st = (uuid: string): Station => ({ uuid, name: `Station ${uuid}`, url: `https://${uuid}.example/live`, tags: [] }) as unknown as Station

let host: HTMLElement
beforeEach(() => {
  clearGridCache()
  host = document.createElement('div')
  document.body.appendChild(host)
  settings.value = { ...DEFAULT_SETTINGS }
  nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st('a'), state: 'playing' }
  cover.value = null
})
afterEach(() => {
  render(null, host)
  host.remove()
})

const frame = () => host.querySelector<HTMLElement>('.mr-cover__frame')

describe('CoverView', () => {
  it('defaults to pixel art', () => {
    expect(DEFAULT_SETTINGS.coverStyle).toBe('pixel')
  })

  it('renders nothing without a Station', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    render(<CoverView size="lg" />, host)
    expect(host.querySelector('.mr-cover')).toBeNull()
  })

  it('shows seeded art when there is no cover, in either mode, and never an empty frame', async () => {
    render(<CoverView size="lg" />, host)
    expect(frame()?.dataset.art).toBe('seed')
    expect(frame()?.querySelector('canvas')).not.toBeNull()
    await act(() => {
      settings.value = { ...settings.value, coverStyle: 'image' }
    })
    expect(frame()?.dataset.art).toBe('seed')
    expect(host.querySelector('img')).toBeNull()
  })

  it('never shows the raw favicon in pixel mode, and shows it in image mode', async () => {
    cover.value = { url: 'https://nocors.example/fav.png', source: 'favicon' }
    render(<CoverView size="lg" />, host)
    expect(host.querySelector('img')).toBeNull()
    expect(frame()?.dataset.art).toBe('seed')
    await act(() => {
      settings.value = { ...settings.value, coverStyle: 'image' }
    })
    expect(frame()?.dataset.art).toBe('seed') // seeded art until the picture has loaded
    expect(host.querySelector('img')?.getAttribute('src')).toBe('https://nocors.example/fav.png')
    await act(() => {
      host.querySelector('img')!.dispatchEvent(new Event('load'))
    })
    expect(frame()?.dataset.art).toBe('image')
    await act(() => {
      settings.value = { ...settings.value, coverStyle: 'pixel' }
    })
    expect(host.querySelector('img')).toBeNull() // switches back at once
  })

  it('image mode: the real cover plus the via link; a broken image falls back to seeded art', async () => {
    settings.value = { ...DEFAULT_SETTINGS, coverStyle: 'image' }
    cover.value = { url: 'https://img.example/a.jpg', source: 'itunes', link: 'https://music.apple.com/x' }
    render(<CoverView size="md" />, host)
    expect(host.querySelector('img')?.getAttribute('src')).toBe('https://img.example/a.jpg')
    expect(host.querySelector('.mr-cover__via')).toBeNull() // not attributed before it is shown
    await act(() => {
      host.querySelector('img')!.dispatchEvent(new Event('load'))
    })
    expect(host.querySelector('a.mr-cover__via')?.textContent).toBe('via Apple Music')
    await act(() => {
      host.querySelector('img')!.dispatchEvent(new Event('error'))
    })
    // A cross-origin failure (no CORS headers) is tried once more as a plain image; a second failure is the end.
    expect(host.querySelector('img')?.hasAttribute('crossorigin')).toBe(false)
    await act(() => {
      host.querySelector('img')!.dispatchEvent(new Event('error'))
    })
    expect(host.querySelector('img')).toBeNull()
    expect(frame()?.dataset.art).toBe('seed')
    expect(host.querySelector('.mr-cover__via')).toBeNull() // the cover is not shown, so no attribution
    // a new URL is never stuck with the old broken state
    await act(() => {
      cover.value = { url: 'https://img.example/b.jpg', source: 'itunes' }
    })
    expect(host.querySelector('img')?.getAttribute('src')).toBe('https://img.example/b.jpg')
  })

  it('pixel mode: a real cover still loading shows seeded art, never an empty frame, and no raw image', () => {
    cover.value = { url: 'https://img.example/c.jpg', source: 'itunes' }
    render(<CoverView size="lg" />, host)
    expect(host.querySelector('img')).toBeNull()
    expect(frame()?.dataset.art).toBe('seed')
    expect(frame()?.dataset.loading).toBe('1')
    expect(frame()?.querySelector('canvas')).not.toBeNull()
  })

  it('image mode: a picture that never answers leaves seeded art visible, the canvas is not hidden', () => {
    settings.value = { ...DEFAULT_SETTINGS, coverStyle: 'image' }
    cover.value = { url: 'https://slow.example/a.jpg', source: 'itunes' }
    render(<CoverView size="lg" />, host)
    expect(frame()?.dataset.art).toBe('seed')
    expect(host.querySelector('img')?.classList.contains('is-pending')).toBe(true)
    expect(host.querySelector<HTMLCanvasElement>('canvas')?.hidden).toBe(false)
  })

  it('image mode: a favicon without CORS headers is shown as a plain image; one that fails that too falls back to seeded art', async () => {
    settings.value = { ...DEFAULT_SETTINGS, coverStyle: 'image' }
    cover.value = { url: 'http://blocked.example/fav.png', source: 'favicon' }
    render(<CoverView size="xs" />, host)
    expect(host.querySelector('img')?.getAttribute('crossorigin')).toBe('anonymous')
    await act(() => {
      host.querySelector('img')!.dispatchEvent(new Event('error'))
    })
    const plain = host.querySelector('img')!
    expect(plain.hasAttribute('crossorigin')).toBe(false) // MANGORADIO's mango: its site sends no CORS headers
    expect(plain.getAttribute('referrerpolicy')).toBe('no-referrer')
    await act(() => {
      host.querySelector('img')!.dispatchEvent(new Event('error'))
    })
    expect(host.querySelector('img')).toBeNull()
    expect(frame()?.dataset.art).toBe('seed')
    expect(frame()?.querySelector('canvas')).not.toBeNull()
  })

  it('a Station without any cover or favicon shows seeded art in both modes, at every size', async () => {
    for (const style of ['pixel', 'image'] as const) {
      settings.value = { ...DEFAULT_SETTINGS, coverStyle: style }
      for (const size of ['xs', 'sm', 'md', 'lg', 'xl'] as const) {
        render(<CoverView size={size} />, host)
        expect(frame()?.dataset.art).toBe('seed')
        expect(host.querySelector('img')).toBeNull()
        expect(frame()?.querySelector('canvas')?.getAttribute('width')).toBe(String(gridFor(size)))
        render(null, host)
      }
    }
  })

  it('sizes the frame from COVER_PX and keeps whole cells per grid pixel', () => {
    render(<CoverView size="sm" />, host)
    expect(frame()?.style.width).toBe(`${COVER_PX.sm}px`)
    for (const k of ['sm', 'md', 'lg', 'xl'] as const) expect(COVER_PX[k] % gridFor(k)).toBe(0)
    expect(['xs', 'sm', 'md', 'lg', 'xl'].map((k) => gridFor(k as 'xs'))).toEqual([32, 40, 64, 80, 80])
  })

  it('seeds the art with the track when known', () => {
    expect(trackSeed({ artist: 'A', track: 'B', title: 'raw' })).toBe('A - B')
    expect(trackSeed({ title: 'raw' })).toBe('raw')
    expect(trackSeed({})).toBeUndefined()
  })
})
