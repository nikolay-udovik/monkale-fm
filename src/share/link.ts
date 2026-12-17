// Deep links and outbound Station pages: pure helpers.
import type { Station } from '../core/types'
import { shell } from '../core/shell'

/** Where a Shell's links point: a native app has no web address of its own. */
export const SHELL_LINK_BASE = 'https://fm.monkale.io/'

/** Deep link to this Station in the current Release: <origin><path>#station=<uuid> (in a Shell, on fm.monkale.io). */
export function stationLink(station: Pick<Station, 'uuid'>): string {
  const base = shell ? SHELL_LINK_BASE : `${location.origin}${location.pathname}`
  return `${base}#station=${encodeURIComponent(station.uuid)}`
}

const UUID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{5,63}$/

/** The Station uuid in a location hash like `#station=<uuid>` (a `#/station=` or `#!station=` prefix is tolerated), else null. */
export function parseStationHash(hash: string): string | null {
  const m = /^#[/!]?station=([^&]*)/.exec(hash)
  if (!m) return null
  let id: string
  try {
    id = decodeURIComponent(m[1]!)
  } catch {
    return null
  }
  return UUID_RE.test(id) ? id : null
}

/**
 * The Station's page on radio-browser.info: details, change history and stream checks.
 * Verified against the site's route table (`history/:id`, where :id is the stationuuid).
 */
export function radioBrowserUrl(station: Pick<Station, 'uuid'>): string {
  return `https://www.radio-browser.info/history/${encodeURIComponent(station.uuid)}`
}
