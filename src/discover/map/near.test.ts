import { describe, expect, it, vi } from 'vitest'
import type { Station } from '../../core/types'
import { NEAR_CAP_KM, NEAR_LIMIT, createNearFetcher, nearKey, nearRadiusKm, nearRequestFor } from './near'
import { zoomForRadius } from './proj'

const W = 840
const H = 700
const st = (uuid: string): Station => ({ uuid, name: uuid, url: 'https://x', tags: [], geo: { lat: 1, lon: 1 } })

describe('near key and radius', () => {
  it('rounds the radius up to a bucket and caps at 500 km', () => {
    expect(nearRadiusKm(3)).toBe(5)
    expect(nearRadiusKm(60)).toBe(80)
    expect(nearRadiusKm(5000)).toBe(NEAR_CAP_KM)
  })
  it('gives nearby centres the same key, far ones another', () => {
    const a = nearKey(42.98, 47.5, 100)
    expect(nearKey(42.981, 47.502, 100)).toBe(a)
    expect(nearKey(44.5, 47.5, 100)).not.toBe(a)
    expect(nearKey(42.98, 47.5, 250)).not.toBe(a)
  })
  it('asks only from zoom 4', () => {
    expect(nearRequestFor({ zoom: 3.9, lat: 43, lon: 47 }, W, H)).toBeNull()
    const r = nearRequestFor({ zoom: 4, lat: 43, lon: 47 }, W, H)!
    expect(r.radiusKm).toBe(NEAR_CAP_KM)
    const city = nearRequestFor({ zoom: zoomForRadius(100, 43, W, H), lat: 43, lon: 47 }, W, H)!
    expect(city.radiusKm).toBeLessThanOrEqual(150)
    expect(city.key).toBe(`${city.lat.toFixed(3)},${city.lon.toFixed(3)},${city.radiusKm}`)
  })
})

describe('near fetcher', () => {
  const view = { zoom: 64, lat: 42.98, lon: 47.5 }

  it('debounces, caches by key and does not refetch', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn(async () => [st('a')])
    const seen: number[] = []
    const f = createNearFetcher({ fetch, onChange: (all) => seen.push(all.length), debounceMs: 400 })
    f.request(view, W, H)
    f.request({ ...view, lon: 47.501 }, W, H)
    await vi.advanceTimersByTimeAsync(399)
    expect(fetch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2)
    expect(fetch).toHaveBeenCalledTimes(1)
    const call = fetch.mock.calls[0] as unknown as [number, number, number, number]
    expect(call[3]).toBe(NEAR_LIMIT)
    f.request(view, W, H)
    await vi.advanceTimersByTimeAsync(500)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(f.cacheSize()).toBe(1)
    expect(seen.at(-1)).toBe(1)
    vi.useRealTimers()
  })

  it('aborts the in-flight request when the view moves on', async () => {
    vi.useFakeTimers()
    const signals: AbortSignal[] = []
    const fetch = vi.fn((_a: number, _b: number, _c: number, _d: number, signal?: AbortSignal) => {
      signals.push(signal!)
      return new Promise<Station[]>(() => undefined)
    })
    const f = createNearFetcher({ fetch, onChange: () => undefined, debounceMs: 10 })
    f.request(view, W, H)
    await vi.advanceTimersByTimeAsync(20)
    f.request({ ...view, lat: 10, lon: 10 }, W, H)
    await vi.advanceTimersByTimeAsync(20)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(signals[0]!.aborted).toBe(true)
    expect(signals[1]!.aborted).toBe(false)
    f.request({ zoom: 2, lat: 0, lon: 0 }, W, H)
    expect(signals[1]!.aborted).toBe(true)
    vi.useRealTimers()
  })

  it('remembers a failure for a while instead of hammering the API', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn(async () => {
      throw new Error('boom')
    })
    const status: string[] = []
    const f = createNearFetcher({ fetch, onChange: (_a, s) => status.push(s), debounceMs: 10 })
    f.request(view, W, H)
    await vi.advanceTimersByTimeAsync(20)
    f.request(view, W, H)
    await vi.advanceTimersByTimeAsync(20)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(status.at(-1)).toBe('error')
    vi.useRealTimers()
  })
})
