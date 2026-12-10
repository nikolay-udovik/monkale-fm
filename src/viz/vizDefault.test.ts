// Saving a Visualizer as the default: browsing (v/V, auto-cycle, `:viz <id>`) is session-only, one action saves.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, settings, status } from '../core/store'
import { STATE_KEY, applyState, migrate, serializeState, snapshot } from '../core/persist'
import { sanitizeSettings } from '../core/sanitize'
import { resolveGlobal, runAction } from '../ui/keymap'
import { dispatchKey } from '../ui/keymap'
import { executeCommand } from '../ui/commands'
import { sectionRows } from '../ui/settingsModel'
import type { KeyInput } from '../core/types'
import { cycleViz, setVizDefault } from './controls'
import { VIZ_IDS } from './modes'

const key = (k: string): KeyInput => ({ key: k, ctrl: false, shift: k !== k.toLowerCase(), alt: false, meta: false, count: 1 })
/** What a reload does: the saved JSON, read back through the sanitiser and applied to the store. */
const reload = () => {
  const saved = JSON.parse(JSON.stringify(serializeState())) as unknown
  settings.value = { ...DEFAULT_SETTINGS }
  applyState(migrate(saved))
}

beforeEach(() => {
  settings.value = { ...DEFAULT_SETTINGS }
  status.value = null
  localStorage.removeItem(STATE_KEY)
})
afterEach(() => {
  settings.value = { ...DEFAULT_SETTINGS }
  status.value = null
})

describe('the default and the session mode', () => {
  it('the default is the panel, and the session starts there', () => {
    expect(DEFAULT_SETTINGS.vizDefault).toBe('panel')
    expect(DEFAULT_SETTINGS.vizMode).toBe('panel')
  })

  it('v, V and :viz <id> change the session mode and save nothing', async () => {
    const before = JSON.stringify(serializeState().settings)
    cycleViz(1)
    cycleViz(1)
    expect(settings.value.vizMode).toBe(VIZ_IDS[2])
    await executeCommand('viz plasma')
    expect(settings.value.vizMode).toBe('plasma')
    await executeCommand('viz panel') // panel is a normal mode id
    expect(settings.value.vizMode).toBe('panel')
    await executeCommand('viz plasma')
    expect(settings.value.vizMode).toBe('plasma')
    expect(settings.value.vizDefault).toBe('panel')
    expect(JSON.stringify(serializeState().settings)).toBe(before)
    reload()
    expect(settings.value.vizMode).toBe('panel') // a reload opens with the default
  })

  it('saving writes the default, shows the message, and survives a reload', () => {
    cycleViz(1)
    const m = settings.value.vizMode
    setVizDefault()
    expect(settings.value.vizDefault).toBe(m)
    expect(status.value?.text).toBe(`${m} is now your default Visualizer`)
    expect((serializeState().settings as { vizDefault: string }).vizDefault).toBe(m)
    cycleViz(1) // browse away after saving
    reload()
    expect(settings.value.vizDefault).toBe(m)
    expect(settings.value.vizMode).toBe(m)
  })

  it('a stored vizMode from an earlier version becomes the default', () => {
    const s = migrate({ settings: { vizMode: 'scope' } }).settings
    expect(s.vizDefault).toBe('scope')
    expect(s.vizMode).toBe('scope')
    expect(migrate({ settings: { vizMode: 'scope', vizDefault: 'plasma' } }).settings.vizDefault).toBe('plasma') // the new one wins
    expect(migrate({ settings: { vizMode: 'nope' } }).settings.vizDefault).toBe('panel')
    expect(migrate({}).settings.vizDefault).toBe('panel')
  })

  it('a save never carries the browsed mode: the saved vizMode equals the default (an older Release reads it as its choice)', () => {
    settings.value = { ...settings.value, vizMode: 'plasma', vizDefault: 'scope' }
    expect(snapshot().settings.vizMode).toBe('scope')
    expect(snapshot().settings.vizDefault).toBe('scope')
  })

  it('the sanitiser refuses an unknown or malformed id and falls back to the default', () => {
    expect(sanitizeSettings({ vizDefault: 'no-such-mode' }).vizDefault).toBe('panel')
    expect(sanitizeSettings({ vizDefault: '../x' }).vizDefault).toBe('panel')
    expect(sanitizeSettings({ vizDefault: 7 }).vizDefault).toBe('panel')
    expect(sanitizeSettings({ vizDefault: 'warp' }).vizDefault).toBe('warp')
    expect(sanitizeSettings({ vizDefault: 'no-such-mode', vizMode: 'warp' }).vizDefault).toBe('warp') // falls to the old key
  })
})

describe('the key D', () => {
  it('is free: it maps to one action, and saves the mode on screen', () => {
    expect(resolveGlobal(key('D'))).toBe('viz.default')
    cycleViz(-1)
    const m = settings.value.vizMode
    expect(dispatchKey(key('D'))).toBe(true)
    expect(settings.value.vizDefault).toBe(m)
    runAction('viz.default', key('D')) // again: still fine
    expect(settings.value.vizDefault).toBe(m)
  })
})

describe(':viz default', () => {
  it('saves the current mode', async () => {
    await executeCommand('viz plasma')
    await executeCommand('viz default')
    expect(settings.value.vizDefault).toBe('plasma')
    expect(status.value?.text).toBe('plasma is now your default Visualizer')
  })
  it('with an id saves that one and shows it', async () => {
    await executeCommand('viz default warp')
    expect(settings.value.vizDefault).toBe('warp')
    expect(settings.value.vizMode).toBe('warp')
  })
  it('rejects an unknown id and changes nothing', async () => {
    await executeCommand('viz default nope')
    expect(status.value?.level).toBe('error')
    expect(settings.value.vizDefault).toBe('panel')
  })
})

describe('Settings → Appearance: Visualizer', () => {
  const row = () => sectionRows('appearance').find((r) => r.key === 'vizDefault')!
  it('shows the default, with the hint, and changes it', () => {
    expect(row().label).toBe('Visualizer')
    expect(row().value).toBe('panel')
    expect(row().hint).toBe('v browses, ★ saves')
    row().adjust!(1)
    expect(settings.value.vizDefault).toBe(VIZ_IDS[1])
    expect(row().value).toBe(VIZ_IDS[1])
    row().adjust!(-1)
    expect(settings.value.vizDefault).toBe('panel')
    row().activate!()
    expect(settings.value.vizDefault).toBe(VIZ_IDS[1])
  })
  it('does not show what v is browsing', () => {
    cycleViz(1)
    cycleViz(1)
    expect(row().value).toBe('panel')
  })
})
