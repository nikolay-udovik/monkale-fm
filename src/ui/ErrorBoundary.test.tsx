import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { ErrorBoundary, resetSettings } from './ErrorBoundary'
import { STATE_KEY } from '../core/persist'
import { DEFAULT_SETTINGS } from '../core/store'

function Boom(): never {
  throw new Error('kaboom')
}

describe('M2: error boundary', () => {
  let root: HTMLElement | null = null
  afterEach(() => {
    if (root) act(() => render(null, root!))
    root?.remove()
    root = null
    vi.restoreAllMocks()
  })

  it('shows a recovery screen instead of a blank page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<ErrorBoundary><Boom /></ErrorBoundary>, root!))
    expect(root.textContent).toContain('kaboom')
    expect(root.textContent).toContain('reset settings')
    expect(root.textContent).toContain('export data')
  })

  it('renders children when nothing throws', () => {
    root = document.createElement('div')
    document.body.appendChild(root)
    act(() => render(<ErrorBoundary><p>ok</p></ErrorBoundary>, root!))
    expect(root.textContent).toBe('ok')
  })

  it('reset settings restores defaults and keeps valid Favorites', () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    localStorage.setItem(STATE_KEY, JSON.stringify({ favorites: [{ station: { uuid: 'abcdef12', name: 'A', url: 'https://a.example/s' }, addedAt: 1 }], settings: { theme: 'amber', covers: false } }))
    resetSettings()
    const s = JSON.parse(localStorage.getItem(STATE_KEY)!)
    expect(s.settings.theme).toBe(DEFAULT_SETTINGS.theme)
    expect(s.favorites).toHaveLength(1)
    expect(reload).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
