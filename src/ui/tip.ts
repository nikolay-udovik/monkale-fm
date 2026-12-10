// The one-time tip shown after the welcome page: the keys, the commands and the help. Spec §28, §29.
import { setStatus } from '../core/store'
import { kv } from '../core/storage'
import { touch } from './mobile'

/** A new key (§28 used `tip-keys`, hint mode `tip-hints`), so everyone who saw an older tip sees this one once more. */
export const TIP_KEYS_KEY = 'mr:v1:tip-keys2'
export const TIP_KEYS_TEXT = 'Tip: ? shows the keys · : opens commands · :help explains everything'

export function tipSeen(): boolean {
  try {
    return kv.getItem(TIP_KEYS_KEY) != null
  } catch {
    return true
  }
}

/** Show the tip once (desktop only: touch screens have no keys to learn). Returns true when it was shown. */
export function showKeysTipOnce(): boolean {
  if (touch.value || tipSeen()) return false
  try {
    kv.setItem(TIP_KEYS_KEY, '1')
  } catch {
    /* private mode: it shows again next time, harmless */
  }
  setStatus(TIP_KEYS_TEXT, 'info')
  return true
}
