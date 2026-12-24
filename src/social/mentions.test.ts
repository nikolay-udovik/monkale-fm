import { describe, expect, it } from 'vitest'
import { mentionQuery, mentions, suggestNames } from './mentions'

describe('mentions', () => {
  it('@name anywhere, any case, the whole name (spaces too), a #tag may follow', () => {
    expect(mentions('hey @Niko Ray, listen', 'Niko Ray')).toBe(true)
    expect(mentions('@niko ray', 'Niko Ray')).toBe(true)
    expect(mentions('@Niko Ray#4abf yes', 'Niko Ray')).toBe(true)
    expect(mentions('@Niko Rays', 'Niko Ray')).toBe(false) // a longer name is someone else
    expect(mentions('mail@Niko Ray', 'Niko Ray')).toBe(false) // not a mention inside a word
    expect(mentions('Niko Ray', 'Niko Ray')).toBe(false)
    expect(mentions('@', '')).toBe(false)
  })

  it('mentionQuery: the @ word being typed at the caret', () => {
    expect(mentionQuery('hi @ni', 6)).toEqual({ start: 3, query: 'ni' })
    expect(mentionQuery('@', 1)).toEqual({ start: 0, query: '' })
    expect(mentionQuery('mail@ni', 7)).toBeNull()
    expect(mentionQuery('no at here', 10)).toBeNull()
  })

  it('suggestNames: by prefix, each once, not you', () => {
    expect(suggestNames(['NeonFox', 'Niko Ray', 'neonfox', 'Glitch'], 'n', 'Niko Ray')).toEqual(['NeonFox'])
    expect(suggestNames(['NeonFox', 'Glitch'], '')).toEqual(['NeonFox', 'Glitch'])
  })
})
