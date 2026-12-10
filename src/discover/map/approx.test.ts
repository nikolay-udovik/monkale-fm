// A Station with a country but no coordinates is drawn at its country's capital, marked approximate (spec §29).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Station } from '../../core/types'
import { decodePlaces } from '../geobin'
import { APPROX_TAIL, approxFor, buildCountryAnchors, countryKey, stationPoint, type ApproxPoint } from './approx'
import { THEMES } from '../../ui/themes'
import { type DrawArgs, type Layers, draw } from './render'

let anchors: Map<string, ApproxPoint>
beforeAll(() => {
  const bytes = readFileSync(resolve(process.cwd(), 'public/data/places.bin'))
  anchors = buildCountryAnchors(decodePlaces(new Uint8Array(bytes)))
})

describe('approximate point for a country', () => {
  it('Pinguin Blues: NL with no geo lands on Amsterdam, named "Netherlands"', () => {
    const at = stationPoint(anchors, { countrycode: 'NL', country: 'The Netherlands' })!
    expect(at.approx).toBe(true)
    expect(at.country).toBe('Netherlands')
    expect(at.lat).toBeCloseTo(52.35, 1)
    expect(at.lon).toBeCloseTo(4.91, 1)
  })

  it('works from the country code alone and from the country name alone', () => {
    expect(approxFor(anchors, { countrycode: 'NL' })?.country).toBe('Netherlands')
    expect(approxFor(anchors, { country: 'The Netherlands' })?.country).toBe('Netherlands')
    expect(approxFor(anchors, { countrycode: 'us' })?.country).toBe('United States of America')
    expect(approxFor(anchors, { countrycode: 'CD' })?.country).toBe('Congo (Kinshasa)')
  })

  it('no country: nothing to fall back to', () => {
    expect(stationPoint(anchors, {})).toBeNull()
    expect(stationPoint(anchors, { countrycode: '', country: '  ' })).toBeNull()
    expect(stationPoint(anchors, { countrycode: 'ZZ' })).toBeNull()
  })

  it('exact coordinates always win, and are not flagged approximate', () => {
    const at = stationPoint(anchors, { geo: { lat: 51.92, lon: 4.48 }, countrycode: 'NL', country: 'The Netherlands' })!
    expect(at).toEqual({ lat: 51.92, lon: 4.48, approx: false })
  })

  it('no places loaded yet: no approximate point (the caller says `location unknown`)', () => {
    expect(stationPoint(null, { countrycode: 'NL' })).toBeNull()
  })

  it('the anchor is the flagged capital; without one, the most populous place', () => {
    const a = buildCountryAnchors([
      { name: 'Big', lat: 1, lon: 1, pop: 9e6, country: 'Aland', capital: false },
      { name: 'Cap', lat: 2, lon: 2, pop: 1e4, country: 'Aland', capital: true },
      { name: 'Huge', lat: 3, lon: 3, pop: 8e6, country: 'Bland', capital: false },
      { name: 'Small', lat: 4, lon: 4, pop: 1e3, country: 'Bland', capital: false },
    ])
    expect(a.get('aland')).toMatchObject({ lat: 2, lon: 2 })
    expect(a.get('bland')).toMatchObject({ lat: 3, lon: 3 })
  })

  it('names match across spellings', () => {
    expect(countryKey('The Netherlands')).toBe('netherlands')
    expect(countryKey('Côte d’Ivoire')).toBe(countryKey('Ivory Coast'))
    expect(countryKey('St. Lucia')).toBe(countryKey('Saint Lucia'))
    expect(countryKey('Bosnia & Herzegovina')).toBe(countryKey('Bosnia and Herzegovina'))
  })

  it('covers every country code the browser names that the places hold (sovereign states)', () => {
    const missing = ['DE', 'FR', 'GB', 'US', 'RU', 'TR', 'CZ', 'KR', 'KP', 'IR', 'VN', 'MM', 'CI', 'BA', 'TT', 'HK', 'MO', 'TL', 'VA', 'FM', 'CV', 'SZ', 'MK', 'PS', 'JP', 'BR', 'IN', 'AU', 'ZA'].filter((c) => !approxFor(anchors, { countrycode: c }))
    expect(missing).toEqual([])
  })
})

describe('the map draws an approximate Station', () => {
  const pinguin: Station = { uuid: '074f6537-b3c4-11e9-acb2-52543be04c81', name: 'Pinguin Blues', url: 'https://x/', tags: [], country: 'The Netherlands', countrycode: 'NL' }
  const approx = new Map([[pinguin.uuid, { lat: 52.35, lon: 4.91, country: 'Netherlands' }]])
  function run(layers: Partial<Layers>) {
    const calls: { fn: string; args: unknown[] }[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
      get(_t, key: string) {
        if (key === 'measureText') return (s: string) => ({ width: s.length * 8 })
        if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(0) })
        return (...args: unknown[]) => void calls.push({ fn: key, args })
      },
      set: () => true,
    }) as unknown as CanvasRenderingContext2D
    const args: DrawArgs = {
      ctx,
      w: 800,
      h: 600,
      dpr: 1,
      view: { zoom: 8, lat: 52.35, lon: 4.91 },
      pal: THEMES.magenta,
      sun: { lat: 23, lon: 28 },
      paths: null,
      places: null,
      layers: { results: [], near: [], favorites: [], playing: null, listeners: [], selected: null, hover: null, ...layers },
    }
    const hits = draw(args)
    return { hits, text: calls.filter((c) => c.fn === 'fillText').map((c) => String(c.args[0])) }
  }

  it('the selected label reads `Pinguin Blues · Netherlands` with a muted `approx.` tail, and a hollow marker', () => {
    const f = run({ selected: pinguin, approx, live: { you: false } })
    expect(f.hits.some((h) => h.st.uuid === pinguin.uuid)).toBe(true)
    expect(f.text).toContain('▸ Pinguin Blues · Netherlands')
    expect(f.text).toContain(APPROX_TAIL)
    expect(f.text).toContain('○')
    expect(`${f.text.find((t) => t.startsWith('▸ '))}${APPROX_TAIL}`).toBe('▸ Pinguin Blues · Netherlands · approx.')
  })

  it('a Listener on it is a hollow ◇, not ◆', () => {
    const f = run({ listeners: [{ station: pinguin, count: 2 }], approx })
    expect(f.text).toContain('◇')
    expect(f.text).not.toContain('◆')
  })

  it('without an approximate point nothing is drawn; an exact one keeps ◆ and no tail', () => {
    expect(run({ listeners: [{ station: pinguin, count: 1 }] }).hits).toEqual([])
    const exact = { ...pinguin, geo: { lat: 52.1, lon: 4.3 } }
    const f = run({ listeners: [{ station: exact, count: 1 }], approx })
    expect(f.text).toContain('◆')
    expect(f.text).not.toContain('◇')
    const sel = run({ selected: exact, approx })
    expect(sel.text).toContain('●')
    expect(sel.text.join('')).not.toContain('approx.')
  })
})
