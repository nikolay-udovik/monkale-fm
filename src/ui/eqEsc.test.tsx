import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { activeTab, mode } from '../core/store'
import { EQ_DRAWER_KEY, eqDrawerOpen, setEqDrawer } from '../station/state'
import { initKeymap } from './keymap'

let dispose: () => void = () => {}
beforeEach(() => {
  localStorage.clear()
  dispose = initKeymap()
  activeTab.value = 'station'
  mode.value = 'normal'
})
afterEach(() => {
  dispose()
  setEqDrawer(false)
  activeTab.value = 'library'
  document.body.innerHTML = ''
})

const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

describe('Esc and the expanded EQ', () => {
  it('Esc folds the expanded EQ back to its line and remembers it', () => {
    setEqDrawer(true)
    esc()
    expect(eqDrawerOpen.value).toBe(false)
    expect(localStorage.getItem(EQ_DRAWER_KEY)).toBe('0')
  })

  it('Esc inside the save-as input only leaves the input; a second Esc folds the EQ', () => {
    setEqDrawer(true)
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    expect(mode.value).toBe('insert')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(mode.value).toBe('normal')
    expect(eqDrawerOpen.value).toBe(true)
    esc()
    expect(eqDrawerOpen.value).toBe(false)
  })

  it('Esc on another page leaves the EQ state alone', () => {
    setEqDrawer(true)
    activeTab.value = 'library'
    esc()
    expect(eqDrawerOpen.value).toBe(true)
  })
})
