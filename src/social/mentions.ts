// Mentions in a Station Room (user, 2026-12-24): `@name` names a Listener. Names may hold spaces, so a mention is `@` and the
// whole name, compared without case; the dim `#4abf` tag may follow. Typing `@` in the input suggests the people in the Room.
// Pure helpers: no signals, no DOM.

/** The characters a name may end before: anything that is not a letter or a digit (space, punctuation, `#tag`, the end). */
const AFTER_NAME = /^(?:$|[^\p{L}\p{N}])/u

/** Does `text` mention `name` (`@name`, any case, not followed by more letters)? An empty name is never mentioned. */
export function mentions(text: string, name: string): boolean {
  const n = name.trim().toLowerCase()
  if (!n) return false
  const t = text.toLowerCase()
  let i = t.indexOf(`@${n}`)
  while (i >= 0) {
    const before = i === 0 ? '' : t[i - 1]!
    if ((before === '' || !/[\p{L}\p{N}]/u.test(before)) && AFTER_NAME.test(t.slice(i + 1 + n.length))) return true
    i = t.indexOf(`@${n}`, i + 1)
  }
  return false
}

/** A name being typed at the caret: `@` at the start or after a space, then up to 24 characters without `@`. Null otherwise. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const head = text.slice(0, caret)
  const at = head.lastIndexOf('@')
  if (at < 0 || (at > 0 && !/\s/.test(head[at - 1]!))) return null
  const query = head.slice(at + 1)
  if (query.length > 24 || /[@\n]/.test(query) || /\s{2}/.test(query)) return null
  return { start: at, query }
}

/** The names that start with `query` (any case), each once, in the order given, at most `limit`. `exclude` (you) is left out. */
export function suggestNames(names: readonly string[], query: string, exclude = '', limit = 6): string[] {
  const q = query.toLowerCase()
  const ex = exclude.trim().toLowerCase()
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of names) {
    const n = raw.trim()
    const k = n.toLowerCase()
    if (!n || k === ex || seen.has(k) || !k.startsWith(q)) continue
    seen.add(k)
    out.push(n)
    if (out.length >= limit) break
  }
  return out
}
