// The three layouts (phone, tablet, desktop): the live switch when the window folds, unfolds or rotates, and a few structure
// checks on the DOM each one renders. The phone and tablet player bars and the touch ★ control are covered here too.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { IDLE_NOW_PLAYING, activeTab, cursors, favorites, installPrompt, nowPlaying, results, settings, setStatus, status } from '../core/store'
import type { Station } from '../core/types'
import { App } from './App'
import { VizDefaultChip } from './VizDefaultChip'
import { layout, mobile, tablet, touch, viewport } from './mobile'
import { installHeaderHidden } from './MobileShell'

vi.hoisted(() => {
  globalThis.fetch = () => Promise.resolve(new Response('', { status: 404 }))
})

const st = (i: number): Station => ({ uuid: `uuid-${i}`, name: `Station ${i}`, url: `https://example.org/${i}`, countrycode: 'DE', codec: 'MP3', bitrate: 128, votes: i, tags: ['jazz'] })

let root: HTMLElement | undefined
function mount(): void {
  cursors.value = {}
  root = document.createElement('div')
  document.body.appendChild(root)
  act(() => render(<App />, root!))
}
const resize = (w: number, h: number, coarse: boolean): void => {
  act(() => {
    viewport.value = { w, h, coarse }
  })
}

afterEach(() => {
  if (root) render(null, root)
  root?.remove()
  root = undefined
  viewport.value = { w: 1280, h: 800, coarse: false }
  nowPlaying.value = { ...IDLE_NOW_PLAYING }
  favorites.value = []
  results.value = []
  activeTab.value = 'discover'
})

describe('the layout signals follow the viewport', () => {
  it('phone, tablet, desktop: mobile, tablet and touch agree', () => {
    viewport.value = { w: 412, h: 915, coarse: true }
    expect([layout.value, mobile.value, tablet.value, touch.value]).toEqual(['phone', true, false, true])
    viewport.value = { w: 760, h: 840, coarse: true }
    expect([layout.value, mobile.value, tablet.value, touch.value]).toEqual(['tablet', false, true, true])
    viewport.value = { w: 1280, h: 800, coarse: false }
    expect([layout.value, mobile.value, tablet.value, touch.value]).toEqual(['desktop', false, false, false])
  })
})

describe('folding and unfolding switches the layout live, without losing state', () => {
  it('cover screen (phone) -> unfolded (tablet) -> cover again, same Station playing, same page', () => {
    viewport.value = { w: 412, h: 915, coarse: true }
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    activeTab.value = 'station'
    mount()
    expect(root!.querySelector('.mr-app.is-mobile')).toBeTruthy()
    expect(root!.querySelector('.mr-bnav')).toBeTruthy()

    resize(760, 840, true) // unfold
    expect(root!.querySelector('.mr-app.is-tablet.is-touch')).toBeTruthy()
    expect(root!.querySelector('.mr-app.is-mobile')).toBeNull()
    expect(root!.querySelector('.mr-bnav')).toBeNull()
    expect(root!.querySelector('.mr-tabs')).toBeTruthy()
    expect(activeTab.value).toBe('station') // the page survives
    expect(nowPlaying.value.station?.uuid).toBe('uuid-1') // so does the Station
    expect(root!.querySelector('.mr-pbar__name')?.textContent).toContain('Station 1')

    resize(412, 915, true) // fold
    expect(root!.querySelector('.mr-app.is-mobile')).toBeTruthy()
    expect(root!.querySelector('.mr-bnav')).toBeTruthy()
    expect(root!.querySelector('.mr-tabs')).toBeNull()
    expect(activeTab.value).toBe('station')
  })

  it('a landscape phone stays compact when it rotates, and a Fold rotating inside stays a tablet', () => {
    resize(390, 844, true)
    mount()
    expect(root!.querySelector('.mr-app.is-mobile')).toBeTruthy()
    resize(844, 390, true)
    expect(root!.querySelector('.mr-app.is-mobile')).toBeTruthy()
    resize(760, 840, true)
    expect(root!.querySelector('.mr-app.is-tablet')).toBeTruthy()
    resize(840, 760, true)
    expect(root!.querySelector('.mr-app.is-tablet')).toBeTruthy()
  })
})

describe('DOM structure per layout', () => {
  it('phone: bottom nav, no header tabs, no status line, Station rows as touch rows', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    favorites.value = [{ station: st(1), addedAt: 1 }]
    activeTab.value = 'library'
    mount()
    expect(root!.querySelector('.mr-bnav')).toBeTruthy()
    expect(root!.querySelector('.mr-tabs')).toBeNull()
    expect(root!.querySelector('.mr-status')).toBeNull()
    expect(root!.querySelector('.mr-row--touch')).toBeTruthy()
  })

  it('phone: the header has no GitHub link (About and the welcome keep it)', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    mount()
    expect(root!.querySelector('.mr-header .mr-gh:not(.mr-gh--install)')).toBeNull()
  })

  it('phone: Install has a ✕ that hides it for good and gives the name its room', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    installHeaderHidden.value = false
    installPrompt.value = new Event('beforeinstallprompt')
    try {
      mount()
      expect(root!.querySelector('.mr-header .mr-gh--install')).not.toBeNull()
      act(() => (root!.querySelector('.mr-header .mr-installx__x') as HTMLButtonElement).click())
      expect(root!.querySelector('.mr-header .mr-gh--install')).toBeNull()
      expect(installHeaderHidden.value).toBe(true)
      expect(status.value?.text).toContain('Settings → About')
    } finally {
      installPrompt.value = null
      installHeaderHidden.value = false
    }
  })

  it('phone: a quiet status (a search count) stays out of the toast; a normal one shows', () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    mount()
    act(() => setStatus('500 Stations · 1.0 s', 'info', { quiet: true }))
    expect(document.querySelector('.mr-toast')).toBeNull()
    act(() => setStatus('Directory unavailable: timeout', 'error'))
    expect(document.querySelector('.mr-toast')?.textContent).toContain('Directory unavailable')
    act(() => {
      status.value = null
    })
  })

  it('phone: changing the volume shows no toast', async () => {
    viewport.value = { w: 390, h: 844, coarse: true }
    mount()
    const { setVolume } = await import('../audio')
    act(() => setVolume(0.4))
    expect(document.querySelector('.mr-toast')).toBeNull()
    expect(status.value?.text).toBe('vol 40%') // the status line still has it
    act(() => {
      status.value = null
    })
  })

  it('tablet: header tabs without key numbers, no bottom nav, no status line, touch rows, the player bar with its live strip', () => {
    viewport.value = { w: 760, h: 840, coarse: true }
    favorites.value = [{ station: st(1), addedAt: 1 }]
    nowPlaying.value = { ...IDLE_NOW_PLAYING, station: st(1), state: 'playing', access: 'cors' }
    activeTab.value = 'library'
    mount()
    expect(root!.querySelector('.mr-bnav')).toBeNull()
    expect(root!.querySelectorAll('.mr-tab').length).toBe(3)
    expect(root!.querySelector('.mr-status')).toBeNull()
    expect(root!.querySelector('.mr-row--touch')).toBeTruthy() // no hover-only row affordances
    expect(root!.querySelector('.mr-pbar__live')).toBeTruthy()
    expect(root!.querySelector('.mr-pbar__vol')).toBeTruthy()
    expect(root!.querySelector('.keys-on')).toBeNull()
  })

  it('tablet: the player bar is there before anything plays, with a touch wording', () => {
    viewport.value = { w: 884, h: 1000, coarse: true }
    mount()
    expect(root!.querySelector('.mr-pbar')).toBeTruthy()
    expect(root!.querySelector('.mr-pbar__idle')?.textContent).toBe('nothing playing')
  })

  it('tablet: Discover keeps the two panes, Stations list and map, with zoom buttons and no key hints', () => {
    viewport.value = { w: 760, h: 840, coarse: true }
    mount()
    expect(root!.querySelector('.dc-main')).toBeTruthy()
    expect(root!.querySelector('.dc-list')).toBeTruthy()
    expect(root!.querySelector('.dc-mapbox')).toBeTruthy()
    expect(root!.querySelector('.dc-map__zoom')).toBeTruthy()
    expect(root!.querySelector('.dc-seg')).toBeNull() // the phone's List | Map switch
    expect(root!.querySelector('.dc-map__br--ctl')).toBeNull() // the `[+] zoom [-] out` key hints
  })

  it('tablet: Settings keeps the nav and panel, not the phone accordion', () => {
    viewport.value = { w: 884, h: 1000, coarse: true }
    activeTab.value = 'settings'
    mount()
    expect(root!.querySelector('.mr-settings__nav')).toBeTruthy()
    expect(root!.querySelector('.mr-acc')).toBeNull()
  })

  it('desktop: header tabs with numbers, status line, no touch rows', () => {
    viewport.value = { w: 1280, h: 800, coarse: false }
    favorites.value = [{ station: st(1), addedAt: 1 }]
    activeTab.value = 'library'
    mount()
    expect(root!.querySelector('.mr-app.is-touch')).toBeNull()
    expect(root!.querySelector('.mr-tab__n')).toBeTruthy()
    expect(root!.querySelector('.mr-status')).toBeTruthy()
    expect(root!.querySelector('.mr-row--touch')).toBeNull()
  })
})

describe('the touch ★ control (set as default Visualizer)', () => {
  const host = (): HTMLElement => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    return el
  }
  it('offers a button while the mode on screen is not the default, and saves it', () => {
    settings.value = { ...settings.value, vizMode: 'oscillo', vizDefault: 'analyzer' }
    const el = host()
    act(() => render(<VizDefaultChip />, el))
    const b = el.querySelector('button.mr-chipbtn') as HTMLButtonElement
    expect(b.textContent).toContain('★')
    expect(b.getAttribute('aria-label')).toMatch(/oscillo/)
    act(() => b.click())
    expect(settings.value.vizDefault).toBe('oscillo')
    render(null, el)
    el.remove()
  })
  it('shows a muted `★ default` once it is the default', () => {
    settings.value = { ...settings.value, vizMode: 'analyzer', vizDefault: 'analyzer' }
    const el = host()
    act(() => render(<VizDefaultChip />, el))
    expect(el.querySelector('button')).toBeNull()
    expect(el.textContent).toContain('★ default')
    render(null, el)
    el.remove()
  })
  it('is a 44 px target on touch (the chip button rule)', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/ui/mobile.css', 'utf8')
    expect(css).toMatch(/\.mr-chipbtn \{ min-height: 44px;/)
  })
})
