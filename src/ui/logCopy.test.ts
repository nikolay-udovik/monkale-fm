// Diagnostics: `y` and [ copy log ] copy the whole log as plain text, one line per entry (what a Listener pastes into a report).
import { describe, expect, it, vi } from 'vitest'
import { log } from '../core/log'
import { status } from '../core/store'
import { logOnKey, logText } from './Log'

const key = (k: string) => ({ key: k, ctrl: false, shift: false, alt: false, meta: false, count: 1 })

describe('copy log', () => {
  it('logText: one line per entry with time, level, source, text and ms', () => {
    log('audio', 'pipeline: none -> graph (cors) (AudioContext running)', 'info', 12)
    const last = logText().split('\n').at(-1)!
    expect(last).toMatch(/^\d\d:\d\d:\d\d INFO  audio pipeline: none -> graph \(cors\) \(AudioContext running\) 12 ms$/)
  })

  it('y copies it to the clipboard and says so', async () => {
    const write = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: write } })
    expect(logOnKey(key('y'))).toBe(true)
    await vi.waitFor(() => expect(status.value?.text).toMatch(/^log copied · \d+ lines$/))
    expect(write).toHaveBeenCalledWith(logText())
    vi.unstubAllGlobals()
  })
})
