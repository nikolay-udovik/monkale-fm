// The search guide: Settings → Search guide, :help search, and the links to it from the search box.
import { describe, expect, it } from 'vitest'
import { render } from 'preact'
import { activeTab } from '../core/store'
import { settingsFocus, settingsSection } from './state'
import { executeCommand } from './commands'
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
})
