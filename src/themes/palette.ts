// Colour maths shared by the Theme registry, the UI and the contract tests. Pure: hex strings in, hex strings or numbers out.
import type { Palette } from '../core/types'

export type BaseTokens = Omit<Palette, 'border' | 'glow'>

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`
}

/** Linear mix: t=0 gives a, t=1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  return rgbToHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t)
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const f = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const [r, g, b] = hexToRgb(hex)
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Text colour for a filled accent background: whichever of bg or white reads better. */
export function onAccent(p: Pick<Palette, 'bg' | 'accent'>): string {
  return contrast(p.bg, p.accent) >= contrast('#ffffff', p.accent) ? p.bg : '#ffffff'
}

/** The default 1 px line colour: a tinted mid-tone between bg and muted, readable without any glow. */
export function deriveBorder(t: Pick<Palette, 'bg' | 'accent' | 'muted'>): string {
  return mix(mix(t.bg, t.accent, 0.3), t.muted, 0.28)
}

export function derivePalette(t: BaseTokens & { border?: string }): Palette {
  return {
    ...t,
    border: t.border ?? deriveBorder(t),
    // `glow` stays in the Palette shape for old callers; nothing draws a glow (spec §18).
    glow: t.accent,
  }
}
