// Modal requests as signals. SocialModals renders them; the logic modules set them.
import { signal } from '@preact/signals'

/** Set while the Social mode consent modal is open. `resolve(true)` accepts. */
export const consentRequest = signal<{ resolve: (ok: boolean) => void } | null>(null)

/** Set while the country picker (Settings → Share my country flag) is open. */
export const countryPicker = signal<boolean>(false)

/** A yes/no question with a plain explanation. `resolve(true)` confirms. */
export interface ConfirmRequest {
  title: string
  /** Paragraphs. */
  body: string[]
  yes: string
  resolve: (ok: boolean) => void
}

export const confirmRequest = signal<ConfirmRequest | null>(null)

/** Ask the Listener to confirm; resolves false when cancelled. Only one question is open at a time. */
export function askConfirm(q: Omit<ConfirmRequest, 'resolve'>): Promise<boolean> {
  confirmRequest.value?.resolve(false)
  return new Promise<boolean>((resolve) => {
    confirmRequest.value = {
      ...q,
      resolve: (ok) => {
        confirmRequest.value = null
        resolve(ok)
      },
    }
  })
}
