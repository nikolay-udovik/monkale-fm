// The search bar's "in view · …" names what the map shows, with the real places (user, 2026-12-20: a continent said "Luxembourg").
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodePlaces } from '../geobin'
import { CONTINENT } from './continents'
import { viewName } from './viewName'

const places = decodePlaces(new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/places.bin'))))
const W = 800
const H = 600

describe('viewName', () => {
  it('every country the places name has a continent', () => {
    for (const p of places) if (p.country) expect(CONTINENT[p.country], p.country).toBeTruthy()
  })
  it('a whole continent: its name, not the country nearest the centre', () => {
    expect(viewName(places, { zoom: 6, lat: 50, lon: 12 }, W, H)).toBe('Europe')
    expect(viewName(places, { zoom: 4, lat: 2, lon: 20 }, W, H)).toBe('Africa')
  })
  it('two continents about equally: both, the bigger share first', () => {
    expect(viewName(places, { zoom: 3, lat: 25, lon: 25 }, W, H)).toMatch(/^(Europe|Africa|Asia) · (Europe|Africa|Asia)$/)
  })
  it('a country view: the country nearest the centre (Cyprus stays Cyprus with its neighbours around)', () => {
    expect(viewName(places, { zoom: 30, lat: 52, lon: 19.5 }, W, H)).toBe('Poland')
    expect(viewName(places, { zoom: 16, lat: 35.0, lon: 33.2 }, W, H)).toBe('Cyprus')
  })
  it('close in: the city and its country', () => {
    expect(viewName(places, { zoom: 124, lat: 55.75, lon: 37.61 }, W, H)).toBe('Moscow, Russia')
  })
  it('no places loaded: nothing', () => {
    expect(viewName(null, { zoom: 4, lat: 50, lon: 10 }, W, H)).toBeNull()
  })
})
