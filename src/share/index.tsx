// Share a Station: link, QR, Web Share, radio-browser.info; deep links. Owner: shell agent. Spec §17.
import { computed, effect, signal, untracked } from '@preact/signals'
import type { Station } from '../core/types'
import { activeTab, nowPlaying, setStatus } from '../core/store'
import { log } from '../core/log'
import { stationsByUuid } from '../api'
import { renderQrText } from '../data/logic'
import { Modal } from '../ui/kit'
import { copyText } from '../ui/actions'
import { openUrl } from '../ui/links'
import { parseStationHash, radioBrowserUrl, stationLink } from './link'
import './share.css'

export { stationLink, parseStationHash, radioBrowserUrl }

/**
 * The Station a deep link (#station=<uuid>) opened. The Station page shows it with a big ▶ Play and seeded pixel art:
 * no favicon is requested and no stream is contacted until the Listener presses play, because a link can come from
 * anyone and the Station's favicon and stream hosts are chosen by whoever registered the Station. A deep link NEVER
 * autoplays, not on a fresh page and not in a tab the Listener has already used. Cleared once another Station plays.
 */
export const previewStation = signal<Station | null>(null)
const playingUuid = computed(() => nowPlaying.value.station?.uuid ?? '')

/** The Station the share sheet is open for. */
export const shareTarget = signal<Station | null>(null)

/** Open the share sheet for a Station (link, QR, native share, radio-browser.info). */
export function openShare(station: Station): void {
  shareTarget.value = station
}

export function closeShare(): void {
  shareTarget.value = null
}

/** What a copied link says: one line naming the Station, then the link (a messenger adds its preview under it). */
export function shareText(station: Pick<Station, 'uuid' | 'name'>): string {
  const name = station.name.trim() || 'this station'
  return `Listen to ${name} on monkale-fm: ${stationLink(station)}`
}

/** Copy a Station's link, with a line naming it. */
export async function copyStationLink(station: Station): Promise<boolean> {
  const ok = await copyText(shareText(station))
  setStatus(ok ? `link copied: ${station.name.trim()}` : 'copy failed', ok ? 'ok' : 'error')
  return ok
}

/** Fetch the Station for a link and show it. Returns false when it is gone. */
export async function openStationLink(uuid: string): Promise<boolean> {
  try {
    const st = (await stationsByUuid([uuid]))[0]
    if (!st) {
      setStatus('That Station is no longer listed in Radio Browser', 'warn')
      return false
    }
    activeTab.value = 'station'
    // Never autoplay: show the Station and wait for an explicit ▶ (or Enter on the Station page).
    previewStation.value = nowPlaying.peek().station?.uuid === st.uuid ? null : st
    return true
  } catch (e) {
    log('app', `deep link failed: ${String(e)}`, 'error')
    setStatus('Could not open the shared Station (is Radio Browser reachable?)', 'error')
    return false
  }
}

function clearHash(): void {
  try {
    history.replaceState(null, '', `${location.pathname}${location.search}`)
  } catch {
    location.hash = ''
  }
}

let inited = false

/** Boot hook: handle #station=<uuid> deep links, at boot and when the hash changes later. */
export function initShare(): void {
  if (inited) return
  inited = true
  // A pending preview ends when the playing Station changes (a different Station starts, or the preview itself plays).
  // Only the uuid is tracked, so ticks of the player state do not clear a preview set while another Station plays.
  effect(() => {
    if (playingUuid.value) untracked(() => (previewStation.value = null))
  })
  const handle = () => {
    const uuid = parseStationHash(location.hash)
    if (!uuid) return
    clearHash()
    void openStationLink(uuid)
  }
  handle()
  window.addEventListener('hashchange', handle)
}

/** The share sheet modal; mounted once by the shell. */
export function ShareSheet() {
  const st = shareTarget.value
  if (!st) return null
  const link = stationLink(st)
  const qr = (() => {
    try {
      return renderQrText(link, 'M', 2)
    } catch {
      return null
    }
  })()
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const name = st.name.trim() || '(unnamed)'
  return (
    <Modal title="Share Station" onClose={closeShare}>
      <div class="mr-share">
        <div class="mr-share__name">{name}</div>
        <div class="mr-share__link">
          <input class="mr-share__input" readOnly value={link} aria-label="Station link" onFocus={(e) => e.currentTarget.select()} />
          <button class="mr-share__btn" onClick={() => void copyStationLink(st)}>
            Copy link
          </button>
        </div>
        {qr && (
          <div class="mr-share__qr-wrap">
            <pre class="mr-share__qr" aria-label={`QR code for the link to ${name}`}>
              {qr.lines.join('\n')}
            </pre>
          </div>
        )}
        <div class="mr-share__actions">
          {canShare && (
            <button
              class="mr-share__btn"
              onClick={() => {
                navigator.share({ title: name, text: `Listen to ${name} on monkale-fm`, url: link }).catch(() => {
                  // cancelled by the Listener, or not allowed: nothing to report
                })
              }}
            >
              Share…
            </button>
          )}
          <button class="mr-share__btn" onClick={() => openUrl(radioBrowserUrl(st))}>
            Open on radio-browser.info
          </button>
          <button class="mr-share__btn" onClick={closeShare}>
            Close
          </button>
        </div>
        <div class="tone-muted">Opening the link shows the Station with a Play button. Nothing plays and no picture is fetched until you press play.</div>
      </div>
    </Modal>
  )
}
