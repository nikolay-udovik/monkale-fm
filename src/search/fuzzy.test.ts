import { describe, expect, it } from 'vitest'
import type { Station } from '../core/types'
import { candidateTerms, damerauLevenshtein, FUZZY_LIMIT, FUZZY_MAX_REQUESTS, fuzzyRank, fuzzyRequests, normalize, parseFuzzy, scoreName } from './fuzzy'
import { parseQuery } from './query'

const mk = (o: Partial<Station> & { uuid: string }): Station => ({ name: o.uuid, url: `https://x/${o.uuid}`, tags: [], ...o })
const score = (q: string, name: string) => scoreName(parseFuzzy(q), name)

describe('damerauLevenshtein', () => {
  it('counts edits', () => {
    expect(damerauLevenshtein('', '')).toBe(0)
    expect(damerauLevenshtein('abc', '')).toBe(3)
    expect(damerauLevenshtein('', 'abc')).toBe(3)
    expect(damerauLevenshtein('rock', 'rock')).toBe(0)
    expect(damerauLevenshtein('tock', 'rock')).toBe(1) // substitution
    expect(damerauLevenshtein('gitty', 'gritty')).toBe(1) // insertion
    expect(damerauLevenshtein('gritty', 'gritt')).toBe(1) // deletion
    expect(damerauLevenshtein('rcok', 'rock')).toBe(1) // transposition
    expect(damerauLevenshtein('kitten', 'sitting')).toBe(3)
    expect(damerauLevenshtein('ca', 'abc')).toBe(3)
  })
})

describe('normalize and parseFuzzy', () => {
  it('lower-cases and strips diacritics', () => {
    expect(normalize('Café ÉLÉGANT')).toBe('cafe elegant')
  })
  it('drops stop words unless they are the only words', () => {
    expect(parseFuzzy('gritty tock radio')).toMatchObject({ core: ['gritty', 'tock'], stop: ['radio'] })
    expect(parseFuzzy('radio fm')).toMatchObject({ core: ['radio', 'fm'], stop: [] })
  })
})

describe('scoreName', () => {
  it('scores exact 1, prefix 0.9, near 0.75, else 0', () => {
    expect(score('rock', 'Rock')).toBe(1)
    expect(score('roc', 'Rock FM')).toBeCloseTo(0.9)
    expect(score('rcok', 'Rock')).toBeCloseTo(0.75)
    expect(score('jazz', 'Berlin Classic')).toBe(0)
  })
  it('does not prefix-match under 3 letters, nor fuzzy-match under 4', () => {
    expect(score('ro', 'Rock')).toBe(0)
    expect(score('roc', 'Rox')).toBe(0)
  })
  it('allows 1 edit for 4-6 letters and 2 for 7+', () => {
    expect(score('gritty', 'Gritti')).toBeCloseTo(0.75)
    expect(score('gritty', 'Grotto')).toBe(0)
    expect(score('paradize', 'Paradise')).toBeCloseTo(0.75)
    expect(score('paradizz', 'Paradise')).toBeCloseTo(0.75)
    expect(score('paradzzz', 'Paradise')).toBe(0)
  })
  it('ignores case and diacritics', () => {
    expect(score('cafe', 'CAFÉ del Mar')).toBe(1)
  })
  it('needs about 60% of the non-stop words', () => {
    expect(score('gritty tock radio', 'Gritty Rock Radio')).toBeCloseTo(1 + 0.75 + 1)
    expect(score('gritty tock', 'Gritty Metal')).toBe(0) // 1 of 2
    expect(score('alpha beta gamma', 'Alpha Gamma')).toBeGreaterThan(0) // 2 of 3
  })
  it('stop words only add to the score, they never carry a match', () => {
    expect(score('gritty radio', 'Smooth Radio')).toBe(0)
    expect(score('gritty radio', 'Gritty Radio')).toBeGreaterThan(score('gritty radio', 'Gritty Jazz'))
  })
  it('a stop-word-only query matches on the stop word', () => {
    expect(score('radio', 'Radio Paradise')).toBe(1)
    expect(score('radio', 'Gritty Rock')).toBe(0)
  })
})

describe('candidateTerms and fuzzyRequests', () => {
  it('words first, then 4-letter fragments of words of 5+ letters', () => {
    expect(candidateTerms('gritty tock radio')).toEqual(['gritty', 'tock', 'grit', 'ritt', 'itty'])
    expect(candidateTerms('gitty rock')).toEqual(['gitty', 'rock', 'gitt', 'itty'])
  })
  it('skips the whole name (already searched), short terms and stop words', () => {
    expect(candidateTerms('tock')).toEqual([])
    expect(candidateTerms('a bc dog')).toEqual(['dog'])
    expect(candidateTerms('radio')).toEqual([]) // equals the whole name
    expect(candidateTerms('radio fm')).toEqual(['radio']) // stop words only: no fragments
  })
  it('caps the requests and keeps the base filters', () => {
    const reqs = fuzzyRequests('abcdefgh ijklmnop qrstuvwx', [{ countrycode: 'CA', limit: 500, order: 'name' }])
    expect(reqs).toHaveLength(FUZZY_MAX_REQUESTS)
    expect(reqs.every((r) => r.countrycode === 'CA' && r.limit === FUZZY_LIMIT && r.order === 'votes' && r.reverse === true)).toBe(true)
    expect(reqs.slice(0, 3).map((r) => r.name)).toEqual(['abcdefgh', 'ijklmnop', 'qrstuvwx'])
    expect(fuzzyRequests('abcdefgh', [{ countrycode: 'CA' }, { countrycode: 'US' }])).toHaveLength(8)
  })
})

describe('fuzzyRank', () => {
  const stations = [
    mk({ uuid: 'a', name: 'Gritty Rock Radio', votes: 5, countrycode: 'CA' }),
    mk({ uuid: 'b', name: 'Gritty Rock', votes: 50, countrycode: 'CA' }),
    mk({ uuid: 'c', name: 'Gritty Tock Radio', votes: 1, countrycode: 'US' }),
    mk({ uuid: 'd', name: 'Smooth Jazz', votes: 99, countrycode: 'CA' }),
  ]
  it('ranks by score then votes, ignoring the name substring filter', () => {
    const out = fuzzyRank(stations, parseQuery('gritty tock radio'))
    expect(out.map((s) => s.uuid)).toEqual(['c', 'a', 'b'])
  })
  it('still applies the other filters', () => {
    expect(fuzzyRank(stations, parseQuery('gritty tock radio cc:CA')).map((s) => s.uuid)).toEqual(['a', 'b'])
  })
})
