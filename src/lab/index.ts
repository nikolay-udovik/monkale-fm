// Local QA lab: points the Nostr transport at the local relay on 127.0.0.1 (scripts/lab-relay.ts), so Social mode can be
// tested with no public relays. Loaded only by `import('./lab')` in main.tsx behind `import.meta.env.DEV` and `?lab`,
// so production builds never contain it.
import { setLabConfig } from '../core/lab'
import { setStatus } from '../core/store'
import { LAB_RELAY } from './config'

setLabConfig({ relays: [LAB_RELAY] })
if (!document.title.startsWith('[LAB]')) document.title = `[LAB] ${document.title}`
setStatus('[LAB] local Nostr relay active', 'warn')
console.info(`[LAB] active. Nostr relays replaced by ${LAB_RELAY}`)
