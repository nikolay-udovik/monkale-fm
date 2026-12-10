import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, activeTab, settings } from '../core/store'
import { discoverRegion, discoverView, setDiscoverView, setRegion } from '../discover/map/state'
import { dispatchKey, resolveGlobal } from './keymap'

const M = { key: 'm', ctrl: false, shift: false, alt: false, meta: false, count: 1 }

afterEach(() => {
  activeTab.value = 'library'
  setDiscoverView('search')
  settings.value = { ...settings.value, socialEnabled: DEFAULT_SETTINGS.socialEnabled }
  setRegion('list')
})

describe('m jumps to the map and back (spec §29)', () => {
  it('is bound, and mute moved to M', () => {
    expect(resolveGlobal({ key: 'm', ctrl: false, shift: false, alt: false, meta: false })).toBe('map.focus')
    expect(resolveGlobal({ key: 'M', ctrl: false, shift: true, alt: false, meta: false })).toBe('mute')
  })

  it('M mutes and unmutes, and does not touch the map', () => {
    settings.value = { ...DEFAULT_SETTINGS, muted: false }
    activeTab.value = 'library'
    expect(dispatchKey({ key: 'M', ctrl: false, shift: true, alt: false, meta: false, count: 1 })).toBe(true)
    expect(settings.value.muted).toBe(true)
    expect(activeTab.value).toBe('library')
    dispatchKey({ key: 'M', ctrl: false, shift: true, alt: false, meta: false, count: 1 })
    expect(settings.value.muted).toBe(false)
  })

  it('from another page: Discover with the map focused; again: back to that page', () => {
    activeTab.value = 'station'
    expect(dispatchKey(M)).toBe(true)
    expect(activeTab.value).toBe('discover')
    expect(discoverRegion.value).toBe('map')
    dispatchKey(M)
    expect(activeTab.value).toBe('station')
    expect(discoverRegion.value).toBe('list')
  })

  it('from Discover: back to the pane it came from', () => {
    activeTab.value = 'discover'
    setRegion('filters')
    dispatchKey(M)
    expect(discoverRegion.value).toBe('map')
    dispatchKey(M)
    expect(activeTab.value).toBe('discover')
    expect(discoverRegion.value).toBe('filters')
  })

  it('works in the Live view too', () => {
    settings.value = { ...settings.value, socialEnabled: true } // Live exists only with Social mode on
    activeTab.value = 'discover'
    setDiscoverView('live')
    setRegion('list')
    dispatchKey(M)
    expect(discoverView.value).toBe('live')
    expect(discoverRegion.value).toBe('map')
    dispatchKey(M)
    expect(discoverRegion.value).toBe('list')
    expect(discoverView.value).toBe('live')
  })

  it('a map already focused with no earlier place returns to the list', () => {
    activeTab.value = 'discover'
    setRegion('map')
    dispatchKey(M)
    expect(discoverRegion.value).toBe('list')
  })
})

describe('s focuses the STATIONS list (spec §29, revised)', () => {
  const S = { key: 's', ctrl: false, shift: false, alt: false, meta: false, count: 1 }

  it('is bound to the list; stop moved to S', () => {
    expect(resolveGlobal({ key: 's', ctrl: false, shift: false, alt: false, meta: false })).toBe('list.focus')
    expect(resolveGlobal({ key: 'S', ctrl: false, shift: true, alt: false, meta: false })).toBe('stop')
  })

  it('on Discover: from the map, the filter column or the chat, the list gets the keys, in Search and in Live', () => {
    activeTab.value = 'discover'
    for (const from of ['map', 'filters', 'chat'] as const) {
      setRegion(from)
      expect(dispatchKey(S), from).toBe(true)
      expect(activeTab.value).toBe('discover')
      expect(discoverRegion.value, from).toBe('list')
    }
    settings.value = { ...settings.value, socialEnabled: true } // Live exists only with Social mode on
    setDiscoverView('live')
    setRegion('map')
    dispatchKey(S)
    expect(discoverRegion.value).toBe('list')
    expect(discoverView.value).toBe('live')
  })

  it('on Library it is accepted and stays on Library (the list is the page); from another page it jumps to the Discover list', () => {
    activeTab.value = 'library'
    expect(dispatchKey(S)).toBe(true)
    expect(activeTab.value).toBe('library')
    activeTab.value = 'station'
    expect(dispatchKey(S)).toBe(true)
    expect(activeTab.value).toBe('discover')
    expect(discoverRegion.value).toBe('list')
  })
})
