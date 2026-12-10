import { describe, expect, it } from 'vitest'
import { MIME_PREFERENCE, pickMime, recordingFileName } from './recorder'

describe('recordingFileName', () => {
  it('builds monkale-fm_<slug>_<stamp>.<ext>', () => {
    const d = new Date(2026, 11, 8, 14, 5, 9)
    expect(recordingFileName('Radio Paradise (Main Mix)', 'webm', d)).toBe('monkale-fm_radio-paradise-main-mix_20261208-140509.webm')
  })
  it('falls back for names with no latin letters', () => {
    expect(recordingFileName('###', 'ogg', new Date(2026, 0, 2, 3, 4, 5))).toBe('monkale-fm_station_20260102-030405.ogg')
  })
})

describe('pickMime', () => {
  it('prefers webm/opus, then ogg/opus, then mp4', () => {
    expect(MIME_PREFERENCE.map((m) => m.mime)).toEqual(['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'])
    expect(pickMime(() => true)?.ext).toBe('webm')
    expect(pickMime((m) => m !== 'audio/webm;codecs=opus')?.ext).toBe('ogg')
    expect(pickMime((m) => m === 'audio/mp4')?.ext).toBe('m4a')
    expect(pickMime(() => false)).toBeNull()
  })
})
