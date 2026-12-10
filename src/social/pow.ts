// Mining client. `?worker&inline` makes Vite embed the worker as a blob, so the single-file build stays one file.
import { minePow } from 'nostr-tools/nip13'
import type { UnsignedEvent } from 'nostr-tools/pure'
import PowWorker from './pow.worker?worker&inline'

export interface Mined {
  created_at: number
  tags: string[][]
}

let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { ok: (m: Mined) => void; fail: (e: Error) => void }>()

function getWorker(): Worker | null {
  if (worker) return worker
  try {
    const w = new PowWorker()
    w.onmessage = (e: MessageEvent<{ id: number; created_at?: number; tags?: string[][]; error?: string }>) => {
      const j = waiting.get(e.data.id)
      if (!j) return
      waiting.delete(e.data.id)
      if (e.data.error || !e.data.tags) j.fail(new Error(e.data.error ?? 'mining failed'))
      else j.ok({ created_at: e.data.created_at as number, tags: e.data.tags })
    }
    w.onerror = () => {
      for (const j of waiting.values()) j.fail(new Error('worker error'))
      waiting.clear()
      worker = null
    }
    worker = w
  } catch {
    worker = null
  }
  return worker
}

/** Mine `template` to `bits` leading zero bits in a worker; falls back to the main thread if no worker runs. */
export async function minePowAsync(template: UnsignedEvent, bits: number): Promise<Mined> {
  const w = getWorker()
  if (w) {
    try {
      return await new Promise<Mined>((ok, fail) => {
        const id = nextId++
        waiting.set(id, { ok, fail })
        w.postMessage({ id, template, bits })
      })
    } catch {
      /* fall through to the main thread */
    }
  }
  const m = minePow({ ...template, tags: [...template.tags] }, bits)
  return { created_at: m.created_at, tags: m.tags }
}

export function disposePowWorker(): void {
  worker?.terminate()
  worker = null
  waiting.clear()
}
