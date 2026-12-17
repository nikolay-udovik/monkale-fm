// Settings → About: the browser-limits paragraph in a browser; the app paragraph in a Shell.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'

const h = vi.hoisted(() => ({ shell: null as Record<string, unknown> | null }))
vi.mock('../core/shell', () => ({
  get shell() {
    return h.shell
  },
  get isShell() {
    return h.shell !== null
  },
}))

import { AboutText } from './AboutText'

function text(): string {
  const el = document.createElement('div')
  render(<AboutText />, el)
  const s = el.textContent ?? ''
  render(null, el)
  return s
}

afterEach(() => {
  h.shell = null
})

describe('About text', () => {
  it('a browser keeps the browser-limits paragraph', () => {
    const s = text()
    expect(s).toContain('Browser limits.')
    expect(s).not.toContain('The app.')
  })
  it('a Shell says the limits do not apply', () => {
    h.shell = { platform: 'android', release: 'r10', updateHint: '' }
    const s = text()
    expect(s).toContain('The app.')
    expect(s).not.toContain('Browser limits.')
  })
})
