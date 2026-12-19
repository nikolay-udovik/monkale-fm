// Outbound links in one place. Set GITHUB_URL when the source is published; the buttons enable themselves.
export const GITHUB_URL = 'https://github.com/nikolay-udovik/monkale-fm'

export const GITHUB_SOON = 'source link coming soon'
export const LICENSE_URL = 'https://github.com/nikolay-udovik/monkale-fm/blob/main/LICENSE'

export function openGithub(): void {
  if (GITHUB_URL) window.open(GITHUB_URL, '_blank', 'noopener,noreferrer')
}

export const RADIO_BROWSER_URL = 'https://www.radio-browser.info'
export const ITUNES_URL = 'https://performance-partners.apple.com/search-api'
export const MUSICBRAINZ_URL = 'https://musicbrainz.org'
export const WTFISMYIP_URL = 'https://wtfismyip.com'
export const COVER_ART_ARCHIVE_URL = 'https://coverartarchive.org'
export const WIKIPEDIA_URL = 'https://www.wikipedia.org'
export const NOSTR_URL = 'https://nostr.com'
export const IPFS_URL = 'https://ipfs.tech'
export const PINATA_URL = 'https://pinata.cloud'

export function openUrl(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer')
}
