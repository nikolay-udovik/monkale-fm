// The Shell's update line: the native apps do not get a new Release from a service worker, so they ask GitHub for the latest one.
import { signal } from '@preact/signals'
import { shell } from '../core/shell'
import { fetchWithTimeout } from '../core/util'
import { log } from '../core/log'
import { setStatus } from '../core/store'
import { copyText } from './actions'

const LATEST_URL = 'https://api.github.com/repos/nikolay-udovik/monkale-fm/releases/latest'
/** How often an open app asks again. */
export const CHECK_MS = 6 * 3600_000

/** The newer Release the Shell can update to (`r643`), or null. */
export const shellUpdate = signal<string | null>(null)

/** The number in a Release tag `r<N>`, else null. */
export function releaseNumber(tag: unknown): number | null {
  const m = typeof tag === 'string' ? /^r(\d+)$/.exec(tag) : null
  return m ? Number(m[1]) : null
}

/** Ask for the latest Release once. Every failure is silent (offline, rate limit, odd answer): there is just no update line. */
export async function checkShellUpdate(): Promise<void> {
  if (!shell) return
  try {
    const res = await fetchWithTimeout(shell.updateUrl ?? LATEST_URL, { headers: { Accept: 'application/vnd.github+json' } })
    if (!res.ok) return
    const tag = ((await res.json()) as { tag_name?: unknown }).tag_name
    const latest = releaseNumber(tag)
    const own = releaseNumber(shell.release)
    if (latest === null || own === null || latest <= own) return
    if (shellUpdate.value !== tag) log('pwa', `Release ${tag as string} is available (this is ${shell.release})`)
    shellUpdate.value = tag as string
  } catch (e) {
    log('pwa', `update check failed: ${String(e)}`, 'debug')
  }
}

/** The button text: `r643 available · brew upgrade --cask monkale-fm` (desktop) or `r643 available · update` (Android). */
export function updateLabel(release: string): string {
  return `${release} available · ${shell?.platform === 'android' ? 'update' : shell?.updateHint || 'update'}`
}

/** Click: desktop copies the update command; Android starts the native updater. */
export async function runShellUpdate(): Promise<void> {
  const rel = shellUpdate.value
  if (!shell || !rel) return
  if (shell.platform === 'android' && shell.update) {
    shell.update(rel)
    return
  }
  if (!shell.updateHint) return
  const ok = await copyText(shell.updateHint)
  setStatus(ok ? `copied: ${shell.updateHint}` : `run: ${shell.updateHint}`, ok ? 'ok' : 'warn')
}

let timer: ReturnType<typeof setInterval> | undefined

/** Boot: check now and every 6 h. Nothing in a browser. */
export function initShellUpdate(): void {
  if (!shell || timer) return
  void checkShellUpdate()
  timer = setInterval(() => void checkShellUpdate(), CHECK_MS)
}
