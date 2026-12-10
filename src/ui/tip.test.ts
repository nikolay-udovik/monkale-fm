import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { disclaimerOpen, status } from '../core/store'
import { acceptDisclaimer, DISCLAIMER_KEY, DISCLAIMER_VERSION } from './disclaimer'
import { viewport } from './mobile'
import { showKeysTipOnce, TIP_KEYS_KEY, TIP_KEYS_TEXT, tipSeen } from './tip'

beforeEach(() => {
  localStorage.removeItem(TIP_KEYS_KEY)
  status.value = null
  viewport.value = { w: 1280, h: 800, coarse: false }
})
afterEach(() => {
  localStorage.removeItem(TIP_KEYS_KEY)
  localStorage.removeItem(DISCLAIMER_KEY)
  status.value = null
})

describe('the one-time key-label tip', () => {
  it('says what the spec says, once, and remembers it in mr:v1:tip-keys2', () => {
    expect(TIP_KEYS_KEY).toBe('mr:v1:tip-keys2') // bumped: it shows once more
    expect(TIP_KEYS_TEXT).toBe('Tip: ? shows the keys · : opens commands · :help explains everything')
    expect(tipSeen()).toBe(false)
    expect(showKeysTipOnce()).toBe(true)
    expect(status.value?.text).toBe(TIP_KEYS_TEXT)
    expect(localStorage.getItem(TIP_KEYS_KEY)).not.toBeNull()
    status.value = null
    expect(showKeysTipOnce()).toBe(false)
    expect(status.value).toBeNull()
  })

  it('comes after the disclaimer is accepted, and only the first time', () => {
    disclaimerOpen.value = true
    acceptDisclaimer()
    expect(disclaimerOpen.value).toBe(false)
    expect(localStorage.getItem(DISCLAIMER_KEY)).toBe(String(DISCLAIMER_VERSION))
    expect(status.value?.text).toBe(TIP_KEYS_TEXT)
    status.value = null
    acceptDisclaimer()
    expect(status.value).toBeNull()
  })

  it('is skipped on a phone (no keys to learn)', () => {
    viewport.value = { w: 390, h: 800, coarse: true }
    expect(showKeysTipOnce()).toBe(false)
    expect(status.value).toBeNull()
  })
})
