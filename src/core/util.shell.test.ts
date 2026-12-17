import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

async function load(stub?: object) {
  vi.resetModules()
  if (stub) (window as { monkaleShell?: unknown }).monkaleShell = stub
  else delete (window as { monkaleShell?: unknown }).monkaleShell
  return import('./util')
}
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  delete (window as { monkaleShell?: unknown }).monkaleShell
  vi.restoreAllMocks()
})

describe('downloadBlob', () => {
  it('in a browser: clicks a download link', async () => {
    const { downloadBlob } = await load()
    const clicks: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(`${this.download}|${this.href}`)
    })
    downloadBlob(new Blob(['hi'], { type: 'text/plain' }), 'a.txt')
    expect(clicks).toEqual(['a.txt|blob:x'])
  })
  it('in a Shell with saveFile: hands over base64 and makes no link', async () => {
    const saveFile = vi.fn()
    const { downloadBlob } = await load({ platform: 'android', release: 'r1', updateHint: '', saveFile })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    downloadBlob(new Blob(['hi'], { type: 'text/plain' }), 'a.txt')
    await vi.waitFor(() => expect(saveFile).toHaveBeenCalled())
    expect(saveFile).toHaveBeenCalledWith('a.txt', 'text/plain', btoa('hi'))
    expect(click).not.toHaveBeenCalled()
  })
  it('keeps `this` for the bridge object', async () => {
    const bridge = { seen: null as unknown, saveFile(this: unknown) { bridge.seen = this } }
    const { downloadBlob } = await load({ platform: 'android', release: 'r1', updateHint: '', saveFile: bridge.saveFile })
    downloadBlob(new Blob(['x']), 'b.bin')
    await vi.waitFor(() => expect(bridge.seen).not.toBeNull())
    expect(bridge.seen).toBe((window as { monkaleShell?: unknown }).monkaleShell)
  })
  it('in a desktop Shell (no saveFile): the browser path', async () => {
    const { downloadBlob } = await load({ platform: 'desktop', release: 'r1', updateHint: 'x' })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    downloadBlob(new Blob(['hi']), 'a.txt')
    expect(click).toHaveBeenCalledTimes(1)
  })
})
