import { describe, expect, it } from 'vitest'
import { PIRATE_FLAG, displayFlag, flagEmoji } from './flags'

describe('flagEmoji', () => {
  it('maps codes to regional indicators', () => {
    expect(flagEmoji('DE')).toBe('🇩🇪')
    expect(flagEmoji('ru')).toBe('🇷🇺')
  })
  it('rejects junk', () => {
    expect(flagEmoji('')).toBe('')
    expect(flagEmoji(undefined)).toBe('')
    expect(flagEmoji('DEU')).toBe('')
    expect(flagEmoji('1A')).toBe('')
  })
})

describe('displayFlag', () => {
  it('a code gives its flag', () => {
    expect(displayFlag('DE')).toBe('🇩🇪')
    expect(displayFlag('ru')).toBe('🇷🇺')
  })
  it('null, undefined, off, junk and the pirate flag itself give the pirate flag', () => {
    expect(PIRATE_FLAG).toBe('🏴‍☠️')
    for (const v of [null, undefined, '', 'off', 'auto', 'DEU', '1A', PIRATE_FLAG]) expect(displayFlag(v), String(v)).toBe('🏴‍☠️')
  })
})
