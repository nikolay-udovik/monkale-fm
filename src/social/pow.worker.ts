// NIP-13 mining off the main thread. Receives an unsigned event, returns its mined tags and timestamp.
// The secret key never comes here: the page signs the result.
import { minePow } from 'nostr-tools/nip13'
import type { UnsignedEvent } from 'nostr-tools/pure'

interface Job {
  id: number
  template: UnsignedEvent
  bits: number
}

self.onmessage = (e: MessageEvent<Job>) => {
  const { id, template, bits } = e.data
  try {
    const mined = minePow(template, bits)
    postMessage({ id, created_at: mined.created_at, tags: mined.tags })
  } catch (err) {
    postMessage({ id, error: String(err) })
  }
}
