// The Shell's update line: GitHub's latest Release against the build's own, the 6 h loop, the click, and the status line button.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'

const h = vi.hoisted(() => ({ shell: null as Record<string, unknown> | null, copied: [] as string[], copyOk: true }))
vi.mock('../core/shell', () => ({
  get shell() {
    return h.shell
  },
  get isShell() {
    return h.shell !== null
  },
}))
vi.mock('./actions', async (orig) => ({
  ...(await orig<typeof import('./actions')>()),
  copyText: async (t: string) => {
    h.copied.push(t)
    return h.copyOk
  },
}))

import { status } from '../core/store'
import { CHECK_MS, checkShellUpdate, initShellUpdate, releaseNumber, runShellUpdate, shellUpdate, updateLabel } from './shellUpdate'
import { StatusLine } from './StatusLine'

const DESKTOP = { platform: 'desktop', release: 'r10', updateHint: 'brew upgrade --cask monkale-fm' }
const ANDROID = { platform: 'android', release: 'r10', updateHint: '', update: vi.fn() }

let calls: string[]
let answer: () => Response | Promise<Response>
beforeEach(() => {
  calls = []
  answer = () => Response.json({ tag_name: 'r11' })
  h.copied = []
  h.copyOk = true
  shellUpdate.value = null
  status.value = null
  ANDROID.update.mockReset()
  globalThis.fetch = (async (url: string) => {
    calls.push(url)
    return answer()
  }) as unknown as typeof fetch
})
afterEach(() => {
  h.shell = null
  vi.useRealTimers()
})

describe('releaseNumber', () => {
  it('reads r<N> only', () => {
    expect(releaseNumber('r642')).toBe(642)
    for (const bad of ['642', 'v642', 'r', 'r6x', 'r1.2', '', null, undefined, 7]) expect(releaseNumber(bad)).toBeNull()
  })
})

describe('checkShellUpdate', () => {
  it('in a browser: asks nothing, shows nothing', async () => {
    await checkShellUpdate()
    initShellUpdate()
    expect(calls).toEqual([])
    expect(shellUpdate.value).toBeNull()
  })
  it('a newer Release is offered', async () => {
    h.shell = DESKTOP
    await checkShellUpdate()
    expect(calls).toEqual(['https://api.github.com/repos/nikolay-udovik/monkale-fm/releases/latest'])
    expect(shellUpdate.value).toBe('r11')
  })
  it('the same or an older Release is not', async () => {
    h.shell = DESKTOP
    for (const tag of ['r10', 'r9']) {
      answer = () => Response.json({ tag_name: tag })
      await checkShellUpdate()
      expect(shellUpdate.value).toBeNull()
    }
  })
  it('compares numbers, not strings (r9 < r10)', async () => {
    h.shell = { ...DESKTOP, release: 'r9' }
    answer = () => Response.json({ tag_name: 'r10' })
    await checkShellUpdate()
    expect(shellUpdate.value).toBe('r10')
  })
  it('uses the Shell\'s updateUrl when it gives one', async () => {
    h.shell = { ...DESKTOP, updateUrl: 'http://127.0.0.1:9/latest.json' }
    await checkShellUpdate()
    expect(calls).toEqual(['http://127.0.0.1:9/latest.json'])
  })
  it('stays silent on every failure', async () => {
    h.shell = DESKTOP
    const fails: Array<() => Response | Promise<Response>> = [
      () => new Response('rate limited', { status: 403 }),
      () => new Response('<html>', { status: 200 }),
      () => Response.json({ tag_name: 'nightly' }),
      () => Response.json({}),
      () => Promise.reject(new TypeError('Failed to fetch')),
    ]
    for (const f of fails) {
      answer = f
      await expect(checkShellUpdate()).resolves.toBeUndefined()
      expect(shellUpdate.value).toBeNull()
    }
    expect(status.value).toBeNull()
  })
  it('a Shell with an odd release string offers nothing', async () => {
    h.shell = { ...DESKTOP, release: 'dev' }
    await checkShellUpdate()
    expect(shellUpdate.value).toBeNull()
  })
})

describe('initShellUpdate', () => {
  it('checks at start and every 6 h', async () => {
    vi.useFakeTimers()
    h.shell = DESKTOP
    initShellUpdate()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(CHECK_MS - 1)
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(CHECK_MS)
    expect(calls).toHaveLength(3)
  })
})

describe('the update line', () => {
  it('names the command on desktop and "update" on Android', () => {
    h.shell = DESKTOP
    expect(updateLabel('r11')).toBe('r11 available · brew upgrade --cask monkale-fm')
    h.shell = ANDROID
    expect(updateLabel('r11')).toBe('r11 available · update')
  })
  it('a click on desktop copies the update hint', async () => {
    h.shell = DESKTOP
    shellUpdate.value = 'r11'
    await runShellUpdate()
    expect(h.copied).toEqual(['brew upgrade --cask monkale-fm'])
    expect(status.value?.text).toBe('copied: brew upgrade --cask monkale-fm')
  })
  it('a click on Android calls shell.update with the Release', async () => {
    h.shell = ANDROID
    shellUpdate.value = 'r11'
    await runShellUpdate()
    expect(ANDROID.update).toHaveBeenCalledWith('r11')
    expect(h.copied).toEqual([])
  })

  describe('in the status line', () => {
    let root: HTMLElement
    beforeEach(() => {
      root = document.createElement('div')
      document.body.appendChild(root)
    })
    afterEach(() => {
      render(null, root)
      root.remove()
    })
    const line = () => [...root.querySelectorAll('.mr-status__right button')].map((b) => b.textContent)
    it('shows nothing without a newer Release', () => {
      h.shell = DESKTOP
      act(() => render(<StatusLine />, root))
      expect(line().join('|')).not.toContain('available')
    })
    it('shows the desktop button and copies on click', async () => {
      h.shell = DESKTOP
      shellUpdate.value = 'r11'
      act(() => render(<StatusLine />, root))
      const b = [...root.querySelectorAll<HTMLButtonElement>('.mr-status__right button')].find((x) => x.textContent?.includes('available'))!
      expect(b.textContent).toBe('r11 available · brew upgrade --cask monkale-fm')
      await act(async () => b.click())
      expect(h.copied).toEqual(['brew upgrade --cask monkale-fm'])
    })
    it('shows the Android button and calls update on click', () => {
      h.shell = ANDROID
      shellUpdate.value = 'r11'
      act(() => render(<StatusLine />, root))
      const b = [...root.querySelectorAll<HTMLButtonElement>('.mr-status__right button')].find((x) => x.textContent?.includes('available'))!
      expect(b.textContent).toBe('r11 available · update')
      act(() => b.click())
      expect(ANDROID.update).toHaveBeenCalledWith('r11')
    })
  })
})
