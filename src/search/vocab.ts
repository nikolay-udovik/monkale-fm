// The autocomplete vocabulary (tags, countries, languages, codecs) from Radio Browser. Fetched once, lazily (the
// first time the query input gets focus), through the API client and the chosen server; cached for 24 h. Spec §26.
import { signal } from '@preact/signals'
import { listCodecs, listCountries, listLanguages, listTags } from '../api'
import { readJSON, writeJSON } from '../core/persist'
import { log } from '../core/log'
import { EMPTY_VOCAB, packVocab, unpackVocab, type Vocab } from './suggest'

export const VOCAB_KEY = 'mr:v1:vocab'
/** The fetched vocabulary (empty until the first fetch, or the cache, answers). */
export const vocab = signal<Vocab>(EMPTY_VOCAB)

let started: Promise<void> | null = null

const LANG_CAP = 300

/** Load the vocabulary: the 24 h cache when it is fresh, else the four endpoints. Runs once per page load. */
export function ensureVocab(now: () => number = Date.now): Promise<void> {
  started ??= (async () => {
    const cached = unpackVocab(readJSON<unknown>(VOCAB_KEY, null), now())
    if (cached && cached.tags.length > 0) {
      vocab.value = cached
      return
    }
    const [tags, countries, languages, codecs] = await Promise.allSettled([listTags(500), listCountries(), listLanguages(), listCodecs()])
    const next: Vocab = {
      tags: tags.status === 'fulfilled' ? tags.value.map((t) => ({ value: t.name, label: t.name, count: t.count })) : [],
      countries: countries.status === 'fulfilled' ? countries.value.map((c) => ({ value: c.code, label: c.name, count: c.count })) : [],
      languages: languages.status === 'fulfilled' ? languages.value.slice(0, LANG_CAP).map((l) => ({ value: l.name, label: l.name, count: l.count })) : [],
      codecs: codecs.status === 'fulfilled' ? codecs.value.map((c) => ({ value: c.name, label: c.name, count: c.count })) : [],
    }
    const got = next.tags.length + next.countries.length + next.languages.length + next.codecs.length
    if (got === 0) {
      started = null // offline: try again on the next focus
      log('search', 'autocomplete vocabulary unavailable', 'warn')
      return
    }
    vocab.value = next
    // A partial answer is shown but not cached, so the missing lists are fetched again next time.
    if (tags.status === 'fulfilled' && countries.status === 'fulfilled' && languages.status === 'fulfilled' && codecs.status === 'fulfilled') {
      writeJSON(VOCAB_KEY, packVocab(next, now()))
    }
  })()
  return started
}

/** Test hook: forget that the vocabulary was loaded. */
export function resetVocab(): void {
  started = null
  vocab.value = EMPTY_VOCAB
}
