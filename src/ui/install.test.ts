import { describe, expect, it } from 'vitest'
import { INSTALL_TEXT, installMode, isIOS, isIOSSafari } from './install'

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36'

describe('install mode', () => {
  it('standalone wins, then the browser prompt, then iOS, then the manual text', () => {
    expect(installMode({ standalone: true, hasPrompt: true, ios: true })).toBe('standalone')
    expect(installMode({ standalone: false, hasPrompt: true, ios: false })).toBe('prompt')
    expect(installMode({ standalone: false, hasPrompt: false, ios: true })).toBe('ios')
    expect(installMode({ standalone: false, hasPrompt: false, ios: false })).toBe('manual')
  })
})

describe('iOS detection', () => {
  it('iPhone Safari', () => {
    expect(isIOS({ ua: IPHONE_SAFARI })).toBe(true)
    expect(isIOSSafari({ ua: IPHONE_SAFARI })).toBe(true)
  })
  it('other iOS browsers are iOS but not Safari', () => {
    expect(isIOS({ ua: IPHONE_CHROME })).toBe(true)
    expect(isIOSSafari({ ua: IPHONE_CHROME })).toBe(false)
  })
  it('iPadOS reports a Mac with a touch screen', () => {
    expect(isIOS({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true)
    expect(isIOS({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false)
  })
  it('Android is not iOS', () => expect(isIOS({ ua: ANDROID })).toBe(false))
})

describe('install text', () => {
  it('says where to tap', () => {
    expect(INSTALL_TEXT).toContain('Add to Home Screen')
    expect(INSTALL_TEXT).toContain('Install app')
    expect(INSTALL_TEXT).toContain('Share → Add to Home Screen')
    expect(INSTALL_TEXT).toContain('full-screen')
  })
})
