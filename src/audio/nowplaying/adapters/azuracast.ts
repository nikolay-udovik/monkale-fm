// AzuraCast: a stream at `<origin>/listen/<shortcode>/<mount>`.
// Verified 2026-12-10 on radio.retroko.com, stream.radioudaan.com, onair.armisa.it and r.bgp.rodeo:
// GET <origin>/api/nowplaying_static/<shortcode>.json -> 200 JSON, `access-control-allow-origin: *`;
// `now_playing.song` has `artist`, `title`, `text`, `art`. `/api/nowplaying/<shortcode>` has the same shape (the second try).
import type { Adapter } from '../types'
import { isRecord, joinTitle, str, thumbUrl, track } from '../util'

export const azuracast: Adapter = {
  id: 'azuracast',
  plans(u) {
    const m = /^\/listen\/([A-Za-z0-9_-]{1,60})\//.exec(u.pathname)
    if (!m) return []
    const base = `https://${u.host}/api`
    const parse = (j: unknown) => {
      if (!isRecord(j) || !isRecord(j.now_playing) || !isRecord(j.now_playing.song)) return null
      const s = j.now_playing.song
      const art = thumbUrl(s.art)
      return track(joinTitle(s.artist, s.title) || str(s.text), art && !/generic_song/.test(art) ? art : undefined)
    }
    return [
      { source: 'azuracast', kind: 'poll', url: `${base}/nowplaying_static/${m[1]}.json`, parse },
      { source: 'azuracast', kind: 'poll', url: `${base}/nowplaying/${m[1]}`, parse },
    ]
  },
}
