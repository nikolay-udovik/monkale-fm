// Small text formatters for the UI.

/** "just now", "5m ago", "3h ago", "2d ago", "4w ago". */
export function relTime(then: number, now: number): string {
  const s = Math.max(0, Math.floor((now - then) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24)
  if (d < 14) return `${d}d ago`
  return `${Math.round(d / 7)}w ago`
}

/** "128k" or "" */
export function kbps(n?: number): string {
  return n && n > 0 ? `${n}k` : ''
}

/** 12345 -> "12.3k" */
export function compact(n?: number): string {
  if (n == null) return ''
  if (n < 1000) return String(n)
  if (n < 10_000) return `${(n / 1000).toFixed(1)}k`
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

export function pad(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length)
}

export function hms(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => (n < 10 ? `0${n}` : String(n))
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function shortKey(hex: string): string {
  return hex.length > 12 ? `${hex.slice(0, 6)}…${hex.slice(-4)}` : hex
}

/** Settings hints are written for the keyboard ("Enter opens its site"); on a touch screen say what a tap does. */
export function touchHint(hint: string): string {
  return hint
    .replace(/[.,]? ?Enter opens its site/g, '. Tap opens its site')
    .replace(/Enter opens the Equalizer section, h\/l switch it on or off/g, 'Tap opens the Equalizer section')
    .replace(/Enter edits, x removes/g, 'Tap to edit; × removes')
    .replace(/Enter or x unmutes/g, 'Tap unmutes')
    .replace(/ · h\/l auto or off · Enter picks/g, ' · tap to pick a country, auto or off')
    .replace(/\s+/g, ' ')
    .trim()
}
