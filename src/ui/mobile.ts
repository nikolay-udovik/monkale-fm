// Phone layout switch, shared mobile UI state and the visual-viewport (on-screen keyboard) tracking.
// Pure helpers (isMobileLayout, keyboardIsOpen) are tested; initMobile wires them to the DOM.
import { computed, effect, signal } from '@preact/signals'

/**
 * Touch screens narrower than this (CSS px) get the phone layout: a Fold cover screen (360-412) is a phone, and so is a tablet
 * in split screen (about 620-690: two 300 px columns of 44 px buttons were cramped, user 2026-12-27). An unfolded Fold (760+)
 * stays a tablet.
 */
export const PHONE_MAX_W = 700
/** Pointer-driven windows (a resized desktop browser) keep the phone layout up to this width, as they always did. */
export const NARROW_WINDOW_MAX_W = 760
/** Touch screens from PHONE_MAX_W up to (not including) this width get the tablet layout: an unfolded Fold, a tablet. Wider: desktop. */
export const TABLET_MAX_W = 1280
/** Touch screens this short (px) are a phone held sideways: they keep the compact phone layout whatever the width. */
export const LANDSCAPE_PHONE_MAX_H = 480

/** The on-screen keyboard is considered open when the visual viewport lost more than this many px. */
export const KEYBOARD_MIN_PX = 150

export type LayoutMode = 'phone' | 'tablet' | 'desktop'

/**
 * Which layout to use, from size and pointer (not width alone).
 * - phone: a narrow touch screen, a landscape phone, or a narrow desktop window. Single column, bottom nav, mini rows.
 * - tablet: a wide touch screen (unfolded foldable, tablet). The desktop's two-pane structure with 44 px touch targets,
 *   no hover-only affordances, header tabs and the full player bar.
 * - desktop: everything else. The keyboard console.
 */
export function layoutFor(width: number, height: number, coarse: boolean): LayoutMode {
  if (!coarse) return width <= NARROW_WINDOW_MAX_W ? 'phone' : 'desktop'
  if (width < PHONE_MAX_W) return 'phone'
  if (height <= LANDSCAPE_PHONE_MAX_H && width < TABLET_MAX_W) return 'phone'
  return width < TABLET_MAX_W ? 'tablet' : 'desktop'
}

/** The phone layout (see layoutFor). */
export function isMobileLayout(width: number, coarse: boolean, height = 800): boolean {
  return layoutFor(width, height, coarse) === 'phone'
}

/** True when the visual viewport is much shorter than the tallest one seen: the on-screen keyboard is up. */
export function keyboardIsOpen(baseHeight: number, visualHeight: number): boolean {
  return baseHeight - visualHeight > KEYBOARD_MIN_PX
}

interface Viewport {
  w: number
  h: number
  coarse: boolean
  /**
   * The screen's short side (css px): what tells a phone held sideways from a tablet. Not the window height, which the
   * on-screen keyboard shrinks (`resizes-content`, Android's adjustResize): a landscape tablet with the keyboard up is no
   * phone (user, 2026-12-27: on a Galaxy Tab the layout flipped to the phone one, the search box was rebuilt and the keyboard
   * closed at once). Absent: the window height.
   */
  sh?: number
}

function readViewport(): Viewport {
  if (typeof window === 'undefined') return { w: 1280, h: 800, coarse: false }
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  const sc = typeof screen !== 'undefined' && screen.width > 0 && screen.height > 0 ? Math.min(screen.width, screen.height) : undefined
  return { w: window.innerWidth, h: window.innerHeight, coarse, ...(sc ? { sh: sc } : {}) }
}

export const viewport = signal<Viewport>(readViewport())
/** The layout in use: phone, tablet or desktop. Follows the window live (fold, unfold, rotate, resize). */
export const layout = computed<LayoutMode>(() => layoutFor(viewport.value.w, viewport.value.sh ?? viewport.value.h, viewport.value.coarse))
/** True when the phone layout is active. */
export const mobile = computed(() => layout.value === 'phone')
/** True when the tablet layout is active (a wide touch screen). */
export const tablet = computed(() => layout.value === 'tablet')
/** Touch UI of any size (phone or tablet): no hover affordances, no key labels, finger-sized targets. */
export const touch = computed(() => layout.value !== 'desktop')
/** The on-screen keyboard is open: the bottom bars get out of the way. */
export const keyboardOpen = signal(false)

let inited = false

/** Boot hook: viewport signal, `html.is-mobile` / `is-tablet` / `is-touch`, `--app-h`/`--app-top` for the visual viewport, `html.kb-open`. */
export function initMobile(): void {
  if (inited || typeof window === 'undefined') return
  inited = true
  const root = document.documentElement
  const refresh = () => (viewport.value = readViewport())
  window.addEventListener('resize', refresh)
  window.addEventListener('orientationchange', refresh)
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null
  mq?.addEventListener?.('change', refresh)

  effect(() => {
    root.classList.toggle('is-mobile', mobile.value)
    root.classList.toggle('is-tablet', tablet.value)
    root.classList.toggle('is-touch', touch.value)
    if (!touch.value) {
      root.classList.remove('kb-open')
      root.style.removeProperty('--app-h')
      root.style.removeProperty('--app-top')
      keyboardOpen.value = false
    }
  })
  effect(() => {
    root.classList.toggle('kb-open', keyboardOpen.value && touch.value)
  })

  const vv = window.visualViewport
  if (!vv) return
  let base = vv.height
  let baseW = window.innerWidth
  const onVv = () => {
    if (!touch.peek()) return
    if (window.innerWidth !== baseW) {
      baseW = window.innerWidth
      base = vv.height // rotated: start over
    }
    base = Math.max(base, vv.height)
    keyboardOpen.value = keyboardIsOpen(base, vv.height)
    root.style.setProperty('--app-h', `${Math.round(vv.height)}px`)
    root.style.setProperty('--app-top', `${Math.round(vv.offsetTop)}px`)
  }
  vv.addEventListener('resize', onVv)
  vv.addEventListener('scroll', onVv)
  // Folding or unfolding can flip the layout without a visual-viewport event of its own: measure again, from scratch.
  effect(() => {
    if (!touch.value) return
    base = vv.height
    baseW = window.innerWidth
    onVv()
  })
}
