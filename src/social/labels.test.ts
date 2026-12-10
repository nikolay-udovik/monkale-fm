import { describe, expect, it } from 'vitest'
import { charLength, cleanText, personaLabel, sanitizeNick } from './labels'
import { personaName } from './persona'

const PK = 'a1b2c3d4'.repeat(8)

describe('labels', () => {
  it('formats the Persona label', () => {
    expect(personaLabel(PK)).toBe(personaName(PK))
    expect(personaLabel(PK)).toMatch(/^[A-Z][a-z]+[A-Z][a-z]+$/)
    expect(personaLabel(PK, 'bob')).toBe('bob')
    expect(personaLabel(PK, '   ')).toBe(personaName(PK))
    expect(personaLabel(PK, 'x\u0000y\u202e'.repeat(20))).toHaveLength(24)
  })

  it('sanitises nicknames to 24 characters with no control characters', () => {
    expect(sanitizeNick('a\u0000b\u001fc\nd')).toBe('abc d')
    expect(sanitizeNick('x'.repeat(50))).toHaveLength(24)
    expect(sanitizeNick('  two   spaces ')).toBe('two spaces')
    expect(sanitizeNick('evil‮override')).toBe('eviloverride')
    expect([...sanitizeNick('😀'.repeat(30))]).toHaveLength(24)
  })

  it('keeps the zero-width joiner for emoji and counts code points', () => {
    expect(cleanText('👨‍👩')).toBe('👨‍👩')
    expect(charLength('😀😀')).toBe(2)
  })
})
