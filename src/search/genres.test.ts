import { describe, expect, it } from 'vitest'
import { genreKey, genresOf, guessSpellings, spellingsFor } from './genres'
import { MAX_REQUESTS, planRequests, tagRequestValues } from './plan'
import { parseQuery } from './query'

const TAGS = [
  { value: 'hiphop', label: 'hiphop', count: 279 },
  { value: 'hip hop', label: 'hip hop', count: 246 },
  { value: 'hip-hop', label: 'hip-hop', count: 246 },
  { value: 'jazz', label: 'jazz', count: 3000 },
  { value: 'Jazz', label: 'Jazz', count: 12 },
  { value: 'chiptune', label: 'chiptune', count: 24 },
]

describe('genres: one row per genre, whatever the spelling', () => {
  it('the key ignores case, spaces, dashes and symbols', () => {
    expect(genreKey('Hip-Hop')).toBe('hiphop')
    expect(genreKey('hip hop')).toBe('hiphop')
    expect(genreKey('drum & bass')).toBe('drumbass')
    expect(genreKey('музыка')).toBe('музыка')
  })

  it('groups the directory tags: one row per genre, the counts add up, biggest first', () => {
    const g = genresOf(TAGS)
    expect(g.entries.map((e) => `${e.value}=${e.count}`)).toEqual(['jazz=3012', 'hip hop=771', 'chiptune=24']) // the spaced spelling reads best
    expect(g.spellings.get('hiphop')).toEqual(['hiphop', 'hip hop', 'hip-hop'])
    expect(genresOf(TAGS)).toBe(g) // memoised
  })

  it('a picked genre asks for the directory spellings; without the directory, the usual ones are guessed', () => {
    const g = genresOf(TAGS)
    expect(spellingsFor('hip hop', g)).toEqual(['hiphop', 'hip hop', 'hip-hop'])
    expect(spellingsFor('lo-fi', g)).toEqual(['lo-fi', 'lo fi', 'lofi'])
    expect(guessSpellings('jazz')).toEqual(['jazz'])
  })

  it('several genres: one request per spelling, the main spelling of every genre first, capped', () => {
    const g = genresOf(TAGS)
    const spell = (t: string) => spellingsFor(t, g)
    const plan = planRequests(parseQuery('#"hip hop" #jazz'), undefined, spell)
    expect(plan.kind === 'search' && plan.requests.map((r) => [r.tagList, r.tagExact])).toEqual([
      [['hiphop'], true],
      [['jazz'], true],
      [['hip hop'], true],
      [['hip-hop'], true],
    ]) // "Jazz" is "jazz" again (case aside): asked once
    const many = Array.from({ length: 10 }, (_, i) => `g${i}-x`)
    expect(tagRequestValues(many, guessSpellings)).toHaveLength(MAX_REQUESTS)
    expect(tagRequestValues(many, guessSpellings).slice(0, 10)).toEqual(many) // each genre's own spelling first
  })

  it('a genre with a country: each spelling in each country (both are OR lists)', () => {
    const g = genresOf(TAGS)
    const plan = planRequests(parseQuery('#hiphop cc:DE,FR'), undefined, (t) => spellingsFor(t, g))
    expect(plan.kind === 'search' && plan.requests.length).toBe(6)
  })
})
