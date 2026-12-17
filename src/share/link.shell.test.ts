import { afterEach, describe, expect, it, vi } from 'vitest'

async function load(stub?: object) {
  vi.resetModules()
  if (stub) (window as { monkaleShell?: unknown }).monkaleShell = stub
  else delete (window as { monkaleShell?: unknown }).monkaleShell
  return import('./link')
}
afterEach(() => delete (window as { monkaleShell?: unknown }).monkaleShell)

describe('stationLink', () => {
  it('in a browser: this page, then #station=', async () => {
    const { stationLink } = await load()
    expect(stationLink({ uuid: 'abc-123' })).toBe(`${location.origin}${location.pathname}#station=abc-123`)
  })
  it('in a Shell: the web app on fm.monkale.io', async () => {
    const { stationLink } = await load({ platform: 'android', release: 'r1', updateHint: '' })
    expect(stationLink({ uuid: 'abc-123' })).toBe('https://fm.monkale.io/#station=abc-123')
  })
})
