import { describe, expect, it } from 'vitest'
import { effectiveVolume, normVolume, parseVolumeArg, stepVolumeValue, volumeFromPointer, volumeText, wheelVolumeDelta } from './volume'

describe('volume maths', () => {
  it('clamps and rounds to whole percent', () => {
    expect(normVolume(0.123)).toBe(0.12)
    expect(normVolume(-1)).toBe(0)
    expect(normVolume(7)).toBe(1)
    expect(normVolume(NaN)).toBe(0)
  })

  it('steps without float drift and stops at the ends', () => {
    let v = 0.8
    for (let i = 0; i < 3; i++) v = stepVolumeValue(v, 0.05)
    expect(v).toBe(0.95)
    expect(stepVolumeValue(0.97, 0.05)).toBe(1)
    expect(stepVolumeValue(0.02, -0.05)).toBe(0)
    expect(stepVolumeValue(NaN, 0.05)).toBe(0.05)
  })

  it('hears nothing while muted, whatever the stored volume', () => {
    expect(effectiveVolume(0.6, true)).toBe(0)
    expect(effectiveVolume(0.6, false)).toBe(0.6)
  })

  it('words the feedback', () => {
    expect(volumeText(0.6, false)).toBe('vol 60%')
    expect(volumeText(0.6, true)).toBe('muted')
  })

  it('parses :vol arguments', () => {
    expect(parseVolumeArg('60', 0.2)).toEqual({ ok: true, volume: 0.6 })
    expect(parseVolumeArg('60%', 0.2)).toEqual({ ok: true, volume: 0.6 })
    expect(parseVolumeArg('+10', 0.2)).toEqual({ ok: true, volume: 0.3 })
    expect(parseVolumeArg('-30', 0.2)).toEqual({ ok: true, volume: 0 })
    expect(parseVolumeArg('250', 0.2)).toEqual({ ok: true, volume: 1 })
    expect(parseVolumeArg('0', 0.2)).toEqual({ ok: true, volume: 0 })
    expect(parseVolumeArg('loud', 0.2).ok).toBe(false)
    expect(parseVolumeArg('', 0.2).ok).toBe(false)
  })

  it('turns wheel notches into steps', () => {
    expect(wheelVolumeDelta(-120)).toBe(0.05)
    expect(wheelVolumeDelta(3)).toBe(-0.05)
    expect(wheelVolumeDelta(0)).toBe(0)
  })

  it('maps a pointer position on the meter to a notch', () => {
    expect(volumeFromPointer(100, 100, 200)).toBe(0)
    expect(volumeFromPointer(300, 100, 200)).toBe(1)
    expect(volumeFromPointer(200, 100, 200)).toBe(0.5)
    expect(volumeFromPointer(-50, 100, 200)).toBe(0)
    expect(volumeFromPointer(900, 100, 200)).toBe(1)
    expect(volumeFromPointer(130, 100, 200)).toBe(0.15)
    expect(volumeFromPointer(5, 0, 0)).toBe(0)
  })
})
