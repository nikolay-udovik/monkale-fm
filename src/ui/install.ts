// "Install it as an app": what to tell the Listener, by platform. The pure parts are tested.
import { readJSON, writeJSON } from '../core/persist'
import { installPrompt } from '../core/store'
import { isShell } from '../core/shell'

/** The plain instruction shown in the disclaimer, Settings -> About and the one-time hint. */
export const INSTALL_TEXT =
  'Install it as an app: on your phone, open your browser menu and choose Install app / Add to Home Screen (on iPhone: Share → Add to Home Screen). It then opens full-screen like a native app.'
export const INSTALL_IOS_TEXT = 'Tap the Share button, then Add to Home Screen. It then opens full-screen like a native app.'

export const INSTALL_HINT_KEY = 'mr:v1:installHint'

export type InstallMode = 'standalone' | 'prompt' | 'ios' | 'manual'

interface Env {
  ua: string
  platform?: string
  maxTouchPoints?: number
}

/** iPhone, iPad and iPadOS (which reports itself as a Mac with a touch screen). */
export function isIOS(env: Env): boolean {
  if (/iPad|iPhone|iPod/.test(env.ua)) return true
  return env.platform === 'MacIntel' && (env.maxTouchPoints ?? 0) > 1
}

/** Safari on iOS, where Install is Share -> Add to Home Screen. Other iOS browsers (Chrome, Firefox) cannot install; they use the same menu in recent iOS. */
export function isIOSSafari(env: Env): boolean {
  return isIOS(env) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(env.ua)
}

/** Which install path applies. `prompt` means beforeinstallprompt fired (Android Chrome, desktop Chromium). A native Shell counts as installed. */
export function installMode(x: { standalone: boolean; hasPrompt: boolean; ios: boolean; shell?: boolean }): InstallMode {
  if (x.standalone || x.shell) return 'standalone'
  if (x.hasPrompt) return 'prompt'
  if (x.ios) return 'ios'
  return 'manual'
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
}

function env(): Env {
  return { ua: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints }
}

export function currentInstallMode(): InstallMode {
  return installMode({ shell: isShell, standalone: isStandalone(), hasPrompt: installPrompt.value != null, ios: isIOSSafari(env()) })
}

/** Ask the browser to install (Android Chrome). Returns false when no prompt is available. */
export async function promptInstall(): Promise<boolean> {
  const ev = installPrompt.value as (Event & { prompt?: () => Promise<void> }) | null
  if (!ev || typeof ev.prompt !== 'function') return false
  installPrompt.value = null
  await ev.prompt()
  return true
}

export function installHintSeen(): boolean {
  return readJSON<boolean>(INSTALL_HINT_KEY, false) === true
}

export function dismissInstallHint(): void {
  writeJSON(INSTALL_HINT_KEY, true)
}
