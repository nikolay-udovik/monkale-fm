import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, settings } from '../core/store'
import * as layout from './layout'
import * as viz from './index'
import { cycleViz } from './controls'
import { PANEL_ID, VIZ_IDS } from './modes'

beforeEach(() => {
  settings.value = { ...DEFAULT_SETTINGS }
})
afterEach(() => {
  settings.value = { ...DEFAULT_SETTINGS }
})

describe('panel is an ordinary Visualizer mode (spec §29, revised: no w switch)', () => {
  it('the panel is the default mode and the first one in the cycle', () => {
    expect(DEFAULT_SETTINGS.vizMode).toBe(PANEL_ID)
    expect(DEFAULT_SETTINGS.vizDefault).toBe(PANEL_ID)
    expect(VIZ_IDS[0]).toBe(PANEL_ID)
  })

  it('v steps through every mode, panel included, and wraps back to the panel', () => {
    const seen = [settings.value.vizMode]
    for (let i = 1; i < VIZ_IDS.length; i++) {
      cycleViz(1)
      seen.push(settings.value.vizMode)
    }
    expect(seen).toEqual([...VIZ_IDS])
    cycleViz(1)
    expect(settings.value.vizMode).toBe(PANEL_ID)
    cycleViz(-1) // V from the panel goes to the last mode
    expect(settings.value.vizMode).toBe(VIZ_IDS[VIZ_IDS.length - 1])
  })

  it('the panel/show machinery is gone: no toggle, no remembered show mode, no panelOn', () => {
    for (const name of ['toggleVizPanel', 'lastShowMode', 'panelOn', 'SHOW_KEY']) {
      expect(name in layout, name).toBe(false)
      expect(name in viz, name).toBe(false)
    }
  })
})

describe('full-screen side column', () => {
  it('toggles and remembers', () => {
    layout.setFsSide(true)
    expect(layout.toggleFsSide()).toBe(false)
    expect(localStorage.getItem(layout.FS_SIDE_KEY)).toBe('0')
    expect(layout.toggleFsSide()).toBe(true)
  })
})
