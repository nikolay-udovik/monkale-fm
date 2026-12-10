// The Account: one Nostr key generated in this browser on first visit. It signs Presence and chat, and seeds the
// Persona (generated name, avatar and `#tag`). There is no login and no other kind of Account.
//
// Linkability (audit H1): the key is the only thing that ties a Listener's events together, so it can be replaced.
// `newPersona()` swaps it for a fresh one. Nothing is ever published that links an old key to a new one.
//
// Shared gateway paths (audit H2): the origin is shared with other sites, so no Account is created or loaded there.
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { bytesToHex, hexToBytes } from 'nostr-tools/utils'
import { account } from '../core/store'
import { readJSON, writeJSON } from '../core/persist'
import { kv } from '../core/storage'
import { onSharedGateway } from '../core/origin'
import { sanitizeAccountRecord, type AccountRecord } from '../core/sanitize'
import type { Signer } from './transport'
import { personaLabel, sanitizeNick } from './labels'

/** Storage key of the Account. The name is historic and kept so existing Personas survive. */
export const ACCOUNT_KEY = 'mr:v1:guest'

/** Keys of removed features (Wallet session keys, ENS cache). Deleted at boot. */
const RETIRED_KEYS = ['mr:v1:wallet', 'mr:v1:ens']

/** The stored Account, once loaded. Null until needed (and never loaded on a shared gateway). */
let record: AccountRecord | null = null
let signer: Signer | null = null

function freshRecord(): AccountRecord {
  return { sk: bytesToHex(generateSecretKey()), createdAt: Date.now() }
}

function load(): AccountRecord {
  const g = sanitizeAccountRecord(readJSON<unknown>(ACCOUNT_KEY, null))
  if (g) return g
  const fresh = freshRecord()
  writeJSON(ACCOUNT_KEY, fresh)
  return fresh
}

function active(): AccountRecord {
  return (record ??= load())
}

function save(): void {
  if (record) writeJSON(ACCOUNT_KEY, record)
}

/** The key that signs Social mode events. Throws on a shared gateway path, where there is no Account. */
export function getSigner(): Signer {
  if (onSharedGateway()) throw new Error('no Account on a shared gateway path')
  if (!signer) initAccount()
  return signer as Signer
}

function publish(): void {
  const rec = active()
  const sk = hexToBytes(rec.sk)
  const pubkey = getPublicKey(sk)
  signer = { sk, pubkey, nick: rec.nick }
  account.value = { pubkey, label: personaLabel(pubkey, rec.nick), nick: rec.nick }
}

/** Boot hook: load or create the Account and set the `account` signal. Does nothing on a shared gateway path. */
export function initAccount(): void {
  if (onSharedGateway()) {
    account.value = null
    return
  }
  for (const k of RETIRED_KEYS) {
    try {
      kv.removeItem(k)
    } catch {
      /* storage unavailable */
    }
  }
  record = load()
  publish()
}

/**
 * Replace the Account key with a new one. The old name and avatar are gone for good (unless a backup holds the key).
 * Publishes nothing, so nothing links the old Persona to the new one. Social mode reconnects under the new key.
 */
export function newPersona(): boolean {
  if (onSharedGateway()) return false
  const fresh = freshRecord()
  record = fresh
  writeJSON(ACCOUNT_KEY, fresh)
  publish()
  return true
}

/** The Persona a key makes, for showing before it is restored. Null when `raw` is not an Account record. */
export function personaOfAccount(raw: unknown): { pubkey: string; label: string; nick?: string } | null {
  const rec = sanitizeAccountRecord(raw)
  if (!rec) return null
  const pubkey = getPublicKey(hexToBytes(rec.sk))
  return { pubkey, label: personaLabel(pubkey, rec.nick), nick: rec.nick }
}

/** Set the nickname (24 characters, no control characters). Empty clears it and brings the generated name back. */
export function setNick(nick: string): void {
  if (onSharedGateway()) return
  const rec = active()
  const n = sanitizeNick(nick)
  rec.nick = n || undefined
  save()
  publish()
}
