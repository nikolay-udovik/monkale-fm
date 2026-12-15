// The search guide: Settings → Search guide, :help search, and the links to it from the search box.
import { describe, expect, it } from 'vitest'
import { render } from 'preact'
import { activeTab } from '../core/store'
import { settingsFocus, settingsSection } from './state'
import { executeCommand } from './commands'
import { SEARCH_GUIDE_HASH, initGuideLink } from './actions'
import { GUIDE_PARTS, SearchGuide, guidePartFor } from './SearchGuide'

describe('search guide', () => {
  it('each syntax word points to the part that explains it', () => {
    expect(guidePartFor('r:')).toBe('near')
    expect(guidePartFor('near:')).toBe('near')
    expect(guidePartFor('br>=192')).toBe('quality')
    expect(guidePartFor('codec:aac')).toBe('quality')
    expect(guidePartFor('sort:trend')).toBe('order')
    expect(guidePartFor('cc:')).toBe('combine')
    expect(guidePartFor('fav')).toBe('more')
    expect(guidePartFor('limit:50')).toBe('more')
    expect(guidePartFor('jazz')).toBeNull()
  })

  it('has every part, with an anchor, and explains r: in plain words', () => {
    const root = document.createElement('div')
    render(<SearchGuide />, root)
    for (const id of Object.values(GUIDE_PARTS)) expect(root.querySelector(`#${id}`), id).not.toBeNull()
    expect(root.querySelector(`#${GUIDE_PARTS.near}`)!.textContent).toContain('r is the radius')
    render(null, root)
  })

  it(':help search opens Settings → Search guide; :help alone stays the reference', async () => {
    activeTab.value = 'discover'
    await executeCommand('help search')
    expect(activeTab.value).toBe('settings')
    expect(settingsSection.value).toBe('search')
    expect(settingsFocus.value).toBe('section')
  })

  it('a #search-guide link (the README links to it) opens the guide, and the hash goes away', () => {
    activeTab.value = 'discover'
    history.replaceState(null, '', SEARCH_GUIDE_HASH)
    initGuideLink()
    expect(activeTab.value).toBe('settings')
    expect(settingsSection.value).toBe('search')
    expect(location.hash).toBe('')
  })

  it('in the guide the arrows scroll the text (it is one long text, not rows to pick); Space still pauses', async () => {
    const { settingsTab } = await import('./Settings')
    activeTab.value = 'settings'
    settingsSection.value = 'search'
    settingsFocus.value = 'section'
    const body = document.createElement('div')
    body.className = 'mr-settings__body'
    let top = 0
    Object.defineProperty(body, 'clientHeight', { value: 400 })
    Object.defineProperty(body, 'scrollHeight', { value: 4000 })
    Object.defineProperty(body, 'scrollTop', { get: () => top, set: (v: number) => void (top = v) })
    body.scrollBy = ((o: ScrollToOptions) => void (top += o.top ?? 0)) as typeof body.scrollBy
    document.body.appendChild(body)
    const key = (k: string, ctrl = false) => settingsTab.onKey!({ key: k, ctrl, shift: false, alt: false, meta: false, count: 1 })
    expect(key('ArrowDown')).toBe(true)
    expect(key('j')).toBe(true)
    expect(top).toBe(96)
    expect(key('ArrowUp')).toBe(true)
    expect(top).toBe(48)
    key('PageDown')
    expect(top).toBe(48 + 340)
    key('G')
    expect(top).toBe(4000)
    key('g')
    expect(top).toBe(0)
    expect(key(' ')).toBe(false) // left to the global keys: Space pauses
    body.remove()
  })
})
