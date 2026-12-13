// `?` shows the key labels; any other key turns them off and still does its job, so the status line comes back at once.
import { afterAll, describe, expect, it } from 'vitest'
import { initKeymap } from './keymap'
import { keysShown } from './state'

const off = initKeymap()
afterAll(() => off())
const press = (key: string, extra: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }))

describe('the key labels', () => {
  it('? turns them on; Shift alone keeps them; any other key turns them off', () => {
    keysShown.value = false
    press('?', { shiftKey: true })
    expect(keysShown.value).toBe(true)
    press('Shift', { shiftKey: true })
    expect(keysShown.value).toBe(true)
    press('j')
    expect(keysShown.value).toBe(false)
    press('?', { shiftKey: true })
    press('y')
    expect(keysShown.value).toBe(false)
  })
})
