import { beforeEach, describe, expect, it, vi } from 'vitest'
import { lastQuery, savedSearches, status } from '../core/store'

const runSearch = vi.hoisted(() => vi.fn(async (_q: string) => {}))
vi.mock('../search', async (orig) => ({ ...(await orig<object>()), runSearch }))
vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

import { executeCommand, completeLine } from '../ui/commands'
import { queryHistory, runSavedSearch, saveCurrentSearch, unsaveNamedSearch } from './searches'

beforeEach(() => {
  localStorage.clear()
  runSearch.mockClear()
  savedSearches.value = []
  queryHistory.value = []
  lastQuery.value = '#jazz cc:DE'
})

describe('saved searches', () => {
  it(':save <name> keeps the query that is showing, in core state', async () => {
    await executeCommand('save german jazz')
    expect(savedSearches.value).toEqual([{ name: 'german jazz', query: '#jazz cc:DE' }])
    expect(status.value?.text).toContain('saved "german jazz"')
  })

  it(':save again under the same name replaces it', async () => {
    saveCurrentSearch('gj')
    lastQuery.value = '#jazz cc:AT'
    saveCurrentSearch('GJ')
    expect(savedSearches.value).toEqual([{ name: 'GJ', query: '#jazz cc:AT' }])
  })

  it(':save needs a name and a query', async () => {
    await executeCommand('save')
    expect(savedSearches.value).toEqual([])
    expect(status.value?.level).toBe('error')
    lastQuery.value = ''
    await executeCommand('save x')
    expect(savedSearches.value).toEqual([])
    expect(status.value?.text).toContain('run a search first')
  })

  it(':saved lists them, :saved <name> runs one, :unsave removes one', async () => {
    saveCurrentSearch('gj')
    lastQuery.value = 'br>=256'
    saveCurrentSearch('hifi')
    await executeCommand('saved')
    expect(status.value?.text).toBe('saved: gj (#jazz cc:DE) · hifi (br>=256)')
    await executeCommand('saved hif')
    expect(runSearch).toHaveBeenCalledWith('br>=256')
    await executeCommand('unsave gj')
    expect(savedSearches.value.map((s) => s.name)).toEqual(['hifi'])
    await executeCommand('unsave nope')
    expect(status.value?.level).toBe('error')
  })

  it(':saved and :unsave complete the names', () => {
    saveCurrentSearch('gj')
    expect(completeLine('unsave g').line).toBe('unsave gj')
    expect(completeLine('saved ').candidates).toEqual(['gj'])
  })

  it('runSavedSearch reports an unknown name', async () => {
    await runSavedSearch('zzz')
    expect(runSearch).not.toHaveBeenCalled()
    expect(status.value?.level).toBe('warn')
  })

  it('unsaveNamedSearch throws for an unknown name', () => {
    expect(() => unsaveNamedSearch('nope')).toThrow(/no saved search/)
  })
})
