import { describe, expect, it } from 'vitest'
import { parseQuery } from '../search'
import { activeFacet, nextRegion } from './logic'

describe('focus cycle', () => {
  it('browsing: query, list, map and wraps', () => {
    expect(nextRegion('query', false)).toBe('list')
    expect(nextRegion('list', false)).toBe('map')
    expect(nextRegion('map', false)).toBe('query')
    expect(nextRegion('query', true)).toBe('map')
  })
  it('searching: the filter column takes the map\'s place', () => {
    expect(nextRegion('list', false, false, true)).toBe('filters')
    expect(nextRegion('filters', false, false, true)).toBe('query')
    expect(nextRegion('query', true, false, true)).toBe('filters')
  })
  it('Live view: list, the small map, the chat (spec §29)', () => {
    expect(nextRegion('list', false, true)).toBe('map')
    expect(nextRegion('map', false, true)).toBe('chat')
    expect(nextRegion('chat', false, true)).toBe('list')
    expect(nextRegion('list', true, true)).toBe('chat')
    expect(nextRegion('chat', true, true)).toBe('map')
  })
})

describe('activeFacet', () => {
  it('reads the query for each kind', () => {
    const q = parseQuery('#jazz cc:DE codec:mp3 lang:german br:128-191')
    expect(activeFacet(q, 'tags', 'jazz')).toBe(true)
    expect(activeFacet(q, 'tags', 'rock')).toBe(false)
    expect(activeFacet(q, 'countries', 'DE')).toBe(true)
    expect(activeFacet(q, 'codecs', 'mp3')).toBe(true)
    expect(activeFacet(q, 'languages', 'german')).toBe(true)
    expect(activeFacet(q, 'bitrates', '128-191')).toBe(true)
    expect(activeFacet(q, 'bitrates', '256+')).toBe(false)
    expect(activeFacet(parseQuery('br>=256'), 'bitrates', '256+')).toBe(true)
    expect(activeFacet(parseQuery('br<=63'), 'bitrates', '<64')).toBe(true)
  })
})
