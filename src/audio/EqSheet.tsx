// The EQ on a phone: a full-screen sheet over any page, opened by a tap on the small live bars of the player (the EQ shapes what
// those bars show). Few Listeners touch the EQ, so it takes no room on the pages themselves. ✕ or Esc closes it.
import { signal } from '@preact/signals'
import { useEffect } from 'preact/hooks'
import { eq } from '../core/store'
import { EqView, eqLabel } from './EqView'

export const eqSheetOpen = signal(false)

export function EqSheet() {
  const open = eqSheetOpen.value
  // Esc closes it from any page: caught before the page's own keys.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      eqSheetOpen.value = false
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])
  if (!open) return null
  const close = () => (eqSheetOpen.value = false)
  return (
    <div class="mr-eqsheet" role="dialog" aria-label="Equalizer">
      <div class="mr-eqsheet__head">
        <span class="tone-accent">EQUALIZER</span>
        <span class="tone-muted">
          {eq.value.enabled ? 'on' : 'off'} · {eqLabel()}
        </span>
        <button class="mr-btn mr-eqsheet__x" aria-label="Close the equalizer" onClick={close}>
          ✕ close EQ
        </button>
      </div>
      <div class="mr-eqsheet__body">
        <EqView />
      </div>
    </div>
  )
}
