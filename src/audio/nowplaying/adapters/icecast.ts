// Icecast (generic): `<origin>/status-json.xsl`, the source whose `listenurl` path is the stream's mount.
// Verified 2026-12-10: https://icecast.anon.fm/status-json.xsl, https://dancewave.online/status-json.xsl and
// https://secure.live-streams.nl/status-json.xsl answer 200 JSON with `access-control-allow-origin: *`; about a fifth of the
// https Stations tried (124 of 600 origins) have it, many with the allow-origin set to the asking origin. The rest 404 or
// lack CORS, which is why the caller tries each origin once and remembers the failure.
// `listenurl` carries the server's own host and port (`http://icecast.anon.fm:8000/radio-low.mp3`): only the path counts.
// A source has `title`, in Icecast 2.5 sometimes `artist` too; `yp_currently_playing` is `Artist - Title`.
import type { Adapter } from '../types'
import { hostIs, isRecord, joinTitle, str, track } from '../util'

/** Hosts of the named providers: never an Icecast origin of their own. */
const PROVIDER_DOMAINS = ['radiojar.com', 'radio.co', 'zeno.fm', 'laut.fm']

function pathOf(listenurl: unknown): string {
  try {
    return new URL(str(listenurl)).pathname
  } catch {
    return ''
  }
}

export function parseIcecast(json: unknown, mount: string): ReturnType<typeof track> | null {
  if (!isRecord(json) || !isRecord(json.icestats)) return null
  const src = json.icestats.source
  const list = (Array.isArray(src) ? src : src ? [src] : []).filter(isRecord)
  const s = list.find((x) => pathOf(x.listenurl) === mount) ?? (list.length === 1 ? list[0] : undefined)
  if (!s) return null
  return track(joinTitle(s.artist, s.title) || str(s.yp_currently_playing))
}

export const icecast: Adapter = {
  id: 'icecast',
  generic: true,
  plans(u) {
    const mount = u.pathname
    if (mount.length < 2 || PROVIDER_DOMAINS.some((d) => hostIs(u, d))) return []
    return [{ source: 'icecast', kind: 'poll', url: `https://${u.host}/status-json.xsl`, parse: (j) => parseIcecast(j, mount) }]
  },
}
