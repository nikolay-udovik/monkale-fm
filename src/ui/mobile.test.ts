import { describe, expect, it } from 'vitest'
import { KEYBOARD_MIN_PX, LANDSCAPE_PHONE_MAX_H, NARROW_WINDOW_MAX_W, PHONE_MAX_W, TABLET_MAX_W, type LayoutMode, isMobileLayout, keyboardIsOpen, layoutFor } from './mobile'
import { touchHint } from './format'

// Every viewport the layouts are checked at (CSS px). `touch` rows use a coarse primary pointer, as a phone, a Fold or a tablet does.
const VIEWPORTS: Array<{ name: string; w: number; h: number; touch: LayoutMode; mouse: LayoutMode }> = [
  { name: 'Fold cover, tall', w: 412, h: 915, touch: 'phone', mouse: 'phone' },
  { name: 'Fold cover, small', w: 360, h: 800, touch: 'phone', mouse: 'phone' },
  { name: 'Fold inner, portrait', w: 760, h: 840, touch: 'tablet', mouse: 'phone' },
  { name: 'Fold inner, portrait, wide', w: 884, h: 1000, touch: 'tablet', mouse: 'desktop' },
  { name: 'Fold inner, landscape', w: 840, h: 760, touch: 'tablet', mouse: 'desktop' },
  { name: 'Fold inner, landscape, wide', w: 1000, h: 884, touch: 'tablet', mouse: 'desktop' },
  { name: 'phone, portrait', w: 390, h: 844, touch: 'phone', mouse: 'phone' },
  { name: 'tablet, split screen', w: 622, h: 779, touch: 'phone', mouse: 'phone' },
  { name: 'phone, landscape', w: 844, h: 390, touch: 'phone', mouse: 'desktop' },
  { name: 'tablet, portrait', w: 820, h: 1180, touch: 'tablet', mouse: 'desktop' },
  { name: 'tablet, landscape', w: 1180, h: 820, touch: 'tablet', mouse: 'desktop' },
  { name: 'desktop', w: 1280, h: 800, touch: 'desktop', mouse: 'desktop' },
]

describe('layoutFor', () => {
  for (const v of VIEWPORTS) {
    it(`${v.name} ${v.w}x${v.h}: ${v.touch} with a touch screen, ${v.mouse} with a mouse`, () => {
      expect(layoutFor(v.w, v.h, true)).toBe(v.touch)
      expect(layoutFor(v.w, v.h, false)).toBe(v.mouse)
    })
  }
  it('decides by size and pointer, not width alone: the same width is a phone, a tablet or a desktop', () => {
    expect(layoutFor(840, 390, true)).toBe('phone') // a phone held sideways
    expect(layoutFor(840, 760, true)).toBe('tablet') // an unfolded Fold
    expect(layoutFor(840, 760, false)).toBe('desktop') // a desktop window
  })
  it('the thresholds: 700 px for touch phones, 760 px for narrow desktop windows, 1280 px for touch desktops', () => {
    expect(layoutFor(PHONE_MAX_W - 1, 900, true)).toBe('phone')
    expect(layoutFor(PHONE_MAX_W, 900, true)).toBe('tablet')
    expect(layoutFor(NARROW_WINDOW_MAX_W, 900, false)).toBe('phone')
    expect(layoutFor(NARROW_WINDOW_MAX_W + 1, 900, false)).toBe('desktop')
    expect(layoutFor(TABLET_MAX_W - 1, 900, true)).toBe('tablet')
    expect(layoutFor(TABLET_MAX_W, 900, true)).toBe('desktop')
    expect(layoutFor(900, LANDSCAPE_PHONE_MAX_H, true)).toBe('phone')
    expect(layoutFor(900, LANDSCAPE_PHONE_MAX_H + 1, true)).toBe('tablet')
  })
  it('isMobileLayout is the phone test', () => {
    expect(isMobileLayout(390, true)).toBe(true)
    expect(isMobileLayout(840, true, 760)).toBe(false)
    expect(isMobileLayout(1280, false)).toBe(false)
  })
})

describe('keyboardIsOpen', () => {
  it('is true when the visual viewport lost more than the threshold', () => {
    expect(keyboardIsOpen(844, 844)).toBe(false)
    expect(keyboardIsOpen(844, 844 - KEYBOARD_MIN_PX)).toBe(false)
    expect(keyboardIsOpen(844, 520)).toBe(true)
  })
  it('ignores the small shrink of a collapsing browser bar', () => {
    expect(keyboardIsOpen(844, 790)).toBe(false)
  })
})

describe('touchHint', () => {
  it('rewrites keyboard wording for touch', () => {
    expect(touchHint('finding Stations. Enter opens its site')).toBe('finding Stations. Tap opens its site')
    expect(touchHint('Enter edits, x removes')).toBe('Tap to edit; × removes')
    expect(touchHint('Enter or x unmutes')).toBe('Tap unmutes')
    expect(touchHint('Enter opens the Equalizer section, h/l switch it on or off')).toBe('Tap opens the Equalizer section')
  })
  it('leaves other hints alone', () => {
    expect(touchHint('reads ICY titles over a second connection')).toBe('reads ICY titles over a second connection')
  })
})

describe('the on-screen keyboard does not change the layout', () => {
  it('a landscape tablet with the keyboard up (window 420 px tall) stays a tablet; a phone held sideways stays a phone', async () => {
    const { viewport, layout } = await import('./mobile')
    viewport.value = { w: 1244, h: 420, coarse: true, sh: 779 }
    expect(layout.value).toBe('tablet')
    viewport.value = { w: 844, h: 390, coarse: true, sh: 390 }
    expect(layout.value).toBe('phone')
    viewport.value = { w: 1280, h: 800, coarse: false }
  })
})
