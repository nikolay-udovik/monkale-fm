import { describe, expect, it } from 'vitest'
import {
  BITRATE_PRESETS,
  EMPTY_VOCAB,
  HISTORY_MAX,
  VOCAB_TTL_MS,
  applySuggestion,
  chipsOf,
  cleanHistory,
  findSaved,
  fmtCount,
  matchRank,
  packVocab,
  pushHistory,
  rankEntries,
  removeLastChip,
  removeToken,
  saveSearch,
  stepHistory,
  suggest,
  tokenAt,
  tokenRanges,
  unpackVocab,
  unsaveSearch,
  type Vocab,
} from './suggest'

const e = (value: string, count: number, label = value) => ({ value, label, count })
const vocab: Vocab = {
  tags: [e('jazz', 1423), e('smooth jazz', 245), e('rock', 3000), e('lounge', 900), e('dance', 800), e('jazz fusion', 40), e('ja-pop', 10)],
  countries: [e('DE', 6642, 'Germany'), e('GB', 1972, 'The United Kingdom'), e('FR', 2100, 'France'), e('AT', 400, 'Austria'), e('DK', 300, 'Denmark')],
  languages: [e('german', 5000), e('english', 9000), e('serbo croatian', 200)],
  codecs: [e('mp3', 20000), e('aac', 8000), e('ogg', 900)],
}

describe('token detection', () => {
  it('splits on whitespace with positions, quotes group', () => {
    expect(tokenRanges('jazz #lounge  cc:DE').map((t) => [t.raw, t.start, t.end])).toEqual([
      ['jazz', 0, 4],
      ['#lounge', 5, 12],
      ['cc:DE', 14, 19],
    ])
    expect(tokenRanges('country:"united kingdom" x').map((t) => t.raw)).toEqual(['country:"united kingdom"', 'x'])
  })
  it('finds the token at the caret, or an empty one in whitespace', () => {
    expect(tokenAt('jazz #lo', 8).raw).toBe('#lo')
    expect(tokenAt('jazz #lo', 3).raw).toBe('jazz')
    expect(tokenAt('jazz  #lo', 5)).toEqual({ start: 5, end: 5, raw: '' })
    expect(tokenAt('', 0)).toEqual({ start: 0, end: 0, raw: '' })
  })
})

describe('ranking', () => {
  it('ranks exact, prefix, word start, then substring', () => {
    expect(matchRank('jazz', 'jazz')).toBe(0)
    expect(matchRank('jazz fusion', 'jazz')).toBe(1)
    expect(matchRank('smooth jazz', 'jazz')).toBe(2)
    expect(matchRank('nujazz', 'jazz')).toBe(3)
    expect(matchRank('rock', 'jazz')).toBeNull()
  })
  it('breaks ties by Station count, then keeps the vocabulary order', () => {
    const r = rankEntries(vocab.tags, 'ja', (x) => [x.value])
    expect(r.map((x) => x.value)).toEqual(['jazz', 'jazz fusion', 'ja-pop', 'smooth jazz'])
  })
})

describe('suggest', () => {
  it('#ja gives #jazz with its count first', () => {
    const r = suggest('#ja', 3, vocab)
    expect(r.items[0]).toMatchObject({ kind: 'tag', label: 'jazz', detail: '1,423', insert: '#jazz' })
    expect(r.items.map((i) => i.label)).toContain('smooth jazz')
    expect(r.token).toEqual({ start: 0, end: 3, raw: '#ja' })
  })
  it('quotes a tag with a space', () => {
    const r = suggest('#smooth', 7, vocab)
    expect(r.items[0]!.insert).toBe('#"smooth jazz"')
  })
  it('cc: lists countries by Station count with flags, and narrows by code or name', () => {
    const all = suggest('cc:', 3, vocab).items
    expect(all.map((i) => i.insert)).toEqual(['cc:DE', 'cc:FR', 'cc:GB', 'cc:AT', 'cc:DK'])
    expect(all[0]).toMatchObject({ kind: 'country', label: 'Germany', flag: '🇩🇪', detail: 'DE · 6,642' })
    expect(suggest('cc:au', 5, vocab).items.map((i) => i.insert)).toEqual(['cc:AT']) // "Austria"
    expect(suggest('cc:d', 4, vocab).items.map((i) => i.insert).slice(0, 2)).toEqual(['cc:DE', 'cc:DK']) // prefix matches first, a name that merely contains it last
  })
  it('keeps what is before the comma in a list and does not offer a value twice', () => {
    const r = suggest('cc:DE,a', 7, vocab).items
    expect(r[0]!.insert).toBe('cc:DE,AT')
    expect(suggest('cc:DE,', 6, vocab).items.map((i) => i.insert)).not.toContain('cc:DE,DE')
  })
  it('lang: and codec: use their vocabularies; a spaced language is quoted', () => {
    expect(suggest('lang:ger', 8, vocab).items[0]).toMatchObject({ insert: 'lang:german', detail: '5,000' })
    expect(suggest('lang:serbo', 10, vocab).items[0]!.insert).toBe('lang:"serbo croatian"')
    expect(suggest('codec:', 6, vocab).items.map((i) => i.label)).toEqual(['MP3', 'AAC', 'OGG'])
  })
  it('br>=, br<= and br: offer the presets, narrowed by the digits typed', () => {
    expect(BITRATE_PRESETS).toEqual([64, 128, 192, 256, 320])
    expect(suggest('br>=', 4, vocab).items.map((i) => i.insert)).toEqual(['br>=64', 'br>=128', 'br>=192', 'br>=256', 'br>=320'])
    expect(suggest('br:1', 4, vocab).items.map((i) => i.insert)).toEqual(['br:128', 'br:192'])
    expect(suggest('br<=3', 5, vocab).items.map((i) => i.insert)).toEqual(['br<=320'])
  })
  it('sort: lists the keys, keeps the sign, skips keys already used', () => {
    expect(suggest('sort:', 5, vocab).items.map((i) => i.insert)).toContain('sort:votes')
    expect(suggest('sort:-v', 7, vocab).items.map((i) => i.insert)).toEqual(['sort:-votes'])
    expect(suggest('sort:votes,c', 12, vocab).items.map((i) => i.insert)).toEqual(['sort:votes,clicks', 'sort:votes,country', 'sort:votes,codec'])
  })
  it('a token being started offers keyword names; a plain word offers the countries, languages and genres it names', () => {
    expect(suggest('c', 1, vocab).items.map((i) => i.label)).toEqual(['cc:', 'country:', 'codec:', 'clicks>='])
    // "jazz" names the genre exactly: the genre is on top (what Enter takes), the search in Station names right under it.
    expect(suggest('jazz', 4, vocab).items.map((i) => `${i.kind}:${i.insert}`)).toEqual(['tag:#jazz', 'name:jazz', 'tag:#"jazz fusion"', 'tag:#"smooth jazz"'])
    // "germ" names nothing exactly: the name search is on top, the filters it may be under it.
    const germ = suggest('germ', 4, vocab).items
    expect(germ.map((i) => `${i.kind}:${i.insert}`)).toEqual(['name:germ', 'country:cc:DE', 'lang:lang:german'])
    expect(germ[1]).toMatchObject({ label: 'Germany', flag: '🇩🇪', detail: '6,642' })
    expect(suggest('xyz', 3, vocab).items).toEqual([])
    expect(suggest('ja', 2, vocab).items).toEqual([]) // two letters: too short to guess
    expect(suggest('', 0, vocab).items).toEqual([])
    expect(suggest('"jazz', 5, vocab).items).toEqual([])
  })
  it('works with an empty vocabulary (nothing loaded yet)', () => {
    expect(suggest('#ja', 3, EMPTY_VOCAB).items).toEqual([])
    expect(suggest('br>=', 4, EMPTY_VOCAB).items.length).toBe(5)
  })
  it('only the token under the caret matters', () => {
    const r = suggest('#jazz #lo cc:DE', 8, vocab)
    expect(r.token.raw).toBe('#lo')
    expect(r.items[0]!.insert).toBe('#lounge')
  })
})

describe('accepting a suggestion', () => {
  it('replaces the token and adds a space after a finished one', () => {
    const r = suggest('x #ja', 5, vocab)
    expect(applySuggestion('x #ja', r.token, r.items[0]!)).toEqual({ text: 'x #jazz ', caret: 8 })
  })
  it('does not double the space and leaves the rest of the text alone', () => {
    const r = suggest('#ja cc:DE', 3, vocab)
    expect(applySuggestion('#ja cc:DE', r.token, r.items[0]!)).toEqual({ text: '#jazz cc:DE', caret: 6 })
  })
  it('a keyword that wants a value gets no space', () => {
    const r = suggest('cod', 3, vocab)
    expect(r.items[0]!.insert).toBe('codec:')
    expect(applySuggestion('cod', r.token, r.items[0]!)).toEqual({ text: 'codec:', caret: 6 })
  })
})

describe('filter chips', () => {
  it('shows filters, not plain words or quoted phrases', () => {
    const c = chipsOf('jazz fm "hot 97" #lounge cc:DE,AT br>=128 near:Berlin https')
    expect(c.map((x) => [x.raw, x.kind])).toEqual([
      ['#lounge', 'tag'],
      ['cc:DE,AT', 'country'],
      ['br>=128', 'bitrate'],
      ['near:Berlin', 'place'],
      ['https', 'flag'],
    ])
    expect(c[1]!.flag).toBe('🇩🇪')
  })
  it('flags a token that was not understood', () => {
    expect(chipsOf('foo:bar br>=x')).toMatchObject([{ kind: 'bad' }, { kind: 'bad' }])
  })
  it('removes one chip and tidies the spaces', () => {
    const t = 'jazz #lounge cc:DE br>=128'
    const mid = chipsOf(t)[1]!
    expect(removeToken(t, mid)).toBe('jazz #lounge br>=128')
    expect(removeToken('#a', chipsOf('#a')[0]!)).toBe('')
  })
  it('removes the last chip, and leaves a text with none alone', () => {
    expect(removeLastChip('jazz #lounge cc:DE')).toBe('jazz #lounge')
    expect(removeLastChip('jazz #lounge cc:DE https')).toBe('jazz #lounge cc:DE')
    expect(removeLastChip('jazz fm')).toBe('jazz fm')
  })
})

describe('history', () => {
  it('keeps the last 30, newest last, no repeats, no blanks', () => {
    let h: string[] = []
    for (let i = 0; i < 40; i++) h = pushHistory(h, `q${i}`)
    expect(h).toHaveLength(HISTORY_MAX)
    expect(h[0]).toBe('q10')
    expect(h[29]).toBe('q39')
    h = pushHistory(h, 'q20')
    expect(h[29]).toBe('q20')
    expect(h.filter((x) => x === 'q20')).toHaveLength(1)
    expect(pushHistory(h, '   ')).toEqual(h)
  })
  it('walks back with ↑ and forward with ↓, ending on an empty input', () => {
    const h = ['a', 'b', 'c']
    let r = stepHistory(h, h.length, -1)
    expect(r).toEqual({ pos: 2, text: 'c' })
    r = stepHistory(h, r.pos, -1)
    expect(r.text).toBe('b')
    r = stepHistory(h, r.pos, -1)
    r = stepHistory(h, r.pos, -1) // stops at the oldest
    expect(r).toEqual({ pos: 0, text: 'a' })
    r = stepHistory(h, r.pos, 1)
    r = stepHistory(h, r.pos, 1)
    r = stepHistory(h, r.pos, 1)
    expect(r).toEqual({ pos: 3, text: '' })
    expect(stepHistory([], 0, -1)).toEqual({ pos: 0, text: '' })
  })
  it('cleans what storage returns', () => {
    expect(cleanHistory(['a', 5, '', '  b  ', null])).toEqual(['a', 'b'])
    expect(cleanHistory('nope')).toEqual([])
  })
})

describe('saved searches', () => {
  const a = { name: 'german jazz', query: '#jazz cc:DE' }
  it('saves a new one, replaces one of the same name in any case', () => {
    expect(saveSearch([], 'german jazz', ' #jazz cc:DE ')).toEqual([a])
    expect(saveSearch([a], 'German  Jazz', '#jazz cc:AT')).toEqual([{ name: 'German Jazz', query: '#jazz cc:AT' }])
    expect(saveSearch([a], 'two', 'x')).toEqual([a, { name: 'two', query: 'x' }])
  })
  it('refuses an empty name or query', () => {
    expect(saveSearch([], '  ', 'x')).toBeNull()
    expect(saveSearch([], 'n', '  ')).toBeNull()
  })
  it('removes by name, null when there is none', () => {
    expect(unsaveSearch([a], 'GERMAN JAZZ')).toEqual([])
    expect(unsaveSearch([a], 'nope')).toBeNull()
  })
  it('finds by name or by the start of it', () => {
    expect(findSaved([a], 'german jazz')).toBe(a)
    expect(findSaved([a], 'ger')).toBe(a)
    expect(findSaved([a], 'x')).toBeNull()
  })
})

describe('vocabulary cache', () => {
  it('round-trips, and expires after 24 h', () => {
    const packed = packVocab(vocab, 1000)
    expect(unpackVocab(JSON.parse(JSON.stringify(packed)), 1000 + VOCAB_TTL_MS)).toEqual(vocab)
    expect(unpackVocab(packed, 1000 + VOCAB_TTL_MS + 1)).toBeNull()
    expect(unpackVocab(null, 1)).toBeNull()
    expect(unpackVocab({ at: 'x' }, 1)).toBeNull()
  })
  it('formats counts', () => {
    expect(fmtCount(1423)).toBe('1,423')
    expect(fmtCount(7)).toBe('7')
    expect(fmtCount(1234567)).toBe('1,234,567')
  })
})

describe('genres in suggestions: merged spellings, whole phrases', () => {
  const V = {
    tags: [
      { value: 'hiphop', label: 'hiphop', count: 279 },
      { value: 'hip hop', label: 'hip hop', count: 246 },
      { value: 'hip-hop', label: 'hip-hop', count: 246 },
    ],
    countries: [{ value: 'NZ', label: 'New Zealand', count: 300 }],
    languages: [],
    codecs: [],
  }
  const tab = (text: string) => {
    const s = suggest(text, text.length, V)
    return { items: s.items.map((i) => `${i.label} ${i.detail}`), after: applySuggestion(text, s.token, s.items[0]!).text }
  }

  it('#hip offers the genre once, every spelling counted', () => {
    expect(tab('#hip')).toEqual({ items: ['hip hop 771'], after: '#"hip hop" ' })
  })

  it('"hip hop" names the genre: it is on top, and taking it replaces both words (it used to leave "hip" as a name word)', () => {
    expect(tab('hip hop')).toEqual({ items: ['hip hop 771', 'hip hop in Station names'], after: '#"hip hop" ' })
    expect(tab('hiphop').after).toBe('#"hip hop" ') // any spelling names it
    // After a name word, Enter keeps the name search on top; Tab (the first filter row) still takes the phrase whole.
    const s = suggest('jazz hip hop', 12, V)
    expect(s.items[0]!.kind).toBe('name')
    expect(applySuggestion('jazz hip hop', s.token, s.items.find((i) => i.kind !== 'name')!).text).toBe('jazz #"hip hop" ')
  })

  it('a country of two words too; a part of a name puts the name search on top', () => {
    const s = suggest('new zea', 7, V)
    expect(s.items.map((i) => i.kind)).toEqual(['name', 'country'])
    expect(applySuggestion('new zea', s.token, s.items[1]!).text).toBe('cc:NZ ')
    expect(tab('new zealand').after).toBe('cc:NZ ')
  })
})

describe('a word that is also a genre, inside a Station name', () => {
  const V = { tags: [{ value: 'radio', label: 'radio', count: 900 }, { value: 'jazz', label: 'jazz', count: 1400 }], countries: [], languages: [], codecs: [] }
  it('"athens free radio": the name search stays on top (Enter must not turn radio into #radio)', () => {
    const s = suggest('athens free radio', 17, V)
    expect(s.items.map((i) => `${i.kind}:${i.label}`)).toEqual(['name:athens free radio', 'tag:radio'])
  })
  it('alone, or after other filters, the word is the genre', () => {
    expect(suggest('radio', 5, V).items[0]!.kind).toBe('tag')
    expect(suggest('cc:DE jazz', 10, V).items[0]!.kind).toBe('tag')
  })
})

describe('languages by their own name', () => {
  const V = {
    tags: [{ value: 'рок', label: 'рок', count: 26 }],
    countries: [],
    languages: [
      { value: 'russian', label: 'russian', count: 1461 },
      { value: 'язык: русский', label: 'язык: русский', count: 67 },
      { value: 'german', label: 'german', count: 5571 },
    ],
    codecs: [],
  }
  it('"русский" finds russian first (its own name), the stray value only after; alone it is on top', () => {
    const s = suggest('русский', 7, V)
    expect(s.items.map((i) => `${i.kind}:${i.label}`)).toEqual(['lang:russian · русский', 'name:русский', 'lang:язык: русский'])
    expect(s.items[0]!.insert).toBe('lang:russian')
  })
  it('lang: completes by the own name too', () => {
    expect(suggest('lang:deu', 8, V).items[0]).toMatchObject({ insert: 'lang:german', label: 'german · deutsch' })
  })
})
