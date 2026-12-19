// Search helpers for the Discover query input: autocomplete, filter chips, query history and saved searches.
// Pure (no DOM, no network): the vocabulary comes in as data. Spec §26.
import type { SavedSearch, SortKey } from '../core/types'
import { MAX_SAVED_SEARCHES } from '../core/sanitize'
import { flagEmoji } from '../core/flags'
import { defaultDir, parseQuery, SORT_KEYS } from './query'
import { genreKey, genresOf } from './genres'
import { isKnownLanguage, nativeLanguageName } from './languages'

// ---------- vocabulary ----------

export interface VocabEntry {
  /** What goes into the query: a tag, an ISO code, a language or codec name. */
  value: string
  /** What the list shows (a country's name; else the value). */
  label: string
  count: number
}

export interface Vocab {
  tags: VocabEntry[]
  countries: VocabEntry[]
  languages: VocabEntry[]
  codecs: VocabEntry[]
}

export const EMPTY_VOCAB: Vocab = { tags: [], countries: [], languages: [], codecs: [] }

/** Bitrate presets for `br>=`, `br<=` and `br:`. */
export const BITRATE_PRESETS: readonly number[] = [64, 128, 192, 256, 320]

/** Cache lifetime of the fetched vocabulary. */
export const VOCAB_TTL_MS = 24 * 60 * 60 * 1000

// ---------- cache (compact form for localStorage) ----------

interface VocabCache {
  at: number
  tags: [string, number][]
  countries: [string, string, number][]
  languages: [string, number][]
  codecs: [string, number][]
}

export function packVocab(v: Vocab, at: number): VocabCache {
  return {
    at,
    tags: v.tags.map((e) => [e.value, e.count]),
    countries: v.countries.map((e) => [e.value, e.label, e.count]),
    languages: v.languages.map((e) => [e.value, e.count]),
    codecs: v.codecs.map((e) => [e.value, e.count]),
  }
}

const isRow = (r: unknown, n: number): r is unknown[] => Array.isArray(r) && r.length === n && typeof r[0] === 'string'

/** The vocabulary in a stored cache, or null when it is missing, malformed or older than 24 h. */
export function unpackVocab(raw: unknown, now: number): Vocab | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Partial<VocabCache>
  if (typeof c.at !== 'number' || now - c.at > VOCAB_TTL_MS || c.at > now + 60_000) return null
  const list = (a: unknown, n: number): unknown[][] => (Array.isArray(a) ? a.filter((r): r is unknown[] => isRow(r, n)) : [])
  const count = (x: unknown) => (typeof x === 'number' && x > 0 ? x : 0)
  return {
    tags: list(c.tags, 2).map((r) => ({ value: r[0] as string, label: r[0] as string, count: count(r[1]) })),
    countries: list(c.countries, 3).map((r) => ({ value: r[0] as string, label: String(r[1]), count: count(r[2]) })),
    languages: list(c.languages, 2).map((r) => ({ value: r[0] as string, label: r[0] as string, count: count(r[1]) })),
    codecs: list(c.codecs, 2).map((r) => ({ value: r[0] as string, label: r[0] as string, count: count(r[1]) })),
  }
}

// ---------- token ranges ----------

export interface TokenRange {
  start: number
  end: number
  /** As typed, quotes included. */
  raw: string
}

/** Whitespace-separated tokens with their positions. Double quotes group words, as in `tokenize`. */
export function tokenRanges(text: string): TokenRange[] {
  const out: TokenRange[] = []
  let start = -1
  let quote = false
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i]
    const space = ch === undefined || (!quote && /\s/.test(ch))
    if (space) {
      if (start >= 0) out.push({ start, end: i, raw: text.slice(start, i) })
      start = -1
    } else {
      if (start < 0) start = i
      if (ch === '"') quote = !quote
    }
  }
  return out
}

/** The token the caret is in or touches: an empty range at the caret when it sits in whitespace. */
export function tokenAt(text: string, caret: number): TokenRange {
  const c = Math.max(0, Math.min(text.length, caret))
  for (const t of tokenRanges(text)) if (c >= t.start && c <= t.end) return t
  return { start: c, end: c, raw: '' }
}

// ---------- suggestions ----------

/** `name`: run the words as typed, a search of Station names (the row that says so beside the filters a word may be). */
export type SuggestKind = 'tag' | 'country' | 'lang' | 'codec' | 'bitrate' | 'sort' | 'keyword' | 'name' | 'guide'

export interface Suggestion {
  kind: SuggestKind
  /** What the token becomes. */
  insert: string
  /** Shown in the list. */
  label: string
  /** Right column: a Station count, or a hint. */
  detail?: string
  /** Country flag emoji (countries). */
  flag?: string
  /** The token is finished: a space follows it. False for a keyword prefix like `cc:` that wants a value next. */
  done: boolean
}

export const MAX_SUGGESTIONS = 8

/** `1423` -> `1,423`. */
export function fmtCount(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** 0 exact, 1 starts with, 2 a word starts with it, 3 contains, null no match. */
export function matchRank(candidate: string, q: string): number | null {
  const c = candidate.toLowerCase()
  if (!q) return 3
  if (c === q) return 0
  if (c.startsWith(q)) return 1
  if (new RegExp(`[\\s\\-_/]${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(c)) return 2
  return c.includes(q) ? 3 : null
}

/** Entries that match `q`, best first: by match rank, then by Station count, then by name. */
export function rankEntries(entries: readonly VocabEntry[], q: string, fields: (e: VocabEntry) => string[], limit = MAX_SUGGESTIONS): VocabEntry[] {
  const needle = q.trim().toLowerCase()
  const scored: { e: VocabEntry; rank: number; i: number }[] = []
  entries.forEach((e, i) => {
    let best: number | null = null
    for (const f of fields(e)) {
      const r = matchRank(f, needle)
      if (r != null && (best == null || r < best)) best = r
    }
    if (best != null) scored.push({ e, rank: best, i })
  })
  scored.sort((a, b) => a.rank - b.rank || b.e.count - a.e.count || a.i - b.i)
  return scored.slice(0, limit).map((s) => s.e)
}

/** A filter found by name in the whole directory's vocabulary: a country (by name or code), a genre tag or a language. */
export interface FoundFilter {
  kind: 'countries' | 'tags' | 'languages'
  /** The country code, the tag or the language. */
  value: string
  label: string
  /** Stations in the directory with it. */
  count: number
  /** A language's own name ("русский" for russian): it is found by it too, and the list shows it. */
  native?: string
}

/**
 * Countries, genres and languages whose name matches `q`, best first (exact, starts with, a word starts with, then contains when
 * `loose`), countries first on a tie. What the filter column's find box lists, and what a plain word in the search box suggests:
 * `ukr` finds Ukraine (cc:UA), the ukrainian language and genre tags.
 */
export function findFilters(q: string, vocab: Vocab, limit = MAX_SUGGESTIONS, loose = true): FoundFilter[] {
  const needle = q.trim().toLowerCase()
  if (needle.length < 2) return []
  const maxRank = loose ? 3 : 2
  const out: { f: FoundFilter; rank: number; order: number }[] = []
  const add = (kind: FoundFilter['kind'], order: number, entries: readonly VocabEntry[], fields: (e: VocabEntry) => string[], label: (e: VocabEntry) => string) => {
    for (const e of entries) {
      let best: number | null = null
      for (const f of fields(e)) {
        const r = matchRank(f, needle)
        if (r != null && r <= maxRank && (best == null || r < best)) best = r
      }
      if (best != null) out.push({ f: { kind, value: e.value, label: label(e), count: e.count }, rank: best, order })
    }
  }
  add('countries', 0, vocab.countries, (e) => (needle.length <= 2 ? [e.value, e.label] : [e.label]), (e) => e.label)
  // A language is found by its own name too: "русский" finds russian (1,461 Stations), not only the stray "язык: русский" (67).
  // Only real languages (and the odd big value the browser does not name): Radio Browser's language field is free text, and
  // "rock" (4 Stations) is no language to offer (user, 2026-12-19).
  const languages = vocab.languages.filter((e) => isKnownLanguage(e.value) || e.count >= 200)
  add('languages', 1, languages, (e) => {
    const n = nativeLanguageName(e.value)
    return n ? [e.value, n] : [e.value]
  }, (e) => e.value)
  for (const x of out) if (x.f.kind === 'languages') {
    const n = nativeLanguageName(x.f.value)
    if (n) x.f.native = n
  }
  const g = genresOf(vocab.tags)
  add('tags', 2, g.entries, (e) => [...(g.spellings.get(genreKey(e.value)) ?? [e.value])], (e) => e.value)
  // Equally good matches: the one more Stations carry first (the genre rock, 2,942, before the stray language "rock", 4);
  // the kind decides only a tie.
  out.sort((a, b) => a.rank - b.rank || b.f.count - a.f.count || a.order - b.order)
  return out.slice(0, limit).map((x) => x.f)
}

const quoteIfSpaced = (s: string): string => (/[\s,"]/.test(s) ? `"${s.replace(/"/g, '')}"` : s)

/** Keywords offered while a token is being started. `done: false` ones take a value next. */
const KEYWORDS: readonly { word: string; detail: string; done: boolean }[] = [
  { word: 'cc:', detail: 'a country, by its code', done: false },
  { word: 'country:', detail: 'a country, by its name', done: false },
  { word: 'lang:', detail: 'a language', done: false },
  { word: 'codec:', detail: 'a format: mp3, aac…', done: false },
  { word: 'br>=', detail: 'sound quality: kbps and up', done: false },
  { word: 'br<=', detail: 'kbps or less', done: false },
  { word: 'br:', detail: 'kbps, or a range', done: false },
  { word: 'sort:', detail: 'the order of the list', done: false },
  { word: 'near:', detail: 'around a city', done: false },
  { word: 'r:', detail: 'distance in km, with near:', done: false },
  { word: 'votes>=', detail: 'at least this many votes', done: false },
  { word: 'clicks>=', detail: 'played at least this often', done: false },
  { word: 'limit:', detail: 'how many at a time', done: false },
  { word: 'https', detail: 'secure streams only', done: true },
  { word: 'geo', detail: 'on the map only', done: true },
  { word: 'hls', detail: 'HLS streams only', done: true },
  { word: '-hls', detail: 'no HLS streams', done: true },
  { word: 'fav', detail: 'your Favorites only', done: true },
]

/** The part of a comma list after the last comma, and everything before it (kept as is). */
function splitList(value: string): { head: string; last: string } {
  const i = value.lastIndexOf(',')
  return { head: value.slice(0, i + 1), last: value.slice(i + 1) }
}

function listItems(prefix: string, entries: readonly VocabEntry[], kind: SuggestKind, value: string, fields: (e: VocabEntry) => string[], make: (e: VocabEntry) => { insert: string; label: string; flag?: string; detail: string }): Suggestion[] {
  const { head, last } = splitList(value)
  const chosen = new Set(head.split(',').filter(Boolean).map((x) => x.toLowerCase()))
  const pool = entries.filter((e) => !chosen.has(e.value.toLowerCase()))
  return rankEntries(pool, last.replace(/^"/, ''), fields).map((e) => {
    const m = make(e)
    return { kind, label: m.label, flag: m.flag, detail: m.detail, insert: `${prefix}${head}${m.insert}`, done: true }
  })
}

/**
 * Suggestions for the token at the caret: `#ja` gives `#jazz`, `cc:` countries, `lang:`, `codec:`, `br>=` presets,
 * `sort:` keys, and keyword names for a token that is just being started. Empty when nothing helps.
 */
export function suggest(text: string, caret: number, vocab: Vocab, limit = MAX_SUGGESTIONS): { token: TokenRange; items: Suggestion[] } {
  const token = tokenAt(text, caret)
  const typed = text.slice(token.start, Math.max(token.start, Math.min(caret, token.end)))
  const low = typed.toLowerCase()
  const none = { token, items: [] as Suggestion[] }
  if (!typed || typed.startsWith('"')) return none

  if (low.startsWith('#')) {
    const g = genresOf(vocab.tags) // one row per genre, its spellings merged: "#hip" offers "hip hop 771" once
    const items = rankEntries(g.entries, typed.slice(1).replace(/^"/, ''), (e) => [...(g.spellings.get(genreKey(e.value)) ?? [e.value])]).map<Suggestion>((e) => ({
      kind: 'tag',
      label: e.value,
      detail: fmtCount(e.count),
      insert: `#${quoteIfSpaced(e.value)}`,
      done: true,
    }))
    return { token, items: items.filter((s) => s.insert.toLowerCase() !== low).slice(0, limit) }
  }

  const keyed = /^(cc|country|lang|language|codec):(.*)$/i.exec(typed)
  if (keyed) {
    const key = keyed[1]!.toLowerCase()
    const value = keyed[2]!
    const prefix = typed.slice(0, key.length + 1) // keeps the typed spelling of the key
    if (key === 'cc') {
      const items = listItems(prefix, vocab.countries, 'country', value, (e) => [e.value, e.label], (e) => ({
        insert: e.value,
        label: e.label,
        flag: flagEmoji(e.value),
        detail: `${e.value} · ${fmtCount(e.count)}`,
      }))
      return { token, items: items.slice(0, limit) }
    }
    if (key === 'country') {
      const items = listItems(prefix, vocab.countries, 'country', value, (e) => [e.label, e.value], (e) => ({
        insert: quoteIfSpaced(e.label),
        label: e.label,
        flag: flagEmoji(e.value),
        detail: `${e.value} · ${fmtCount(e.count)}`,
      }))
      return { token, items: items.slice(0, limit) }
    }
    if (key === 'lang' || key === 'language') {
      const items = listItems(
        prefix,
        vocab.languages,
        'lang',
        value,
        (e) => [e.value, nativeLanguageName(e.value) ?? ''].filter(Boolean),
        (e) => {
          const n = nativeLanguageName(e.value)
          return { insert: quoteIfSpaced(e.value), label: n ? `${e.value} · ${n}` : e.value, detail: fmtCount(e.count) }
        },
      )
      return { token, items: items.slice(0, limit) }
    }
    if (key === 'codec') {
      const items = listItems(prefix, vocab.codecs, 'codec', value, (e) => [e.value], (e) => ({ insert: e.value, label: e.value.toUpperCase(), detail: fmtCount(e.count) }))
      return { token, items: items.slice(0, limit) }
    }
    return none
  }

  const num = /^(br)(>=|<=|:)(\d*)$/i.exec(typed)
  if (num) {
    const op = num[2]!
    const digits = num[3]!
    const items = BITRATE_PRESETS.filter((n) => String(n).startsWith(digits) && String(n) !== digits).map<Suggestion>((n) => ({
      kind: 'bitrate',
      label: `br${op}${n}`,
      detail: op === '>=' ? `${n} kbps or more` : op === '<=' ? `${n} kbps or less` : `exactly ${n} kbps`,
      insert: `br${op}${n}`,
      done: true,
    }))
    return { token, items: items.slice(0, limit) }
  }

  const sort = /^sort:(.*)$/i.exec(typed)
  if (sort) {
    const { head, last } = splitList(sort[1]!)
    const sign = last[0] === '-' || last[0] === '+' ? last[0] : ''
    const word = last.slice(sign.length).toLowerCase()
    const used = new Set(head.split(',').map((x) => x.replace(/^[-+]/, '').toLowerCase()))
    const items: Suggestion[] = []
    for (const k of SORT_KEYS as readonly SortKey[]) {
      if (used.has(k) || !k.startsWith(word)) continue
      const dir = sign ? (sign === '-' ? 'descending' : 'ascending') : defaultDir(k) === 'desc' ? 'high to low' : k === 'random' ? 'shuffled' : 'A to Z'
      items.push({ kind: 'sort', label: `${sign}${k}`, detail: dir, insert: `sort:${head}${sign}${k}`, done: true })
    }
    return { token, items: items.filter((s) => s.insert.toLowerCase() !== low).slice(0, limit) }
  }

  // A token being started: offer keyword names (not for plain words that merely share a letter with one).
  const items = KEYWORDS.filter((k) => k.word.startsWith(low) && k.word !== low).map<Suggestion>((k) => ({ kind: 'keyword', label: k.word, detail: k.detail, insert: k.word, done: k.done }))
  // A plain word of 3+ letters may be a country, a language or a genre: `ukr` offers Ukraine (cc:UA). The word itself, run as is,
  // still searches Station names. Plain words just before it count too, when together they name one ("hip hop", "new zealand"):
  // then the whole phrase is what a pick replaces, not only its last word.
  if (/^[\p{L}][\p{L}\s-]{2,}$/u.test(typed)) {
    const phrase = phraseAt(text, token, caret, vocab, limit)
    const tok = phrase?.token ?? token
    const found = phrase?.found ?? findFilters(typed, vocab, limit, false)
    if (found.length > 0) {
      // The words may be a filter, or part of a Station's name: both are offered, and the list says which is which. The
      // filter that names the words exactly goes on top ("jazz", "cc:DE france"), else the name search. Only a suggestion:
      // Enter runs the words as typed, a pick (Tab, ↓, a click) takes a row. With other name words before them they are part
      // of a name: "athens free radio" is a Station, not "athens free" with the genre radio.
      const words = text.slice(tok.start, Math.min(caret, tok.end))
      const filters = found.map(filterSuggestion)
      const name: Suggestion = { kind: 'name', label: parseQuery(text.slice(0, Math.min(caret, tok.end))).name || words, detail: 'in Station names', insert: tok.raw, done: true }
      const alone = parseQuery(text.slice(0, tok.start)).name === ''
      const rows = alone && exactFilter(found[0]!, words) ? [filters[0]!, name, ...filters.slice(1)] : [name, ...filters]
      return { token: tok, items: [...rows, ...items].slice(0, limit) }
    }
  }
  return { token, items: items.slice(0, limit) }
}

function filterSuggestion(f: FoundFilter): Suggestion {
  if (f.kind === 'countries') return { kind: 'country', label: f.label, flag: flagEmoji(f.value), detail: fmtCount(f.count), insert: `cc:${f.value}`, done: true }
  if (f.kind === 'languages') return { kind: 'lang', label: f.native ? `${f.value} · ${f.native}` : f.value, detail: fmtCount(f.count), insert: `lang:${quoteIfSpaced(f.value)}`, done: true }
  return { kind: 'tag', label: f.value, detail: fmtCount(f.count), insert: `#${quoteIfSpaced(f.value)}`, done: true }
}

/** The words name this filter exactly (case, spaces and dashes aside): "hip-hop" is the genre hip hop, "france" is France. */
function exactFilter(f: FoundFilter, words: string): boolean {
  const w = genreKey(words)
  return !!w && (genreKey(f.label) === w || genreKey(f.value) === w || (!!f.native && genreKey(f.native) === w))
}

/**
 * The longest run of 2 or 3 plain words ending at the caret's word that names a country, a language or a genre (its name starts
 * with them), with the suggestions for it. Null when the words before do not join into one.
 */
function phraseAt(text: string, token: TokenRange, caret: number, vocab: Vocab, limit: number): { token: TokenRange; found: FoundFilter[] } | null {
  const toks = tokenRanges(text)
  const i = toks.findIndex((t) => t.start === token.start)
  if (i < 1) return null
  const plain = (t: TokenRange) => /^[\p{L}][\p{L}-]*$/u.test(t.raw)
  for (let n = Math.min(3, i + 1); n >= 2; n--) {
    const run = toks.slice(i - n + 1, i + 1)
    if (!run.every(plain)) continue
    const start = run[0]!.start
    const words = text.slice(start, Math.min(caret, token.end))
    const found = findFilters(words, vocab, limit, false)
    if (found.length === 0) continue
    return { token: { start, end: token.end, raw: text.slice(start, token.end) }, found }
  }
  return null
}

/** The text with the token replaced by the suggestion, and where the caret goes (after the token, and a space when it is finished). */
export function applySuggestion(text: string, token: TokenRange, s: Suggestion): { text: string; caret: number } {
  const before = text.slice(0, token.start)
  const after = text.slice(token.end)
  const gap = s.done && !/^\s/.test(after) ? ' ' : ''
  const next = `${before}${s.insert}${gap}${after}`
  const caret = before.length + s.insert.length + (s.done ? 1 : 0)
  return { text: next, caret: Math.min(caret, next.length) }
}

// ---------- chips ----------

export type ChipKind = 'tag' | 'country' | 'lang' | 'codec' | 'bitrate' | 'sort' | 'place' | 'flag' | 'bad'

export interface Chip extends TokenRange {
  kind: ChipKind
  label: string
  /** Country flag for `cc:` chips. */
  flag?: string
}

function chipKind(raw: string): ChipKind {
  const l = raw.toLowerCase()
  if (l.startsWith('#')) return 'tag'
  if (/^(cc|country):/.test(l)) return 'country'
  if (/^(lang|language):/.test(l)) return 'lang'
  if (l.startsWith('codec:')) return 'codec'
  if (/^br[<>:=]/.test(l)) return 'bitrate'
  if (l.startsWith('sort:')) return 'sort'
  if (/^(near|r|radius):/.test(l)) return 'place'
  return 'flag'
}

/** The tokens of a query that are filters (not plain name words), with their positions. An ignored token is a chip too, flagged `bad`. */
export function chipsOf(text: string): Chip[] {
  const out: Chip[] = []
  for (const t of tokenRanges(text)) {
    if (t.raw.startsWith('"')) continue // a quoted phrase is a name
    const q = parseQuery(t.raw)
    if (q.unknown.length === 0 && q.name) continue // a plain word
    const kind: ChipKind = q.unknown.length ? 'bad' : chipKind(t.raw)
    // A genre reads as itself ("♪ hip hop"), not as the syntax that names it (#"hip hop").
    const label = kind === 'tag' ? `♪ ${t.raw.slice(1).replace(/"/g, '')}` : t.raw
    const chip: Chip = { ...t, kind, label }
    if (/^cc:/i.test(t.raw)) {
      const first = t.raw.slice(3).split(',')[0] ?? ''
      const f = flagEmoji(first)
      if (f) chip.flag = f
    }
    out.push(chip)
  }
  return out
}

/** The text without one token, with the whitespace around it tidied up. */
export function removeToken(text: string, t: TokenRange): string {
  return `${text.slice(0, t.start)}${text.slice(t.end)}`.replace(/\s{2,}/g, ' ').trim()
}

/** The text without its last filter chip, or the same text when there is none. */
export function removeLastChip(text: string): string {
  const chips = chipsOf(text)
  const last = chips[chips.length - 1]
  return last ? removeToken(text, last) : text
}

// ---------- history ----------

export const HISTORY_MAX = 30

/** Add a query to the history (newest last): blank ones are ignored, a repeat moves to the end, the list stays at 30. */
export function pushHistory(list: readonly string[], query: string): string[] {
  const q = query.trim()
  if (!q) return [...list]
  const out = list.filter((x) => x !== q)
  out.push(q)
  return out.slice(-HISTORY_MAX)
}

/**
 * One step of walking the history with ↑ (dir -1, older) and ↓ (dir 1, newer). `pos` is an index into `list`, or
 * `list.length` for "not walking". Walking past the newest entry gives an empty text again.
 */
export function stepHistory(list: readonly string[], pos: number, dir: -1 | 1): { pos: number; text: string } {
  const n = list.length
  if (n === 0) return { pos: 0, text: '' }
  const p = Math.max(0, Math.min(n, (pos > n ? n : pos) + dir))
  return { pos: p, text: p >= n ? '' : list[p]! }
}

/** Keep only well-formed history entries (from storage). */
export function cleanHistory(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const x of raw) if (typeof x === 'string' && x.trim() && x.length <= 500) out.push(x.trim())
  return out.slice(-HISTORY_MAX)
}

// ---------- saved searches ----------

export const MAX_SAVED_NAME = 40

/** A saved-search name: trimmed, single spaces, at most 40 characters. Empty when nothing is left. */
export function savedName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, MAX_SAVED_NAME)
}

/** Save `query` under `name`: an existing search of the same name (any case) is replaced in place. Null when the name or query is empty or the list is full. */
export function saveSearch(list: readonly SavedSearch[], name: string, query: string): SavedSearch[] | null {
  const n = savedName(name)
  const q = query.trim()
  if (!n || !q) return null
  const i = list.findIndex((s) => s.name.toLowerCase() === n.toLowerCase())
  if (i >= 0) return list.map((s, j) => (j === i ? { name: n, query: q } : s))
  if (list.length >= MAX_SAVED_SEARCHES) return null
  return [...list, { name: n, query: q }]
}

/** Remove the search with this name (any case). Null when there is none. */
export function unsaveSearch(list: readonly SavedSearch[], name: string): SavedSearch[] | null {
  const n = savedName(name).toLowerCase()
  const next = list.filter((s) => s.name.toLowerCase() !== n)
  return next.length === list.length ? null : next
}

/** The saved search with this name (any case), else one whose name starts with it. */
export function findSaved(list: readonly SavedSearch[], name: string): SavedSearch | null {
  const n = savedName(name).toLowerCase()
  if (!n) return null
  return list.find((s) => s.name.toLowerCase() === n) ?? list.find((s) => s.name.toLowerCase().startsWith(n)) ?? null
}
