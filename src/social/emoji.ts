// Emoji shortcodes for the Station Room: conversion, autocomplete ranking, grouping, rendering helpers. Pure, no dependency.
import { EMOJI_GROUPS } from './emojiData'

export interface EmojiEntry {
  name: string
  char: string
  group: string
}

/** Every shortcode (aliases included) in picker order, and the same by name. */
export const EMOJI_LIST: readonly EmojiEntry[] = EMOJI_GROUPS.flatMap(([group, entries]) =>
  entries.split(',').flatMap((e) => {
    const i = e.lastIndexOf(' ')
    const char = e.slice(i + 1)
    return e
      .slice(0, i)
      .split('|')
      .map((name) => ({ name, char, group }))
  }),
)
const BY_NAME = new Map(EMOJI_LIST.map((e) => [e.name, e.char]))
export const GROUP_NAMES: readonly string[] = EMOJI_GROUPS.map(([g]) => g)

export const MAX_SUGGESTIONS = 6
export const MIN_QUERY = 2

/** The emoji for a shortcode name (without colons), or undefined. */
export function lookupEmoji(name: string): string | undefined {
  return BY_NAME.get(name.toLowerCase())
}

const NAME = '[a-z0-9_+-]'
// An opening colon right after a letter or digit is not a shortcode ("12:30:45", "http://x:80:").
const COMPLETE = new RegExp(`(?<![A-Za-z0-9]):(${NAME}+):`, 'gi')
const COMPLETE_AT_END = new RegExp(`(?<![A-Za-z0-9]):(${NAME}+):$`, 'i')
const PARTIAL_AT_END = new RegExp(`(?<![A-Za-z0-9]):(${NAME}{${MIN_QUERY},})$`, 'i')

/** Replace every complete, known `:name:` with its emoji. Partial and unknown codes stay as typed. */
export function convertShortcodes(text: string): string {
  return text.replace(COMPLETE, (m, name: string) => lookupEmoji(name) ?? m)
}

/** Live conversion while typing: when the text before the caret ends in a complete known `:name:`, swap it. Null when nothing changes. */
export function convertAtCaret(text: string, caret: number): { text: string; caret: number } | null {
  const before = text.slice(0, caret)
  const m = COMPLETE_AT_END.exec(before)
  const char = m && lookupEmoji(m[1]!)
  if (!m || !char) return null
  const head = before.slice(0, m.index) + char
  return { text: head + text.slice(caret), caret: head.length }
}

/** The shortcode being typed before the caret (`:` plus 2 or more name characters), for autocomplete. */
export function shortcodeQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const m = PARTIAL_AT_END.exec(before)
  return m ? { start: m.index, query: m[1]!.toLowerCase() } : null
}

/**
 * Rank names for a typed prefix: exact, then prefix (shorter names first), then a match at a word start after `_`, then anywhere.
 * Ties keep the curated order. Up to `limit` results, one per emoji (an alias does not repeat the same emoji).
 */
export function suggest(query: string, limit = MAX_SUGGESTIONS): EmojiEntry[] {
  const q = query.toLowerCase().replace(/^:/, '')
  if (!q) return []
  const scored: Array<{ e: EmojiEntry; rank: number; i: number }> = []
  EMOJI_LIST.forEach((e, i) => {
    const at = e.name.indexOf(q)
    if (at < 0) return
    const rank = e.name === q ? 0 : at === 0 ? 1 : e.name[at - 1] === '_' ? 2 : 3
    scored.push({ e, rank, i })
  })
  scored.sort((a, b) => a.rank - b.rank || (a.rank === 1 ? a.e.name.length - b.e.name.length : 0) || a.i - b.i)
  const seen = new Set<string>()
  const out: EmojiEntry[] = []
  for (const { e } of scored) {
    if (seen.has(e.char)) continue
    seen.add(e.char)
    out.push(e)
    if (out.length >= limit) break
  }
  return out
}

/** One entry per emoji (its first name), in curated order. */
const UNIQUE: readonly EmojiEntry[] = (() => {
  const seen = new Set<string>()
  return EMOJI_LIST.filter((e) => (seen.has(e.char) ? false : (seen.add(e.char), true)))
})()

/** Picker content: the group's emoji, or with a filter the emoji of every group whose name contains the text (prefix matches first). */
export function pickerItems(group: string, filter: string): EmojiEntry[] {
  const f = filter.trim().toLowerCase().replace(/^:/, '')
  if (!f) return UNIQUE.filter((e) => e.group === group)
  const seen = new Set<string>()
  return EMOJI_LIST.filter((e) => e.name.includes(f))
    .sort((a, b) => Number(!a.name.startsWith(f)) - Number(!b.name.startsWith(f)))
    .filter((e) => (seen.has(e.char) ? false : (seen.add(e.char), true)))
}

/** Insert `text` at the selection of `value`; returns the new value and caret. */
export function insertAt(value: string, start: number, end: number, text: string): { value: string; caret: number } {
  const s = Math.max(0, Math.min(start, value.length))
  const e = Math.max(s, Math.min(end, value.length))
  return { value: value.slice(0, s) + text + value.slice(e), caret: s + text.length }
}

// ---------- characters ----------

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

/** Grapheme clusters: a flag, a skin-toned hand or a family emoji is one character. Falls back to code points. */
export function graphemes(s: string): string[] {
  return segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : [...s]
}

export function graphemeLength(s: string): number {
  if (!segmenter) return [...s].length
  let n = 0
  for (const _ of segmenter.segment(s)) n++
  return n
}

const EMOJI_SEQ = String.raw`\p{Extended_Pictographic}(?:️|[\u{1F3FB}-\u{1F3FF}]|‍\p{Extended_Pictographic})*|\p{Regional_Indicator}{2}|[#*0-9]️?⃣`
const EMOJI_RE = new RegExp(`(${EMOJI_SEQ})`, 'gu')
const ONLY_EMOJI = new RegExp(`^(?:${EMOJI_SEQ})$`, 'u')

/** Split into plain and emoji runs, so emoji can be drawn at the text's line height. */
export function splitEmoji(text: string): Array<{ text: string; emoji: boolean }> {
  return text
    .split(EMOJI_RE)
    .map((t, i) => ({ text: t, emoji: i % 2 === 1 }))
    .filter((p) => p.text !== '')
}

/** 1..3 when the message is only that many emoji (spaces aside), else 0: those may be drawn one size larger. */
export function emojiOnlyCount(text: string): number {
  const parts = graphemes(text.replace(/\s+/g, ''))
  if (parts.length < 1 || parts.length > 3) return 0
  return parts.every((g) => ONLY_EMOJI.test(g)) ? parts.length : 0
}
