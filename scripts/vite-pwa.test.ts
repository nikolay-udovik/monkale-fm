import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { buildCsp, buildManifest, buildServiceWorker, injectCsp } from './vite-pwa'

describe('L2: CSP meta', () => {
  const html = '<!doctype html><html><head><meta charset="UTF-8" /><title>x</title><script type="module" crossorigin>console.log(1)</script></head><body><script src="./a.js"></script></body></html>'
  it('hashes the inline script (not the external one) and sits right after <meta charset>', () => {
    const out = injectCsp(html)
    const h = createHash('sha256').update('console.log(1)').digest('base64')
    expect(out).toContain(`'sha256-${h}'`)
    expect(out.indexOf('Content-Security-Policy')).toBeGreaterThan(out.indexOf('<meta charset'))
    expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf('<title>'))
    expect(out.match(/sha256-/g)).toHaveLength(1)
  })
  it('keeps what the app needs: blob workers and media, wss and https, https/data/blob images; closes the rest', () => {
    const csp = buildCsp(['abc='])
    expect(csp).toContain("worker-src 'self' blob:")
    expect(csp).toMatch(/media-src [^;]*https:[^;]*http:[^;]*blob:/)
    expect(csp).toMatch(/connect-src [^;]*https:[^;]*wss:/)
    expect(csp).not.toMatch(/connect-src [^;]*\bws:(?!\/\/(localhost|127\.0\.0\.1|\[::1\]))/)
    expect(csp).toMatch(/img-src [^;]*https:[^;]*data:[^;]*blob:/)
    expect(csp).toMatch(/img-src [^;]*https:[^;]*http:[^;]*data:/) // plain-http favicons must load
    expect(csp).not.toContain('[::1]')
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'none'")
    expect(csp).toContain("form-action 'none'")
    expect(csp).not.toContain("'unsafe-eval'")
    expect(csp).toMatch(/script-src 'self' 'sha256-abc='(;|$)/)
  })
})

describe('service worker: notificationclick', () => {
  type Handler = (e: unknown) => void
  const load = (wins: unknown[]) => {
    const handlers: Record<string, Handler> = {}
    const opened: string[] = []
    const self = {
      addEventListener: (t: string, f: Handler) => (handlers[t] = f),
      location: { origin: 'https://x.test' },
      clients: { matchAll: async () => wins, openWindow: async (u: string) => void opened.push(u), claim: async () => {} },
    }
    runInNewContext(buildServiceWorker('test'), { self, caches: {}, Request: class {}, URL, setTimeout })
    return { click: handlers['notificationclick']!, opened }
  }
  const fire = async (click: Handler, data: unknown) => {
    const closed = { n: 0 }
    let work: Promise<unknown> = Promise.resolve()
    click({ notification: { close: () => closed.n++, data }, waitUntil: (p: Promise<unknown>) => (work = p) })
    await work
    return closed.n
  }

  it('closes the notification, focuses a window and posts which Room to open', async () => {
    const win = { focused: false, focus: async () => win, postMessage: (m: unknown) => void posted.push(m) }
    const posted: unknown[] = []
    const { click } = load([win])
    expect(await fire(click, { uuid: 'abc', name: 'Jazz FM' })).toBe(1)
    expect(posted).toEqual([{ type: 'OPEN_ROOM', uuid: 'abc', name: 'Jazz FM' }])
  })
  it('still posts when focus() is refused, and prefers the focused window', async () => {
    const posted: string[] = []
    const mk = (id: string, focused: boolean, ok: boolean) => {
      const w = { focused, focus: () => (ok ? Promise.resolve(w) : Promise.reject(new Error('no'))), postMessage: () => void posted.push(id) }
      return w
    }
    const { click } = load([mk('a', false, true), mk('b', true, false)])
    await fire(click, { uuid: 'u', name: 'n' })
    expect(posted).toEqual(['b'])
  })
  it('opens the app when no window is open', async () => {
    const { click, opened } = load([])
    await fire(click, {})
    expect(opened).toEqual(['./'])
  })
})

describe('the app is named MonkaleFM', () => {
  it('in the manifest and the page title', () => {
    const m = JSON.parse(buildManifest()) as { name: string; short_name: string }
    expect(m.name).toBe('MonkaleFM')
    expect(m.short_name).toBe('MonkaleFM')
    expect(readFileSync('index.html', 'utf8')).toContain('<title>MonkaleFM</title>')
  })
})
