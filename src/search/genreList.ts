// The TAGS of the filter column: our own list, not Radio Browser's most used tags (user, 2026-12-19: those were places like
// "usa" and "south-america" and words like "music", and jazz was not even in sight). Music first, from the big genres to the
// niches, then the decades, then what is not music. Each is one genre (genres.ts merges its spellings), and its count is the
// directory's. Any other tag is still a search away: type it in the search box. Pure data.

export const GENRE_LIST: readonly string[] = [
  // music
  'pop',
  'rock',
  'jazz',
  'classical',
  'electronic',
  'dance',
  'house',
  'techno',
  'trance',
  'drum and bass',
  'ambient',
  'chillout',
  'lounge',
  'lofi',
  'hip hop',
  'rnb',
  'soul',
  'funk',
  'disco',
  'blues',
  'reggae',
  'latin',
  'salsa',
  'country',
  'folk',
  'metal',
  'punk',
  'indie',
  'alternative',
  'classic rock',
  'world',
  'soundtrack',
  'christian',
  // decades
  'oldies',
  '60s',
  '70s',
  '80s',
  '90s',
  '2000s',
  // not music
  'news',
  'talk',
  'sports',
  'comedy',
  'kids',
]
