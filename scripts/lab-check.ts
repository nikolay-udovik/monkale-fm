// Local QA lab self-check: a Nostr relay round trip against the local relay.
// Run: bun scripts/lab-check.ts   (needs `task lab:up`)
import { finalizeEvent, generateSecretKey, getPublicKey, type Event } from 'nostr-tools/pure'
import { LAB_RELAY } from '../src/lab/config'

let failed = 0
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const guard = async (name: string, fn: () => Promise<void>) => {
  try {
    await fn()
  } catch (e) {
    check(name, false, String((e as Error)?.message ?? e).slice(0, 200))
  }
}

function relayRoundTrip(): Promise<{ stored: boolean; replayed: boolean; ephemeralNotStored: boolean; badSigRejected: boolean }> {
  const sk = generateSecretKey()
  const now = Math.floor(Date.now() / 1000)
  const mk = (kind: number, content: string, extra: string[][] = [], at = now) => finalizeEvent({ kind, content, created_at: at, tags: [['d', 'lab-check'], ['t', 'monkale-radio'], ...extra] }, sk)
  const e1 = mk(30315, 'lab check 1', [], now - 5)
  const e2 = mk(30315, 'lab check 2', [], now)
  const eph = mk(20001, 'ephemeral')
  const bad = { ...mk(30315, 'bad'), content: 'tampered' }
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(LAB_RELAY)
    const oks = new Map<string, { ok: boolean; msg: string }>()
    const out = { stored: false, replayed: false, ephemeralNotStored: false, badSigRejected: false }
    let phase: 'publish' | 'query' | 'done' = 'publish'
    let got: Event[] = []
    let gotEph = false
    const timer = setTimeout(() => reject(new Error('relay round trip timed out')), 8000)
    ws.onerror = () => reject(new Error(`cannot connect to ${LAB_RELAY}`))
    ws.onopen = () => {
      for (const e of [e1, e2, eph, bad]) ws.send(JSON.stringify(['EVENT', e]))
    }
    ws.onmessage = (m) => {
      const msg = JSON.parse(String(m.data)) as unknown[]
      if (msg[0] === 'OK') {
        oks.set(msg[1] as string, { ok: msg[2] as boolean, msg: String(msg[3]) })
        if (oks.size === 4 && phase === 'publish') {
          phase = 'query'
          ws.send(JSON.stringify(['REQ', 'q', { kinds: [30315, 20001], authors: [getPublicKey(sk)], '#t': ['monkale-radio'] }]))
        }
      } else if (msg[0] === 'EVENT') {
        const ev = msg[2] as Event
        if (ev.kind === 20001) gotEph = true
        else got.push(ev)
      } else if (msg[0] === 'EOSE' && phase === 'query') {
        phase = 'done'
        out.stored = oks.get(e1.id)?.ok === true && oks.get(e2.id)?.ok === true && got.some((e) => e.id === e2.id)
        out.replayed = got.length === 1 && got[0].id === e2.id // parameterised replaceable: only the newest survives
        out.ephemeralNotStored = oks.get(eph.id)?.ok === true && !gotEph
        out.badSigRejected = oks.get(bad.id)?.ok === false
        clearTimeout(timer)
        ws.close()
        resolve(out)
      }
    }
  })
}

await guard('relay', async () => {
  const r = await relayRoundTrip()
  check('relay stores a kind 30315 t=monkale-radio and returns it on REQ', r.stored)
  check('relay replaces parameterised-replaceable events (newest only)', r.replayed)
  check('relay accepts but does not store ephemeral kinds', r.ephemeralNotStored)
  check('relay rejects a bad signature', r.badSigRejected)
  const info = await fetch(LAB_RELAY.replace('ws:', 'http:'), { headers: { accept: 'application/nostr+json' } }).then((x) => x.json() as Promise<{ supported_nips?: number[] }>)
  check('NIP-11 info document', Array.isArray(info.supported_nips) && info.supported_nips.includes(11))
})

console.log(failed ? `\n${failed} check(s) FAILED` : '\nlab check: all good')
process.exit(failed ? 1 : 0)
