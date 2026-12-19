// Native language names, so a language is found by its own name too: "русский" finds russian, "deutsch" german,
// "українська" ukrainian. Radio Browser names languages in English; the browser knows every ISO 639-1 language's English
// and native name (Intl.DisplayNames), so the map is built from it once, with no word list of our own.

let map: Map<string, string> | null = null
/** Every language the browser names (lower case English): how a real language is told from a free-text value like "rock". */
const known = new Set<string>()

function build(): Map<string, string> {
  const out = new Map<string, string>()
  if (typeof Intl === 'undefined' || typeof Intl.DisplayNames !== 'function') return out
  const en = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' })
  const a = 'a'.charCodeAt(0)
  for (let i = 0; i < 26; i++) {
    for (let j = 0; j < 26; j++) {
      const code = String.fromCharCode(a + i, a + j)
      try {
        const name = en.of(code)
        if (!name) continue
        known.add(name.toLowerCase())
        const native = new Intl.DisplayNames([code], { type: 'language', fallback: 'none' }).of(code)
        if (native && native.toLowerCase() !== name.toLowerCase()) out.set(name.toLowerCase(), native.toLowerCase())
      } catch {
        /* not a language code */
      }
    }
  }
  return out
}

/**
 * A real language, by its English name ("russian", "english"); false for what stations typed into the field ("rock", 4 Stations).
 * True for anything when the browser cannot name languages (nothing to tell them apart by).
 */
export function isKnownLanguage(english: string): boolean {
  map ??= build()
  return known.size === 0 || known.has(english.trim().toLowerCase())
}

/** The language's name in itself ("russian" gives "русский"), or null when the browser does not know it or it is the same. */
export function nativeLanguageName(english: string): string | null {
  map ??= build()
  return map.get(english.trim().toLowerCase()) ?? null
}
