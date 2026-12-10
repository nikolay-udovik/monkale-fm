import { describe, expect, it } from 'vitest'
import { EMOJI_GROUPS } from './emojiData'
import {
  EMOJI_LIST,
  GROUP_NAMES,
  convertAtCaret,
  convertShortcodes,
  emojiOnlyCount,
  graphemeLength,
  insertAt,
  lookupEmoji,
  pickerItems,
  shortcodeQuery,
  splitEmoji,
  suggest,
} from './emoji'
import { charLength } from './labels'
import { prepareOutgoing, MAX_TEXT } from './moderation'

describe('curated map', () => {
  it('is about 260 emoji, in the seven picker groups, and stays small', () => {
    const unique = new Set(EMOJI_LIST.map((e) => e.char))
    expect(unique.size).toBeGreaterThanOrEqual(250)
    expect(unique.size).toBeLessThanOrEqual(300)
    expect(GROUP_NAMES).toEqual(['smileys', 'hands', 'music', 'party', 'animals', 'food', 'symbols'])
    const bytes = new TextEncoder().encode(EMOJI_GROUPS.flat().join(',')).length
    expect(bytes).toBeLessThan(8 * 1024)
  })
  it('has the names the Listeners expect, and no duplicate name', () => {
    for (const n of ['smile', 'joy', 'heart', 'fire', '100', '+1', 'thumbsup', 'wave', 'rocket', 'musical_note', 'headphones', 'radio', 'dancer', 'metal', 'party', 'tada', 'clap', 'eyes', 'skull', 'sunglasses', 'coffee', 'beer', 'pizza', 'cat', 'dog', 'fox', 'panda', 'penguin', 'owl', 'octopus', 'bunny', 'paws']) {
      expect(lookupEmoji(n), n).toBeTruthy()
    }
    expect(lookupEmoji('fire')).toBe('🔥')
    expect(lookupEmoji('PARTY')).toBe('🎉')
    const names = EMOJI_LIST.map((e) => e.name)
    expect(new Set(names).size).toBe(names.length)
  })
})

describe('shortcode conversion', () => {
  it('converts a complete known code', () => {
    expect(convertShortcodes('nice :fire:')).toBe('nice 🔥')
    expect(convertShortcodes(':fire::tada:')).toBe('🔥🎉')
    expect(convertShortcodes(':+1: and :100:')).toBe('👍 and 💯')
  })
  it('leaves partial and unknown codes as they are', () => {
    expect(convertShortcodes('say :fir')).toBe('say :fir')
    expect(convertShortcodes(':fire')).toBe(':fire')
    expect(convertShortcodes('x :nosuchemoji: y')).toBe('x :nosuchemoji: y')
    expect(convertShortcodes('12:30:45')).toBe('12:30:45')
    expect(convertShortcodes('::')).toBe('::')
  })
  it('converts live when the closing colon is typed at the caret', () => {
    expect(convertAtCaret('go :fire:', 9)).toEqual({ text: 'go 🔥', caret: 'go 🔥'.length })
    expect(convertAtCaret('go :fire: now', 9)).toEqual({ text: 'go 🔥 now', caret: 'go 🔥'.length })
    expect(convertAtCaret('go :fire', 8)).toBeNull()
    expect(convertAtCaret('go :nope:', 9)).toBeNull()
    expect(convertAtCaret('a:fire:', 7)).toBeNull()
  })
})

describe('autocomplete', () => {
  it('needs a colon and at least 2 characters', () => {
    expect(shortcodeQuery(':f', 2)).toBeNull()
    expect(shortcodeQuery(':fi', 3)).toEqual({ start: 0, query: 'fi' })
    expect(shortcodeQuery('hello :Fir', 10)).toEqual({ start: 6, query: 'fir' })
    expect(shortcodeQuery('12:30', 5)).toBeNull()
    expect(shortcodeQuery(':fire: ', 7)).toBeNull()
  })
  it('ranks exact, then prefix (shorter first), then word start, then substring', () => {
    const names = (q: string) => suggest(q, 20).map((e) => e.name)
    expect(names('fire')[0]).toBe('fire')
    const heart = names('heart')
    expect(heart[0]).toBe('heart')
    expect(heart.indexOf('heart_eyes')).toBeGreaterThan(heart.indexOf('heartbeat') - 1)
    expect(heart.indexOf('broken_heart')).toBeGreaterThan(heart.indexOf('heart_eyes')) // word start after `_` beats nothing, but prefix beats it
    const so = names('so')
    expect(so.indexOf('sob')).toBeLessThan(so.indexOf('sos') + 1)
    expect(names('ound')).toContain('loud_sound') // substring
  })
  it('returns at most 6, one per emoji', () => {
    expect(suggest('ar').length).toBeLessThanOrEqual(6)
    const party = suggest('party', 20)
    expect(party.filter((e) => e.char === '🎉')).toHaveLength(1)
    expect(suggest('zzzzz')).toEqual([])
  })
  it('the picker filters across groups and lists a group otherwise', () => {
    expect(pickerItems('music', '').every((e) => e.group === 'music')).toBe(true)
    expect(pickerItems('music', '').length).toBeGreaterThan(20)
    expect(pickerItems('music', 'heart').some((e) => e.group === 'symbols')).toBe(true)
    expect(pickerItems('music', ':pizz')[0]?.name).toBe('pizza')
  })
  it('inserts at the caret or over a selection', () => {
    expect(insertAt('ab', 1, 1, '🔥')).toEqual({ value: 'a🔥b', caret: 3 })
    expect(insertAt('abc', 0, 2, '🔥')).toEqual({ value: '🔥c', caret: 2 })
  })
})

describe('grapheme length', () => {
  it('counts a flag, a skin-toned hand and a family as one character', () => {
    expect(graphemeLength('🇩🇪')).toBe(1)
    expect(graphemeLength('👍🏽')).toBe(1)
    expect(graphemeLength('👨‍👩‍👧‍👦')).toBe(1)
    expect(graphemeLength('é')).toBe(1)
    expect(graphemeLength('abc')).toBe(3)
    expect(charLength('❤️🔥')).toBe(2)
  })
  it('the 280 cap counts characters, not UTF-16 units', () => {
    expect(prepareOutgoing('👍🏽'.repeat(MAX_TEXT)).ok).toBe(true)
    expect(prepareOutgoing('👍🏽'.repeat(MAX_TEXT + 1)).ok).toBe(false)
    expect(prepareOutgoing('a'.repeat(MAX_TEXT)).ok).toBe(true)
    const long = prepareOutgoing('a'.repeat(MAX_TEXT + 1))
    expect(long).toEqual({ ok: false, error: `message too long (${MAX_TEXT + 1}/${MAX_TEXT})` })
  })
})

describe('rendering helpers', () => {
  it('splits plain and emoji runs', () => {
    expect(splitEmoji('hi 🔥 and 👍🏽!')).toEqual([
      { text: 'hi ', emoji: false },
      { text: '🔥', emoji: true },
      { text: ' and ', emoji: false },
      { text: '👍🏽', emoji: true },
      { text: '!', emoji: false },
    ])
    expect(splitEmoji('plain')).toEqual([{ text: 'plain', emoji: false }])
    expect(splitEmoji('1 2')).toEqual([{ text: '1 2', emoji: false }])
  })
  it('emoji-only messages of 1 to 3 emoji', () => {
    expect(emojiOnlyCount('🔥')).toBe(1)
    expect(emojiOnlyCount('🔥 🎉 👍🏽')).toBe(3)
    expect(emojiOnlyCount('🇩🇪')).toBe(1)
    expect(emojiOnlyCount('🔥🔥🔥🔥')).toBe(0)
    expect(emojiOnlyCount('hi 🔥')).toBe(0)
    expect(emojiOnlyCount('1')).toBe(0)
    expect(emojiOnlyCount('')).toBe(0)
  })
})
