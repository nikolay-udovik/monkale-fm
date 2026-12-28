import { afterEach, describe, expect, it } from 'vitest'
import { render } from 'preact'
import { IDLE_NOW_PLAYING, nowPlaying } from '../core/store'
import type { Station } from '../core/types'
import { noAudioData, silenceStalled } from '../audio'
import { VisualizerPanel } from './Panel'

const ST = { uuid: 'a', name: 'A', url: 'https://a.example/live', tags: [] } as Station
afterEach(() => {
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  noAudioData.value = false
  silenceStalled.value = false
})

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

describe('Visualizer panel, a silent stream (user, 2026-12-28)', () => {
  it('says the stream was interrupted and is retried, never blaming an iPhone', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    noAudioData.value = true
    silenceStalled.value = true
    const host = document.createElement('div')
    render(<VisualizerPanel />, host)
    expect(host.textContent).toContain('Stream interrupted')
    expect(host.textContent).toContain('Retrying')
    expect(host.textContent).not.toMatch(/iPhone|Safari/)
    render(null, host)
  })

  it('time moving but no sound (Safari on a Mac): says the browser keeps the sound, no retry promised', () => {
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access: 'cors' }
    noAudioData.value = true
    silenceStalled.value = false
    const host = document.createElement('div')
    render(<VisualizerPanel />, host)
    expect(host.textContent).toContain('No audio data')
    expect(host.textContent).toContain("this browser doesn't share")
    expect(host.textContent).not.toMatch(/iPhone|Retrying/)
    render(null, host)
  })
})
