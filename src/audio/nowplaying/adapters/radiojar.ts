// radiojar: `<node>.radiojar.com/<id>` (the stream 302-redirects to another node with `?rj-ttl=&rj-tok=`; host and path survive).
// Verified 2026-12-10: GET https://www.radiojar.com/api/stations/e206r95qsp8uv/now_playing/ -> 200 JSON, `access-control-allow-origin: *`;
// the OPTIONS preflight is answered too. Empty strings when no track is announced.
import type { Adapter } from '../types'
import { firstSegment, hostIs, isRecord, joinTitle, thumbUrl, track } from '../util'

export const radiojar: Adapter = {
  id: 'radiojar',
  plans(u) {
    const id = firstSegment(u)
    if (!hostIs(u, 'radiojar.com') || u.hostname.startsWith('www.') || !/^[A-Za-z0-9_-]{4,40}$/.test(id)) return []
    return [
      {
        source: 'radiojar',
        kind: 'poll',
        url: `https://www.radiojar.com/api/stations/${id}/now_playing/`,
        parse: (j) => (isRecord(j) ? track(joinTitle(j.artist, j.title), thumbUrl(j.thumb)) : null),
      },
    ]
  },
}
