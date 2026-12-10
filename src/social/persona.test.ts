import { describe, expect, it } from 'vitest'
import { ADJECTIVES, NOUNS, PALETTE, personaColors, personaName, personaSprite, personaTag } from './persona'

const randKey = (): string => [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('')
const PK = '4abf'.concat('c3d4e5f6'.repeat(7), '0123')

describe('persona word lists', () => {
  for (const [name, list] of [['adjectives', ADJECTIVES], ['nouns', NOUNS]] as const) {
    it(`${name}: exactly 64 unique, non-empty, ASCII PascalCase words`, () => {
      expect(list).toHaveLength(64)
      expect(new Set(list).size).toBe(64)
      for (const w of list) expect(w).toMatch(/^[A-Z][a-z]+$/)
    })
  }
})

describe('persona', () => {
  it('is deterministic', () => {
    expect(personaName(PK)).toBe(personaName(PK))
    expect(personaTag(PK)).toBe('4abfc3')
    expect(personaColors(PK)).toEqual(personaColors(PK))
    expect(personaSprite(PK)).toEqual(personaSprite(PK))
    expect(personaName(PK)).toMatch(/^[A-Z][a-z]+[A-Z][a-z]+$/)
  })

  it('maps bytes 0 and 1 to the adjective and the noun', () => {
    expect(personaName('00'.repeat(32))).toBe(ADJECTIVES[0] + NOUNS[0])
    expect(personaName('01' + '02' + '00'.repeat(30))).toBe(ADJECTIVES[1] + NOUNS[2])
    expect(personaName('40' + '41' + '00'.repeat(30))).toBe(ADJECTIVES[0] + NOUNS[1])
  })

  it('lower-cases the tag and copes with non-hex input', () => {
    expect(personaTag('ABCDEF' + '0'.repeat(58))).toBe('abcdef')
    expect(personaTag('not hex')).toMatch(/^[0-9a-f]{6}$/)
    expect(personaName('not hex')).toMatch(/^[A-Z][a-z]+[A-Z][a-z]+$/)
  })

  it('spreads names evenly: no name above 2% across 10,000 random keys', () => {
    const counts = new Map<string, number>()
    for (let i = 0; i < 10_000; i++) {
      const n = personaName(randKey())
      counts.set(n, (counts.get(n) ?? 0) + 1)
    }
    expect(Math.max(...counts.values())).toBeLessThan(200)
    expect(counts.size).toBeGreaterThan(2500)
  })

  it('picks two distinct palette colours', () => {
    for (let i = 0; i < 500; i++) {
      const [a, b] = personaColors(randKey())
      expect(PALETTE).toContain(a)
      expect(PALETTE).toContain(b)
      expect(a).not.toBe(b)
    }
  })

  it('draws an 8x8 horizontally mirrored sprite with a guaranteed eye row', () => {
    for (let i = 0; i < 500; i++) {
      const s = personaSprite(randKey())
      expect(s.cells).toHaveLength(8)
      for (const row of s.cells) {
        expect(row).toHaveLength(8)
        expect([...row].reverse()).toEqual([...row])
      }
      expect(s.cells[s.eyeRow].filter(Boolean).length).toBeGreaterThanOrEqual(2)
      expect(s.cells[1].filter(Boolean).length).toBeGreaterThanOrEqual(6)
    }
  })
})
