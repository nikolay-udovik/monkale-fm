// Where the page is served from, and what that means for privacy. Pure functions plus two cached facts.
//
// On an IPFS *path* gateway (`https://ipfs.io/ipfs/<cid>/`) every site on that gateway shares one origin, and so one
// localStorage, IndexedDB and Cache Storage. Any other page there can read the Account key and the Favorites. A
// *subdomain* gateway (`https://<cid>.ipfs.dweb.link/`) or an ENS gateway gives each site its own origin.

export interface GatewayInfo {
  kind: 'ipfs' | 'ipns'
  /** The CID or IPNS name as written in the path. */
  id: string
  /** The origin-isolated address of the same content, or null when it cannot be computed. */
  subdomainUrl: string | null
}

export interface LocationLike {
  protocol?: string
  host: string
  hostname?: string
  pathname: string
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const B32 = 'abcdefghijklmnopqrstuvwxyz234567'

function base58Decode(s: string): Uint8Array | null {
  const bytes: number[] = []
  for (const ch of s) {
    let carry = B58.indexOf(ch)
    if (carry < 0) return null
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58
      bytes[i] = carry & 0xff
      carry >>= 8
    }
    while (carry > 0) {
      bytes.push(carry & 0xff)
      carry >>= 8
    }
  }
  for (const ch of s) {
    if (ch !== '1') break
    bytes.push(0)
  }
  return Uint8Array.from(bytes.reverse())
}

function base32Encode(bytes: Uint8Array): string {
  let out = ''
  let bits = 0
  let value = 0
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

/** A CIDv0 (`Qm...`) as the lower-case base32 CIDv1 (`bafy...`) that subdomain gateways need; CIDv1 base32 is kept; else null. */
export function cidToSubdomainLabel(cid: string): string | null {
  if (/^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(cid)) {
    const mh = base58Decode(cid)
    if (!mh || mh.length !== 34) return null
    return 'b' + base32Encode(Uint8Array.from([0x01, 0x70, ...mh]))
  }
  if (/^b[a-z2-7]{20,}$/.test(cid)) return cid
  return null
}

/** An IPNS name as a subdomain label: a base36 key as is; a DNSLink name with dots and dashes escaped; else null. */
export function ipnsToSubdomainLabel(name: string): string | null {
  if (/^k[0-9a-z]{30,}$/.test(name)) return name
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(name)) return name.toLowerCase().replace(/-/g, '--').replace(/\./g, '-')
  return null
}

/** `127.0.0.1:8082` and `localhost:8082` both become `localhost:8082`: the subdomain form of a local node. */
function subdomainHost(loc: LocationLike): string {
  const hostname = (loc.hostname ?? loc.host.replace(/:\d+$/, '')).toLowerCase()
  const port = /:(\d+)$/.exec(loc.host)?.[1]
  if (hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.startsWith('[')) return `localhost${port ? ':' + port : ''}`
  return loc.host.toLowerCase()
}

/** Non-null when the page was opened through a gateway path (`/ipfs/<cid>/...` or `/ipns/<name>/...`). */
export function detectSharedGateway(loc: LocationLike): GatewayInfo | null {
  const m = /^\/(ipfs|ipns)\/([^/?#]+)(\/.*)?$/.exec(loc.pathname)
  if (!m) return null
  const kind = m[1] as 'ipfs' | 'ipns'
  const id = m[2]
  const label = kind === 'ipfs' ? cidToSubdomainLabel(id) : ipnsToSubdomainLabel(id)
  const proto = loc.protocol === 'http:' ? 'http:' : 'https:'
  const subdomainUrl = label ? `${proto}//${label}.${kind}.${subdomainHost(loc)}${m[3] || '/'}` : null
  return { kind, id, subdomainUrl }
}

/** The one-line banner shown on a shared gateway path. */
export function gatewayBanner(g: GatewayInfo): string {
  const where = g.subdomainUrl ?? `of the form <cid>.${g.kind}.<host>`
  return `Opened through a shared gateway path: for privacy, use the subdomain link ${where} or the ENS address.`
}

/** True while the page is inside another page (a frame): clickjacking is possible. */
export function isFramed(): boolean {
  try {
    return typeof window !== 'undefined' && window.top !== window.self
  } catch {
    return true
  }
}

let cached: GatewayInfo | null | undefined

/** The gateway info of this page, or null on an isolated origin. Computed once. */
export function sharedGateway(): GatewayInfo | null {
  if (cached === undefined) cached = typeof location === 'undefined' ? null : detectSharedGateway(location)
  return cached
}

/** Test hook: force the answer (`undefined` recomputes from `location`). */
export function setSharedGatewayForTest(g: GatewayInfo | null | undefined): void {
  cached = g
}

export function onSharedGateway(): boolean {
  return sharedGateway() !== null
}
