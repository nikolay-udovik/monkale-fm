// The native Shell (the Electron desktop app, the Android app): it defines `window.monkaleShell` before this script runs.
// In a browser it is absent, `shell` is null, and every Shell-only change in the app is skipped.

export interface MonkaleShell {
  platform: 'desktop' | 'android'
  /** The build's own Release, `r642`. */
  release: string
  /** How this install updates, shown in the update line. Desktop: `brew upgrade --cask monkale-fm`; Android: '' (it has `update`). */
  updateHint: string
  /** Android only: save bytes as a user-visible file (Downloads). base64 keeps the bridge string-only. */
  saveFile?(filename: string, mime: string, base64: string): void
  /** Android only: download and install the given Release's APK (native checks the checksum). */
  update?(release: string): void
  /** Desktop only: bring the app's window to the front (a click on a chat notification). */
  focus?(): void
  /** Overrides the "latest Release" URL (tests only). */
  updateUrl?: string
}

function read(): MonkaleShell | null {
  if (typeof window === 'undefined') return null
  const s = (window as { monkaleShell?: unknown }).monkaleShell
  if (!s || typeof s !== 'object') return null
  const p = (s as { platform?: unknown }).platform
  return p === 'desktop' || p === 'android' ? (s as MonkaleShell) : null
}

/** The Shell this page runs in, or null in a browser. Read once. */
export const shell: MonkaleShell | null = read()
export const isShell: boolean = shell !== null
