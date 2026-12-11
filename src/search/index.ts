// Query language, client-side filter/sort, Facets. Owner: search agent. Spec §4.
export {
  parseQuery,
  formatQuery,
  emptyQuery,
  tokenize,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  SORT_KEYS,
  defaultDir,
  DEFAULT_RADIUS_KM,
  MAX_RADIUS_KM,
} from './query'
export type { GeoQuery, NearSpec } from './query'
export { haversineKm, mapTarget, flyMapTo } from './geo'
export type { LatLon, MapTarget } from './geo'
export { findPlace, loadPlaces, normalizeName, parseLatLon, resolvePlace, buildPlaceIndex, placesIfLoaded, PLACES_URL } from './places'
export type { Place, PlaceIndex } from './places'
export { filterAndSort, sortStations, compileFilter } from './filter'
export { runSearch, refreshSearch, clearSearchCache, loadMore, canLoadMore, loadingMore, CACHE_TTL_MS } from './run'
export { planRequests, isNarrowing } from './plan'
export { computeFacets, applyFacet, BITRATE_BUCKETS, FACET_CAP } from './facets'
export {
  suggest,
  applySuggestion,
  tokenRanges,
  tokenAt,
  chipsOf,
  removeToken,
  removeLastChip,
  pushHistory,
  stepHistory,
  cleanHistory,
  saveSearch,
  unsaveSearch,
  findSaved,
  savedName,
  rankEntries,
  matchRank,
  fmtCount,
  findFilters,
  BITRATE_PRESETS,
  EMPTY_VOCAB,
  HISTORY_MAX,
  VOCAB_TTL_MS,
} from './suggest'
export type { Vocab, VocabEntry, Suggestion, Chip, ChipKind, TokenRange, FoundFilter } from './suggest'
export { vocab, ensureVocab, resetVocab, VOCAB_KEY } from './vocab'
export { fuzzyRank, fuzzyRequests, candidateTerms, damerauLevenshtein, scoreName, parseFuzzy, STOP_WORDS, FUZZY_MAX_REQUESTS, FUZZY_LIMIT } from './fuzzy'
