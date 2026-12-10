import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { decodePlaces } from '../discover/geobin'
import { buildPlaceIndex, findPlace, normalizeName, parseLatLon, type PlaceIndex } from './places'

let index: PlaceIndex
beforeAll(() => {
  const bytes = readFileSync(resolve(process.cwd(), 'public/data/places.bin'))
  index = buildPlaceIndex(decodePlaces(new Uint8Array(bytes)))
})

describe('place lookup (public/data/places.bin)', () => {
  it('resolves Makhachkala near 42.98, 47.50', () => {
    const p = findPlace(index, 'Makhachkala')!
    expect(p).toBeTruthy()
    expect(p.lat).toBeCloseTo(42.98, 1)
    expect(p.lon).toBeCloseTo(47.5, 1)
    expect(p.country).toBe('Russia')
  })

  it('is case and accent insensitive', () => {
    expect(findPlace(index, 'MAKHACHKALA')?.name).toBe('Makhachkala')
    const sp = findPlace(index, 'sao paulo')!
    expect(sp.name).toMatch(/S.o Paulo/)
    expect(findPlace(index, 'São Paulo')).toBe(sp)
    expect(findPlace(index, 'zurich')).toBe(findPlace(index, 'Zürich'))
  })

  it('prefers the larger population when names repeat', () => {
    const paris = findPlace(index, 'Paris')!
    expect(paris.country).toBe('France')
    const parisTx = findPlace(index, 'Paris, United States of America')
    if (parisTx) expect(parisTx.country).toContain('United States')
    const london = findPlace(index, 'London')!
    expect(london.country).toBe('United Kingdom')
  })

  it('accepts a country after the name', () => {
    const a = findPlace(index, 'Paris France')!
    expect(a.country).toBe('France')
  })

  it('returns null for nonsense', () => {
    expect(findPlace(index, 'qzxwvv nowhere')).toBeNull()
    expect(findPlace(index, '   ')).toBeNull()
  })
})

describe('helpers', () => {
  it('normalises names', () => {
    expect(normalizeName('  São  Paulo ')).toBe('sao paulo')
    expect(normalizeName("Ho Chi Minh-City")).toBe('ho chi minh city')
  })
  it('parses lat,lon', () => {
    expect(parseLatLon('42.98,47.5')).toEqual({ lat: 42.98, lon: 47.5 })
    expect(parseLatLon('-10 20')).toEqual({ lat: -10, lon: 20 })
    expect(parseLatLon('91,0')).toBeNull()
    expect(parseLatLon('oslo')).toBeNull()
  })
})
