// One-line notices about where the page runs: a shared IPFS gateway path (the origin belongs to every site there), or a frame.
import { gatewayBanner, isFramed, sharedGateway } from '../core/origin'

export function GatewayBanner() {
  const g = sharedGateway()
  const framed = isFramed()
  if (!g && !framed) return null
  return (
    <div class="mr-banner" role="note">
      {g &&
        (g.subdomainUrl ? (
          <div>
            Opened through a shared gateway path: for privacy, use the subdomain link{' '}
            <a href={g.subdomainUrl} rel="noopener noreferrer">
              {g.subdomainUrl}
            </a>{' '}
            or the ENS address. Social mode is off and nothing is saved here.
          </div>
        ) : (
          <div>{gatewayBanner(g)} Social mode is off and nothing is saved here.</div>
        ))}
      {framed && <div>This page is inside a frame: Social mode and Account key export are off. Open it in its own tab.</div>}
    </div>
  )
}
