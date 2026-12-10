// Local QA lab override (dev builds only, set by src/lab). null in normal use; never persisted into settings.
export interface LabConfig {
  /** Replaces `settings.relays` for the Nostr transport. */
  relays?: string[]
}

export let labConfig: LabConfig | null = null

export function setLabConfig(c: LabConfig | null): void {
  labConfig = c
}
