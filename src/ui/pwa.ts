// Client half of the PWA: service worker registration, update notice, install prompt. Spec §12.
import { installPrompt, updateReady } from '../core/store'
import { log } from '../core/log'
import { refreshStorage, requestPersistence } from '../core/durability'
import { isStandalone } from './install'
import { detectSharedGateway, onSharedGateway } from '../core/origin'

/** Hosts that serve IPFS content through their own service worker (Service Worker Gateways). */
const SW_GATEWAY_HOSTS = ['inbrowser.link', 'inbrowser.dev']

/**
 * Whether our service worker may be registered here. Never on a Service Worker Gateway, and never
 * when another worker already controls the page: registering ours at the same scope would replace
 * the gateway's worker, and the gateway's server alone cannot serve the Release (it answers 4xx/5xx).
 */
export function mayRegisterServiceWorker(hostname: string, controllerScriptUrl: string | null, pathname = ''): boolean {
  // A shared gateway path (/ipfs/<cid>/): every site there shares one Cache Storage, and our activate step would delete theirs.
  if (detectSharedGateway({ host: hostname, hostname, pathname })) return false
  const host = hostname.toLowerCase()
  if (SW_GATEWAY_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return false
  if (controllerScriptUrl) {
    try {
      return new URL(controllerScriptUrl).pathname.endsWith('/sw.js')
    } catch {
      return false
    }
  }
  return true
}

export function initPwa(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    installPrompt.value = e
    log('pwa', 'install prompt available')
  })
  window.addEventListener('appinstalled', () => {
    installPrompt.value = null
    log('pwa', 'installed')
    void requestPersistence() // an installed app escapes eviction; ask the browser to keep the data
  })
  // opened as an installed app: ask for permanent storage (a no-op once granted); otherwise just learn the state
  void refreshStorage().then(() => (isStandalone() ? requestPersistence() : undefined))

  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  if (onSharedGateway()) {
    log('pwa', 'service worker skipped: shared gateway path (the origin belongs to every site on it)')
    return
  }
  const sw = navigator.serviceWorker
  if (!mayRegisterServiceWorker(location.hostname, sw.controller?.scriptURL ?? null, location.pathname)) {
    log('pwa', `service worker skipped: page served by another worker (${sw.controller?.scriptURL ?? location.hostname})`)
    return
  }
  // The first install also fires controllerchange; only a replaced worker is an update.
  const hadController = !!sw.controller
  const markReady = (why: string) => {
    if (!updateReady.value) log('pwa', `new Release ready (${why})`)
    updateReady.value = true
  }
  sw.addEventListener('controllerchange', () => {
    if (hadController) markReady('controllerchange')
  })
  sw.register('./sw.js').then(
    (reg) => {
      log('pwa', `service worker registered, scope ${reg.scope}`)
      reg.addEventListener('updatefound', () => {
        const w = reg.installing
        if (!w) return
        w.addEventListener('statechange', () => {
          if (w.state === 'installed' && sw.controller) markReady('updatefound')
        })
      })
      if (reg.waiting && sw.controller) markReady('waiting')
    },
    (e) => log('pwa', `service worker registration failed: ${String(e)}`, 'warn'),
  )
}
