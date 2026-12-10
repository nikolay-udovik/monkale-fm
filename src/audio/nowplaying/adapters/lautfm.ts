// laut.fm: `stream.laut.fm/<name>` or `<name>.stream.laut.fm/<name>`.
// Verified 2026-12-10: GET https://api.laut.fm/station/mangoradio/current_song -> 200 JSON, `access-control-allow-origin: *`
// (`artist` is an object with `name`; no picture).
import type { Adapter } from '../types'
import { firstSegment, isRecord, joinTitle, track } from '../util'

export const lautfm: Adapter = {
  id: 'laut.fm',
  plans(u) {
    const name = firstSegment(u)
    if (!(u.hostname === 'stream.laut.fm' || u.hostname.endsWith('.stream.laut.fm')) || !/^[A-Za-z0-9_-]{2,60}$/.test(name)) return []
    return [
      {
        source: 'laut.fm',
        kind: 'poll',
        url: `https://api.laut.fm/station/${name}/current_song`,
        parse(j) {
          if (!isRecord(j)) return null
          return track(joinTitle(isRecord(j.artist) ? j.artist.name : j.artist, j.title))
        },
      },
    ]
  },
}
