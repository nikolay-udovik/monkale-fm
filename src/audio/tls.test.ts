// https first in the apps (user, 2026-12-20): a quick check with a one-second head start, remembered per server.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HTTPS_HEAD_START_MS, chooseTls, orderByTls, rememberTls, resetTls, tlsPref } from './tls'

const H = 'stream.example:8000'
const HTTPS = ['https://stream.example:8000/live', 'https://stream.example/live']
/** fetch answers per URL: 'ok' (200), 'fail' (rejects), or a delay in ms before a 200. */
function serve(plan: Record<string, 'ok' | 'fail' | number>) {
  vi.stubGlobal(
    'fetch',
    vi.fn((u: string, init?: RequestInit) => {
      const p = plan[u] ?? 'fail'
      if (p === 'fail') return Promise.reject(new TypeError('Failed to fetch'))
      if (p === 'ok') return Promise.resolve(new Response('', { status: 200 }))
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => resolve(new Response('', { status: 200 })), p)
        init?.signal?.addEventListener('abort', () => (clearTimeout(t), reject(new DOMException('aborted', 'AbortError'))))
      })
    }),
  )
}

beforeEach(() => resetTls())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('https first', () => {
  it('orders the candidates: https ones first, or the listed http one first', () => {
    const urls = ['http://stream.example:8000/live', ...HTTPS]
    expect(orderByTls(urls, 'https')).toEqual([...HTTPS, urls[0]])
    expect(orderByTls(urls, 'http')).toEqual(urls)
  })
  it('a server that answers https: https, and remembered', async () => {
    serve({ [HTTPS[0]!]: 'ok' })
    expect(await chooseTls(H, HTTPS, new AbortController().signal)).toBe('https')
    expect(tlsPref(H)).toBe('https')
  })
  it('a server that refuses https: http at once, and remembered', async () => {
    serve({})
    const t0 = Date.now()
    expect(await chooseTls(H, HTTPS, new AbortController().signal)).toBe('http')
    expect(Date.now() - t0).toBeLessThan(HTTPS_HEAD_START_MS)
    expect(tlsPref(H)).toBe('http')
  })
  it('a slow https: http after the one-second head start; the late answer is remembered for next time', async () => {
    vi.useFakeTimers()
    serve({ [HTTPS[0]!]: 2500 })
    const p = chooseTls(H, HTTPS, new AbortController().signal)
    await vi.advanceTimersByTimeAsync(HTTPS_HEAD_START_MS)
    expect(await p).toBe('http')
    expect(tlsPref(H)).toBeNull()
    await vi.advanceTimersByTimeAsync(2000)
    expect(tlsPref(H)).toBe('https')
  })
  it('what worked before decides, with no check at all', async () => {
    serve({})
    rememberTls(H, 'https')
    expect(await chooseTls(H, HTTPS, new AbortController().signal)).toBe('https')
    expect(fetch).not.toHaveBeenCalled()
  })
})
