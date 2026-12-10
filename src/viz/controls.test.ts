import { describe, expect, it } from 'vitest'
import { stepMode } from './controls'
import type { VizMode } from '../core/types'
import { VIZ_IDS } from './modes'

describe('stepMode', () => {
  it('wraps both ways, and the panel comes first', () => {
    expect(VIZ_IDS[0]).toBe('panel')
    expect(stepMode('panel', 1)).toBe('spectrum')
    expect(stepMode('spectrum', 1)).toBe('mirror')
    const last = VIZ_IDS[VIZ_IDS.length - 1]
    expect(stepMode('panel', -1)).toBe(last)
    expect(stepMode(last, 1)).toBe('panel')
    expect(stepMode('spectrum', -1)).toBe('panel')
  })
  it('visits every mode', () => {
    const seen = new Set<string>()
    let m: VizMode = VIZ_IDS[0]
    for (let i = 0; i < VIZ_IDS.length; i++) {
      seen.add(m)
      m = stepMode(m, 1)
    }
    expect(seen.size).toBe(VIZ_IDS.length)
  })
})
