// "No sound": a playing, accessible stream whose analyser reads only silence for SILENT_AFTER_S seconds (a stalled stream).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IDLE_NOW_PLAYING, nowPlaying } from '../core/store'
import type { Station } from '../core/types'

let fill = 128
const graph = {
  ctx: { state: 'running' },
  analyser: { fftSize: 32, getByteTimeDomainData: (b: Uint8Array) => b.fill(fill) },
}
let time = 0
vi.mock('./graph', () => ({ getGraph: () => graph, elements: () => ({ cors: { get currentTime() { return time } } }) }))

const { SILENT_AFTER_S, noAudioData, silenceStalled, silenceTick } = await import('./silence')

const ST: Station = { uuid: 'u1', name: 'One', url: 'https://x/1', tags: [] }
const play = (access: 'cors' | 'opaque' = 'cors') => (nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'playing', access })
const ticks = (n: number) => {
  for (let i = 0; i < n; i++) silenceTick()
}

afterEach(() => {
  fill = 128
  time = 0
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  silenceTick()
})

describe('no audio data', () => {
  it('tells a stall (time stuck) from a browser that withholds the sound (time moving), user 2026-12-28', () => {
    play()
    ticks(SILENT_AFTER_S)
    expect(noAudioData.value).toBe(true)
    expect(silenceStalled.value).toBe(true)
    fill = 140
    ticks(1)
    fill = 128
    for (let i = 0; i < SILENT_AFTER_S; i++) {
      time += 1
      silenceTick()
    }
    expect(noAudioData.value).toBe(true)
    expect(silenceStalled.value).toBe(false)
  })

  it(`flags ${SILENT_AFTER_S} s of pure silence on a playing, accessible stream, and clears on the first sound`, () => {
    play()
    ticks(SILENT_AFTER_S - 1)
    expect(noAudioData.value).toBe(false)
    ticks(1)
    expect(noAudioData.value).toBe(true)
    fill = 140
    ticks(1)
    expect(noAudioData.value).toBe(false)
  })

  it('never flags a stream that sends sound, one without access, or a paused one', () => {
    play()
    fill = 131
    ticks(SILENT_AFTER_S + 2)
    expect(noAudioData.value).toBe(false)
    fill = 128
    play('opaque')
    ticks(SILENT_AFTER_S + 2)
    expect(noAudioData.value).toBe(false)
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: ST, state: 'paused', access: 'cors' }
    ticks(SILENT_AFTER_S + 2)
    expect(noAudioData.value).toBe(false)
  })
})
