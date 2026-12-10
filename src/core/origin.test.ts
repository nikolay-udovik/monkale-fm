import { afterEach, describe, expect, it } from 'vitest'
import { cidToSubdomainLabel, detectSharedGateway, gatewayBanner, ipnsToSubdomainLabel, isFramed, setSharedGatewayForTest, sharedGateway } from './origin'
import { kv, memoryOnly, setMemoryOnly } from './storage'

const V0 = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG'
const V0_AS_V1 = 'bafybeie5nqv6kd3qnfjupgvz34woh3oksc3iau6abmyajn7qvtf6d2ho34'
const V1 = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'

const loc = (pathname: string, host = 'ipfs.io', protocol = 'https:') => ({ protocol, host, hostname: host.replace(/:\d+$/, ''), pathname })

describe('H2: shared gateway path detection', () => {
  it('detects /ipfs/<cid>/ and /ipns/<name>/ on any host', () => {
    expect(detectSharedGateway(loc(`/ipfs/${V1}/`))).toMatchObject({ kind: 'ipfs', id: V1 })
    expect(detectSharedGateway(loc(`/ipfs/${V1}`))).not.toBeNull()
    expect(detectSharedGateway(loc(`/ipfs/${V1}/sub/page.html`, 'x.mypinata.cloud'))).not.toBeNull()
    expect(detectSharedGateway(loc('/ipns/k51qzi5uqu5dlvj2baxnqndepeb86cbk3ng7n3i46uzyxzyqj2xjonzllnv0v8/', 'dweb.link'))).toMatchObject({ kind: 'ipns' })
    expect(detectSharedGateway(loc(`/ipfs/${V1}/`, '127.0.0.1:8082', 'http:'))).not.toBeNull()
  })

  it('does not trigger on isolated origins', () => {
    expect(detectSharedGateway(loc('/', `${V1}.ipfs.dweb.link`))).toBeNull()
    expect(detectSharedGateway(loc('/', 'monkale.eth.limo'))).toBeNull()
    expect(detectSharedGateway(loc('/index.html', '127.0.0.1:4173', 'http:'))).toBeNull()
    expect(detectSharedGateway(loc('/app/ipfs/x/'))).toBeNull()
    expect(detectSharedGateway(loc('/ipfsx/abc/'))).toBeNull()
    expect(detectSharedGateway(loc('/ipfs/'))).toBeNull()
  })

  it('computes the <cid>.ipfs.<host> subdomain link, keeping the rest of the path', () => {
    expect(detectSharedGateway(loc(`/ipfs/${V1}/`))?.subdomainUrl).toBe(`https://${V1}.ipfs.ipfs.io/`)
    expect(detectSharedGateway(loc(`/ipfs/${V1}/a/b`, 'dweb.link'))?.subdomainUrl).toBe(`https://${V1}.ipfs.dweb.link/a/b`)
    expect(detectSharedGateway(loc(`/ipfs/${V1}/`, '127.0.0.1:8082', 'http:'))?.subdomainUrl).toBe(`http://${V1}.ipfs.localhost:8082/`)
  })

  it('turns a CIDv0 into the base32 CIDv1 subdomain gateways need', () => {
    expect(cidToSubdomainLabel(V0)).toBe(V0_AS_V1)
    expect(cidToSubdomainLabel(V1)).toBe(V1)
    expect(cidToSubdomainLabel('not-a-cid')).toBeNull()
    expect(detectSharedGateway(loc(`/ipfs/${V0}/`, 'dweb.link'))?.subdomainUrl).toBe(`https://${V0_AS_V1}.ipfs.dweb.link/`)
  })

  it('escapes DNSLink names for ipns subdomains and gives null for unknown ids', () => {
    expect(ipnsToSubdomainLabel('my-site.example.com')).toBe('my--site-example-com')
    expect(detectSharedGateway(loc('/ipns/12D3KooWxyz/'))?.subdomainUrl).toBeNull()
  })

  it('banner names the subdomain link and the ENS address', () => {
    const g = detectSharedGateway(loc(`/ipfs/${V1}/`, 'dweb.link'))!
    const t = gatewayBanner(g)
    expect(t).toBe(`Opened through a shared gateway path: for privacy, use the subdomain link https://${V1}.ipfs.dweb.link/ or the ENS address.`)
    expect(gatewayBanner({ ...g, subdomainUrl: null })).toContain('<cid>.ipfs.<host>')
  })

  it('the page itself is not on a gateway path in tests; the answer can be forced', () => {
    setSharedGatewayForTest(undefined)
    expect(sharedGateway()).toBeNull()
    setSharedGatewayForTest({ kind: 'ipfs', id: V1, subdomainUrl: null })
    expect(sharedGateway()?.id).toBe(V1)
    setSharedGatewayForTest(undefined)
  })

  it('isFramed is false for a top-level page', () => {
    expect(isFramed()).toBe(false)
  })
})

describe('H2: storage on a shared origin is memory only', () => {
  afterEach(() => {
    setMemoryOnly(null)
    setSharedGatewayForTest(undefined)
    localStorage.clear()
  })

  it('follows the detected gateway and never touches localStorage', () => {
    setSharedGatewayForTest({ kind: 'ipfs', id: V1, subdomainUrl: null })
    expect(memoryOnly()).toBe(true)
    kv.setItem('mr:v1:probe', 'x')
    expect(kv.getItem('mr:v1:probe')).toBe('x')
    expect(localStorage.getItem('mr:v1:probe')).toBeNull()
    kv.removeItem('mr:v1:probe')
    expect(kv.getItem('mr:v1:probe')).toBeNull()
  })

  it('writes through to localStorage on an isolated origin', () => {
    setSharedGatewayForTest(null)
    expect(memoryOnly()).toBe(false)
    kv.setItem('mr:v1:probe', 'y')
    expect(localStorage.getItem('mr:v1:probe')).toBe('y')
  })
})
