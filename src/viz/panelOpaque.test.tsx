import { afterEach, describe, expect, it } from 'vitest'
import { render } from 'preact'
import { IDLE_NOW_PLAYING, nowPlaying } from '../core/store'
import type { Station } from '../core/types'
import { VisualizerPanel } from './Panel'

const ST = { uuid: 'a', name: 'A', url: 'https://a.example/live', tags: [] } as Station
afterEach(() => (nowPlaying.value = { ...IDLE_NOW_PLAYING }))

describe('Visualizer panel, audio only (user, 2026-12-18)', () => {
  it('draws nothing made up: no canvas, only the note', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'opaque' }
    const host = document.createElement('div')
    render(<VisualizerPanel />, host)
    expect(host.querySelector('canvas')).toBeNull()
    expect(host.textContent).toContain('Audio only')
    render(null, host)
  })
})
