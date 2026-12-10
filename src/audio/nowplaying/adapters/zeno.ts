// Zeno.fm: `stream.zeno.fm/<mount>`. The metadata is a Server-Sent Events feed.
// Verified 2026-12-10: GET https://api.zeno.fm/mounts/metadata/subscribe/dbstwo3dvhhtv -> 200 `text/event-stream`,
// `access-control-allow-origin: *`, first frame `event:message` `data:{"mount":"...","streamTitle":"Artist - Title"}`,
// then `event:ping` frames. The OPTIONS preflight answers 204 with allow-origin `*`.
import type { Adapter } from '../types'
import { firstSegment, isRecord, str, track } from '../util'

export const zeno: Adapter = {
  id: 'zeno',
  plans(u) {
    const mount = firstSegment(u)
    if (u.hostname !== 'stream.zeno.fm' || !/^[A-Za-z0-9]{6,40}$/.test(mount)) return []
    return [
      {
        source: 'zeno',
        kind: 'sse',
        url: `https://api.zeno.fm/mounts/metadata/subscribe/${mount}`,
        parse: (j) => (isRecord(j) && 'streamTitle' in j ? track(str(j.streamTitle)) : null),
      },
    ]
  },
}
