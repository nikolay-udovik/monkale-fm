import { beforeEach, describe, expect, it } from 'vitest'
import { render } from 'preact'
import { IDLE_NOW_PLAYING, nowPlaying, setCursor } from '../core/store'
import type { Station } from '../core/types'
import { PLAY_MARK, StationList } from './StationList'

const st = (uuid: string): Station => ({ uuid, name: `Station ${uuid}`, url: `https://${uuid}.example/s`, tags: [] }) as unknown as Station

function mount(stations: Station[]): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  render(<StationList tab="library" stations={stations} />, el)
  return el
}

describe('selected and playing look different', () => {
  beforeEach(() => {
    ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    nowPlaying.value = { ...IDLE_NOW_PLAYING }
    document.body.innerHTML = ''
  })

  it('the playing marker sits only on the playing row; the selected row has none', () => {
    const list = [st('a'), st('b'), st('c')]
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: list[1], state: 'playing' }
    setCursor('library', 0)
    const rows = [...mount(list).querySelectorAll('.mr-row')]
    expect(rows[0].classList.contains('is-sel')).toBe(true)
    expect(rows[0].classList.contains('is-playing')).toBe(false)
    expect(rows[0].querySelector('.c-play')!.textContent).toBe('')
    expect(rows[1].classList.contains('is-playing')).toBe(true)
    expect(rows[1].classList.contains('is-sel')).toBe(false)
    expect(rows[1].querySelector('.c-play')!.textContent).toBe('▶')
    expect(rows[2].querySelector('.c-play')!.textContent).toBe('')
  })

  it('shows the play state on the new Station: tuning, then error', () => {
    const list = [st('a'), st('b')]
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: list[1], state: 'loading' }
    setCursor('library', 1)
    let rows = [...mount(list).querySelectorAll('.mr-row')]
    expect(rows[1].classList.contains('is-sel') && rows[1].classList.contains('is-playing')).toBe(true)
    expect(rows[1].querySelector('.c-play')!.textContent).toBe(PLAY_MARK.loading)
    expect(rows[0].querySelector('.c-play')!.textContent).toBe('')
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: list[1], state: 'error', error: 'no route' }
    document.body.innerHTML = ''
    rows = [...mount(list).querySelectorAll('.mr-row')]
    expect(rows[1].querySelector('.c-play')!.textContent).toBe(PLAY_MARK.error)
  })
})
