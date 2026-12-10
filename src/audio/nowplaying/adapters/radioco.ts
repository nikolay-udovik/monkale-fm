// Radio.co: `<streaming|streams|s2>.radio.co/<id>/listen` with id `s` + 9 hex digits.
// Verified 2026-12-10: GET https://public.radio.co/stations/s06bd9d805/status -> 200 JSON, `access-control-allow-origin: *`.
// `current_track.title` already reads `Artist - Title`; `artwork_url_large` is a 600 px picture.
import type { Adapter } from '../types'
import { firstSegment, hostIs, isRecord, str, thumbUrl, track } from '../util'

export const radioco: Adapter = {
  id: 'radio.co',
  plans(u) {
    const id = firstSegment(u)
    if (!hostIs(u, 'radio.co') || !/^s[0-9a-f]{9}$/i.test(id)) return []
    return [
      {
        source: 'radio.co',
        kind: 'poll',
        url: `https://public.radio.co/stations/${id}/status`,
        parse(j) {
          if (!isRecord(j) || !isRecord(j.current_track)) return null
          const t = j.current_track
          return track(str(t.title), thumbUrl(t.artwork_url_large) ?? thumbUrl(t.artwork_url))
        },
      },
    ]
  },
}
