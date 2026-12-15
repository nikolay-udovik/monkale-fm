// Properties of search that must hold for any query, checked on many seeded random ones (the same seed gives the same
// cases, so a failure is reproducible): spelling never changes a genre, narrowing claims are sound (the cache relies on
// them), plans stay within the request cap and ask for every picked genre, and add-then-remove leaves the query as it was.
import { describe, expect, it } from 'vitest'
import type { Station } from '../core/types'
import { filterAndSort } from './filter'
import { applyFacet } from './facets'
import { genreKey, genresOf, spellingsFor } from './genres'
import { MAX_REQUESTS, isNarrowing, planRequests } from './plan'
import { parseQuery } from './query'

/** mulberry32: a small seeded generator. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!
const some = <T,>(r: () => number, xs: readonly T[], max: number): T[] => {
  const n = Math.floor(r() * (max + 1))
  const out: T[] = []
  for (let i = 0; i < n; i++) {
    const x = pick(r, xs)
    if (!out.includes(x)) out.push(x)
  }
  return out
}

const GENRES = ['hip hop', 'drum and bass', 'smooth jazz', 'lo fi', 'jazz', 'rock', 'рок', 'k pop', 'r&b']
const COUNTRIES = ['UA', 'PL', 'DE', 'RU', 'GR', 'US']
const LANGS = ['russian', 'polish', 'german', 'english']
const WORDS = ['radio', 'fm', 'jazz', 'kyiv', 'free', 'hits']

/** A spelling of a genre a person might type: any case, words joined by a space, a dash or nothing. */
function respell(r: () => number, g: string): string {
  const sep = pick(r, [' ', '-', '', ' '])
  const words = g.split(' ').join(sep)
  return [...words].map((c) => (r() < 0.3 ? c.toUpperCase() : c)).join('')
}

/** A fixture directory of 300 Stations whose tags use random spellings of the genres. */
function directory(seed: number): Station[] {
  const r = rng(seed)
  return Array.from({ length: 300 }, (_, i) => ({
    uuid: `s${i}`,
    name: `${pick(r, WORDS)} ${pick(r, WORDS)} ${i}`,
    url: `https://s${i}.example/s`,
    tags: some(r, GENRES, 3).map((g) => respell(r, g)),
    countrycode: pick(r, COUNTRIES),
    language: some(r, LANGS, 2).join(',') || undefined,
    votes: Math.floor(r() * 1000),
  }))
}

const ids = (list: Station[], q: string) => new Set(filterAndSort(list, parseQuery(q)).map((s) => s.uuid))
const quote = (s: string) => (/[\s,"]/.test(s) ? `"${s}"` : s)

describe('search properties (seeded random cases)', () => {
  const DB = directory(20261215)

  it('a genre finds the same Stations whatever spelling it is typed in (200 cases)', () => {
    const r = rng(1)
    for (let i = 0; i < 200; i++) {
      const g = pick(r, GENRES)
      const a = ids(DB, `#${quote(g)}`)
      const b = ids(DB, `#${quote(respell(r, g))}`)
      expect(b, g).toEqual(a)
      // and it is never empty here: every genre appears in the fixture under some spelling
      expect(a.size, g).toBeGreaterThan(0)
    }
  })

  it('two genres find exactly the Stations of either (union), never only those with both', () => {
    const r = rng(2)
    for (let i = 0; i < 100; i++) {
      const [g1, g2] = [pick(r, GENRES), pick(r, GENRES)]
      const both = ids(DB, `#${quote(g1)} #${quote(g2)}`)
      const union = new Set([...ids(DB, `#${quote(g1)}`), ...ids(DB, `#${quote(g2)}`)])
      expect(both, `${g1} + ${g2}`).toEqual(union)
    }
  })

  it('narrowing claims are sound: when the cache may serve b from a, every result of b is a result of a (500 cases)', () => {
    const r = rng(3)
    const randomQuery = () => {
      const parts: string[] = []
      for (const g of some(r, GENRES, 2)) parts.push(`#${quote(respell(r, g))}`)
      const cc = some(r, COUNTRIES, 2)
      if (cc.length) parts.push(`cc:${cc.join(',')}`)
      const lang = some(r, LANGS, 1)
      if (lang.length) parts.push(`lang:${lang[0]}`)
      if (r() < 0.3) parts.push(pick(r, WORDS))
      return parts.join(' ')
    }
    let claims = 0
    for (let i = 0; i < 500; i++) {
      const a = randomQuery()
      // b: a with something added or taken away, so related pairs come up often
      const b = r() < 0.5 ? `${a} ${randomQuery()}`.trim() : a.split(' ').filter(() => r() < 0.6).join(' ')
      if (!isNarrowing(parseQuery(a), parseQuery(b))) continue
      claims++
      const ra = ids(DB, a)
      for (const id of ids(DB, b)) expect(ra.has(id), `${a} → ${b}: ${id}`).toBe(true)
    }
    expect(claims).toBeGreaterThan(50) // the check did run on real claims
  })

  it('plans stay within the request cap, ask for each picked genre, one spelling per request (300 cases)', () => {
    const r = rng(4)
    const vocabTags = GENRES.flatMap((g) => [g, g.replace(/ /g, '-'), g.replace(/ /g, '')]).map((v, i) => ({ value: v, label: v, count: 1000 - i }))
    const g = genresOf(vocabTags)
    const spell = (t: string) => spellingsFor(t, g)
    for (let i = 0; i < 300; i++) {
      const genres = some(r, GENRES, 5)
      const cc = some(r, COUNTRIES, 4)
      const q = [...genres.map((x) => `#${quote(respell(r, x))}`), cc.length ? `cc:${cc.join(',')}` : ''].join(' ').trim()
      const plan = planRequests(parseQuery(q), undefined, spell)
      if (!q) {
        expect(plan.kind).toBe('top')
        continue
      }
      if (plan.kind !== 'search') throw new Error(`no requests for ${q}`)
      expect(plan.requests.length, q).toBeLessThanOrEqual(MAX_REQUESTS)
      if (genres.length === 0) continue
      const asked = new Set(plan.requests.map((p) => genreKey(p.tagList?.[0] ?? '')))
      for (const x of genres) expect(asked.has(genreKey(x)), `${q}: ${x}`).toBe(true)
      for (const p of plan.requests) {
        expect(p.tagList, q).toHaveLength(1)
        expect(p.tagExact).toBe(true)
      }
    }
  })

  it('picking a genre and picking it again (in any spelling) gives the query back (200 cases)', () => {
    const r = rng(5)
    for (let i = 0; i < 200; i++) {
      const base = some(r, WORDS, 2).join(' ')
      const g = pick(r, GENRES)
      const added = applyFacet(base, 'tags', g)
      expect(parseQuery(added).tags.map(genreKey), added).toContain(genreKey(g))
      const removed = applyFacet(added, 'tags', respell(r, g))
      expect(removed.trim(), `${base} + ${g}`).toBe(base.trim())
    }
  })

  it('countries keep their OR, and a genre plus countries is (any genre) AND (any country)', () => {
    const r = rng(6)
    for (let i = 0; i < 100; i++) {
      const g = pick(r, GENRES)
      const cc = some(r, COUNTRIES, 3)
      if (cc.length === 0) continue
      const got = ids(DB, `#${quote(g)} cc:${cc.join(',')}`)
      const want = new Set([...ids(DB, `#${quote(g)}`)].filter((id) => cc.includes(DB.find((s) => s.uuid === id)!.countrycode!)))
      expect(got, `${g} in ${cc}`).toEqual(want)
    }
  })
})
