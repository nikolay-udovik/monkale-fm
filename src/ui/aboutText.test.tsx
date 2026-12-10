import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'

vi.mock('./links', async (orig) => ({ ...(await orig<typeof import('./links')>()), GITHUB_URL: 'https://github.com/example/monkale-fm' }))

import { AboutText } from './AboutText'
import { sectionRows } from './settingsModel'

describe('About with a source URL set', () => {
  let root: HTMLElement | null = null
  afterEach(() => {
    if (root) render(null, root)
    root?.remove()
    root = null
  })
  it('links the source on GitHub instead of "coming soon"', () => {
    root = document.createElement('div')
    document.body.appendChild(root)
    render(<AboutText />, root)
    expect(root.textContent).toContain('License. MIT.')
    expect(root.textContent).toContain('Thanks. To Radio Browser and its volunteers')
    for (const h of ['https://www.radio-browser.info', 'https://nostr.com', 'https://ipfs.tech']) expect(root.querySelector(`a[href="${h}"]`), h).not.toBeNull()
    expect(root.textContent).not.toContain('coming soon')
    expect(root.querySelector('a[href="https://github.com/example/monkale-fm"]')).not.toBeNull()
  })
})

describe('About rows', () => {
  it('are the text page, then build, install and the welcome page', () => {
    const rows = sectionRows('about')
    expect(rows.map((r) => r.key)).toEqual(['about:text', 'about:build', 'about:install', 'about'])
    expect(rows[0].body).toBe('about')
    expect(rows[1].activate).toBeTypeOf('function')
    expect(rows[3].value).toBe('[ show the welcome page again ]')
  })
})
