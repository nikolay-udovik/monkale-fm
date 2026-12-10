import type { NowTrack } from './types'

export function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

export function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

/** `Artist - Title`, or whichever of the two exists. */
export function joinTitle(artist: unknown, title: unknown): string {
  const a = str(artist)
  const t = str(title)
  return a && t ? `${a} - ${t}` : a || t
}

/** An https picture URL (an http one is upgraded: the page never loads plain http), else undefined. */
export function thumbUrl(v: unknown): string | undefined {
  const t = str(v)
  if (!t || t.length > 600 || /[\u0000-\u001f\u007f-\u009f\s]/.test(t)) return undefined
  try {
    const u = new URL(t.replace(/^http:/i, 'https:'))
    return u.protocol === 'https:' && u.hostname ? u.href : undefined
  } catch {
    return undefined
  }
}

export function track(raw: string, thumb?: string): NowTrack {
  return thumb ? { raw, thumb } : { raw }
}

export function hostIs(u: URL, domain: string): boolean {
  return u.hostname === domain || u.hostname.endsWith(`.${domain}`)
}

/** The first path segment, or ''. */
export function firstSegment(u: URL): string {
  return u.pathname.split('/')[1] ?? ''
}
