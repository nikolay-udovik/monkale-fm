// Small shared helpers. Keep dependency-free.
import { shell } from './shell'

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number): (...a: A) => void {
  let t: ReturnType<typeof setTimeout> | undefined
  return (...a: A) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...a), ms)
  }
}

/** fetch with a timeout and an optional outer AbortSignal. No Referer and no cookies unless the caller says otherwise. */
export async function fetchWithTimeout(
  input: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs = 8000, signal: outer, ...rest } = init
  const ctrl = new AbortController()
  const onAbort = () => ctrl.abort(outer?.reason)
  outer?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), timeoutMs)
  try {
    return await fetch(input, { referrerPolicy: 'no-referrer', credentials: 'omit', ...rest, signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', onAbort)
  }
}

export function slug(s: string, max = 40): string {
  return (
    s
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max) || 'station'
  )
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/** 'YYYYMMDD-HHMMSS' in local time. */
export function stamp(d = new Date()): string {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`
}

/** 'YYYY-MM-DD' local day key. */
export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** mm:ss or h:mm:ss */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`
}

/** The bytes of a Blob as base64 (no `data:` prefix). */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

/** Download a Blob as a file. Android's Shell has no download manager for blob links: it takes the bytes as base64 and saves them. */
export function downloadBlob(blob: Blob, filename: string): void {
  const sh = shell
  if (sh?.saveFile) {
    // a method call, not a detached function: the Android bridge object needs its `this`
    void blobToBase64(blob).then((b64) => sh.saveFile?.(filename, blob.type, b64), () => undefined)
    return
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Split "Artist - Track" using the legacy separators. */
export function parseArtistTitle(raw: string): { artist: string; track: string } | null {
  const t = raw.trim()
  if (!t) return null
  for (const sep of [' - ', ' — ', ' – ']) {
    const i = t.indexOf(sep)
    if (i > 0) {
      const artist = t.slice(0, i).trim()
      const track = t.slice(i + sep.length).trim()
      if (artist && track) return { artist, track }
    }
  }
  return null
}

export function isChromium(): boolean {
  const uaData = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData
  return !!uaData?.brands?.some((b) => /Chromium|Google Chrome|Microsoft Edge|Brave|Opera/i.test(b.brand))
}
