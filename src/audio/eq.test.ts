import { beforeEach, describe, expect, it } from 'vitest'
import { EQ_BANDS } from '../core/types'
import { DEFAULT_EQ, eq } from '../core/store'
import { EQ_PRESETS, EQ_PRESET_NAMES, applyPreset, cyclePreset, matchPreset, setBandGain, setEq } from './eq'
import { dbLabel, freqLabel, sliderRows } from './EqView'
import { curveDb, logFreqs } from './eqCurve'

beforeEach(() => {
  eq.value = { ...DEFAULT_EQ, gains: [...DEFAULT_EQ.gains] }
})

describe('EQ presets', () => {
  it('has the specified names in order', () => {
    expect(EQ_PRESET_NAMES).toEqual(['flat', 'bass', 'treble', 'vocal', 'rock', 'pop', 'jazz', 'classical', 'electronic', 'loudness'])
  })
  it('every preset has one in-range gain per band', () => {
    for (const [name, g] of Object.entries(EQ_PRESETS)) {
      expect(g, name).toHaveLength(EQ_BANDS.length)
      for (const v of g) expect(Math.abs(v)).toBeLessThanOrEqual(12)
    }
    expect(EQ_PRESETS.flat!.every((v) => v === 0)).toBe(true)
  })
  it('applyPreset updates the signal; unknown names are ignored', () => {
    applyPreset('Rock')
    expect(eq.value.preset).toBe('rock')
    expect(eq.value.gains).toEqual(EQ_PRESETS.rock)
    applyPreset('nope')
    expect(eq.value.preset).toBe('rock')
  })
  it('setEq clamps and rounds', () => {
    setEq({ enabled: true, preamp: 40, gains: [-99, 0.4, 3.6, 0, 0, 0, 0, 0, 0, 0], preset: 'custom' })
    expect(eq.value.preamp).toBe(12)
    expect(eq.value.gains.slice(0, 3)).toEqual([-12, 0, 4])
  })
  it('editing a band marks the preset custom; matching a preset names it', () => {
    applyPreset('bass')
    setBandGain(9, 5)
    expect(eq.value.preset).toBe('custom')
    setBandGain(9, 0)
    expect(eq.value.preset).toBe('bass')
    expect(matchPreset([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBe('custom')
  })
  it('cyclePreset wraps', () => {
    applyPreset('loudness')
    expect(cyclePreset(1)).toBe('flat')
  })
})

describe('EQ view helpers', () => {
  it('labels', () => {
    expect(EQ_BANDS.map(freqLabel)).toEqual(['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'])
    expect(dbLabel(3)).toBe(' +3')
    expect(dbLabel(-12)).toBe('-12')
    expect(dbLabel(0)).toBe('  0')
  })
  it('sliders use half blocks for odd dB', () => {
    expect(sliderRows(0)).toHaveLength(13)
    expect(sliderRows(0)[6]).toBe('▬▬▬')
    expect(sliderRows(1)[5]).toBe('▄▄▄')
    expect(sliderRows(2)[5]).toBe('███')
    expect(sliderRows(12)[0]).toBe('███')
    expect(sliderRows(-1)[7]).toBe('▀▀▀')
    expect(sliderRows(-12)[12]).toBe('███')
  })
})

describe('curveDb', () => {
  const freqs = [20, 100, 1000, 10000, 20000]
  it('is flat for flat gains and 0 preamp', () => {
    for (const d of curveDb(EQ_PRESETS.flat!, 0, freqs)) expect(Math.abs(d)).toBeLessThan(0.01)
  })
  it('adds the preamp everywhere', () => {
    for (const d of curveDb(EQ_PRESETS.flat!, 3, freqs)) expect(d).toBeCloseTo(3, 1)
  })
  it('bass preset lifts lows and leaves the mids near flat', () => {
    const [lo, , mid] = curveDb(EQ_PRESETS.bass!, 0, freqs)
    expect(lo!).toBeGreaterThan(4)
    expect(Math.abs(mid!)).toBeLessThan(1.5)
  })
  it('a +12 dB peak band reaches about +12 dB at its centre', () => {
    const g = [0, 0, 0, 0, 0, 12, 0, 0, 0, 0]
    expect(curveDb(g, 0, [1000])[0]!).toBeCloseTo(12, 0)
  })
  it('logFreqs spans the range', () => {
    const f = logFreqs(50)
    expect(f[0]).toBeCloseTo(20)
    expect(f.at(-1)).toBeCloseTo(20000)
  })
})
