// First-run welcome page: version gate and acceptance. The text lives in Disclaimer.tsx.
import { signal } from '@preact/signals'
import { disclaimerOpen, setStatus, settings } from '../core/store'
import { readJSON, writeJSON } from '../core/persist'
import { requestPersistence } from '../core/durability'
import { hasConsent, recordConsent, socialBlockedReason } from '../social'
import { showKeysTipOnce } from './tip'
import { openSettingsSection } from './actions'

/** Bump to show the disclaimer again to everyone. */
export const DISCLAIMER_VERSION = 11
export const DISCLAIMER_KEY = 'mr:v1:disclaimer'

/** True when the stored acceptance is older than DISCLAIMER_VERSION. */
export function needsDisclaimer(stored: unknown = readJSON<unknown>(DISCLAIMER_KEY, 0)): boolean {
  return typeof stored !== 'number' || !(stored >= DISCLAIMER_VERSION)
}

/** The Social mode toggle on the welcome page; null until the Listener touches it (then it mirrors the setting). */
export const welcomeSocial = signal<boolean | null>(null)
/** The "how it works" dropdown on the welcome page. It opens by itself when the toggle goes on. */
export const welcomeReadmeOpen = signal(false)

/** Status line after the welcome page when Social mode was turned on there. */
export const SOCIAL_JUMP_TEXT = 'Social mode is on · set your name and flag here'

export const welcomeSocialOn = (): boolean => welcomeSocial.value ?? settings.value.socialEnabled

/** Flip the toggle. Turning it on opens the readme: the public details are then in view, which is the consent. */
export function toggleWelcomeSocial(): void {
  const on = !welcomeSocialOn()
  welcomeSocial.value = on
  if (on) welcomeReadmeOpen.value = true
}

/** "I agree" applies the toggle. On means the Listener saw the readme and consented: store it and turn Social mode on. True when it just went on. */
function applyWelcomeSocial(): boolean {
  const want = welcomeSocial.peek()
  welcomeSocial.value = null
  welcomeReadmeOpen.value = false
  if (want === null || want === settings.peek().socialEnabled) return false
  if (!want) {
    settings.value = { ...settings.peek(), socialEnabled: false }
  } else if (socialBlockedReason() === null) {
    if (!hasConsent()) recordConsent()
    settings.value = { ...settings.peek(), socialEnabled: true }
    return true
  }
  return false
}

export function acceptDisclaimer(): void {
  const socialTurnedOn = applyWelcomeSocial()
  // inside the click: Firefox asks for permanent storage only on a user gesture
  void requestPersistence()
  writeJSON(DISCLAIMER_KEY, DISCLAIMER_VERSION)
  disclaimerOpen.value = false
  if (socialTurnedOn) {
    // the Listener chose Social mode: take them to its Settings section to set the name and flag before going on
    openSettingsSection('social')
    setStatus(SOCIAL_JUMP_TEXT, 'ok')
  } else showKeysTipOnce()
}
