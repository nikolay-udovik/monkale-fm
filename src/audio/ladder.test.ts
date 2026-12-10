import { describe, expect, it } from 'vitest'
import { HTTPS_REFUSED_TEXT, HTTP_ONLY_TEXT, buildCandidates, isHlsStation, isIpLiteral, mediaErrorText, probeCors, tryOpaqueAfterTimeout } from './ladder'

describe('buildCandidates', () => {
  it('keeps https as is', () => {
    expect(buildCandidates('https://a.example/live.mp3', 'https:').urls).toEqual(['https://a.example/live.mp3'])
  })
  it('upgrades http on an https page: same port, then 443', () => {
    expect(buildCandidates('http://a.example:8000/live', 'https:').urls).toEqual([
      'https://a.example:8000/live',
      'https://a.example/live',
    ])
  })
  it('does not duplicate when there is no explicit port', () => {
    expect(buildCandidates('http://a.example/live', 'https:').urls).toEqual(['https://a.example/live'])
    expect(buildCandidates('http://a.example:80/live', 'https:').urls).toEqual(['https://a.example/live'])
  })
  it('skips IP-literal http on https pages with a reason', () => {
    const r = buildCandidates('http://91.218.212.84:8000/x', 'https:')
    expect(r.urls).toEqual([])
    expect(r.skipped).toBe(HTTP_ONLY_TEXT)
    expect(buildCandidates('http://[::1]:8000/x', 'https:').urls).toEqual([])
  })
  it('tries the given URL first on an http page', () => {
    expect(buildCandidates('http://a.example:8000/live', 'http:').urls).toEqual([
      'http://a.example:8000/live',
      'https://a.example:8000/live',
      'https://a.example/live',
    ])
    expect(buildCandidates('http://10.0.0.5:8000/x', 'http:').urls).toEqual(['http://10.0.0.5:8000/x'])
  })
  it('rejects junk', () => {
    expect(buildCandidates('nope', 'https:').urls).toEqual([])
    expect(buildCandidates('rtsp://a.example/x', 'https:').skipped).toMatch(/scheme/)
  })
})

describe('helpers', () => {
  it('detects IP literals', () => {
    expect(isIpLiteral('1.2.3.4')).toBe(true)
    expect(isIpLiteral('[::1]')).toBe(true)
    expect(isIpLiteral('a.example')).toBe(false)
  })
  it('detects HLS', () => {
    expect(isHlsStation({ url: 'https://a.example/x.m3u8?t=1', hls: false })).toBe(true)
    expect(isHlsStation({ url: 'https://a.example/x', hls: true })).toBe(true)
    expect(isHlsStation({ url: 'https://a.example/x.mp3' })).toBe(false)
  })
})

describe('tryOpaqueAfterTimeout', () => {
  it('tries opaque on the last URL candidate', () => {
    expect(tryOpaqueAfterTimeout(true, 0)).toBe(true)
  })
  it('tries opaque when the element had data', () => {
    expect(tryOpaqueAfterTimeout(false, 2)).toBe(true)
    expect(tryOpaqueAfterTimeout(false, 4)).toBe(true)
  })
  it('moves on to the next URL when not last and no data arrived', () => {
    expect(tryOpaqueAfterTimeout(false, 0)).toBe(false)
    expect(tryOpaqueAfterTimeout(false, 1)).toBe(false)
  })
})

describe('probeCors', () => {
  const never = new AbortController().signal
  const answer = (status: number) => (async () => new Response('x', { status })) as typeof fetch
  it('is true when a CORS request is answered ok', async () => {
    expect(await probeCors('https://a.example/s', never, answer(200))).toBe(true)
  })
  it('is false for a 503 (the stream may only be busy), and when CORS blocks the request', async () => {
    expect(await probeCors('https://a.example/s', never, answer(503))).toBe(false)
    expect(await probeCors('https://a.example/s', never, (async () => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch)).toBe(false)
  })
  it('asks with mode cors and drops the connection afterwards', async () => {
    let seen: RequestInit | undefined
    await probeCors('https://a.example/s', never, (async (_u: string, init?: RequestInit) => ((seen = init), new Response('x'))) as typeof fetch)
    expect(seen?.mode).toBe('cors')
    expect(seen?.signal?.aborted).toBe(true)
  })
})

describe('mediaErrorText', () => {
  it('an https stream refused: the server or its certificate, never "mixed content"', () => {
    expect(mediaErrorText(4, 'https://a.example/s')).toBe(HTTPS_REFUSED_TEXT)
    expect(mediaErrorText(4)).toBe(HTTPS_REFUSED_TEXT)
    expect(HTTPS_REFUSED_TEXT).toBe("the Station's server refused the stream, or its certificate is invalid")
  })
  it('an http-only Station whose https upgrade was refused says http is blocked', () => {
    expect(mediaErrorText(4, 'https://a.example/s', true)).toBe(HTTP_ONLY_TEXT)
    expect(HTTP_ONLY_TEXT).toBe('this Station only offers http, which browsers block on a secure page')
  })
  it('an http stream on an http page was refused by the server or the format', () => {
    expect(mediaErrorText(4, 'http://a.example/s')).toMatch(/refused the stream, or the format/)
  })
  it('the other kinds keep their wording', () => {
    expect(mediaErrorText(2)).toBe('network error')
    expect(mediaErrorText(3)).toBe('could not decode the audio')
    expect(mediaErrorText(1)).toBe('aborted')
    expect(mediaErrorText(undefined)).toBe('playback error')
  })
})
