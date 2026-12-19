import { describe, expect, it, vi } from 'vitest'
import { ICY_RETRY_MS, IcyParser, hasNoTitles, parseMetadataBlock, startIcyTitles, streamHeaders, titleFields } from './icy'

const enc = (s: string) => new TextEncoder().encode(s)

function block(text: string): Uint8Array {
  const body = enc(text)
  const len = Math.ceil(body.length / 16)
  const out = new Uint8Array(1 + len * 16)
  out[0] = len
  out.set(body, 1)
  return out
}

function stream(metaint: number, titles: Array<string | null>): Uint8Array {
  const parts: Uint8Array[] = []
  for (const t of titles) {
    parts.push(new Uint8Array(metaint).fill(0x55))
    parts.push(t === null ? new Uint8Array([0]) : block(`StreamTitle='${t}';`))
  }
  parts.push(new Uint8Array(metaint).fill(0x55))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function feed(p: IcyParser, data: Uint8Array, size: number): string[] {
  const out: string[] = []
  for (let i = 0; i < data.length; i += size) out.push(...p.push(data.subarray(i, i + size)))
  return out
}

describe('parseMetadataBlock', () => {
  it('reads the title and ignores padding and extra fields', () => {
    expect(parseMetadataBlock(enc("StreamTitle='A - B';StreamUrl='http://x';\0\0\0"))).toBe('A - B')
  })
  it('keeps apostrophes inside titles', () => {
    expect(parseMetadataBlock(enc("StreamTitle='Don't Stop - Me';\0\0"))).toBe("Don't Stop - Me")
  })
  it('returns empty string for an empty title and null without the key', () => {
    expect(parseMetadataBlock(enc("StreamTitle='';"))).toBe('')
    expect(parseMetadataBlock(enc("StreamUrl='x';"))).toBeNull()
  })
  it('falls back to latin1', () => {
    expect(parseMetadataBlock(new Uint8Array([...enc("StreamTitle='Caf"), 0xe9, ...enc("';")]))).toBe('Café')
  })
})

describe('IcyParser with metaint', () => {
  const data = stream(100, ['Artist One - Song A', null, 'Second - Song B'])
  it('parses whole', () => {
    const p = new IcyParser(100)
    expect(p.push(data)).toEqual(['Artist One - Song A', 'Second - Song B'])
  })
  it.each([1, 2, 7, 16, 99, 100, 101, 117])('parses chunks of %i bytes', (size) => {
    expect(feed(new IcyParser(100), data, size)).toEqual(['Artist One - Song A', 'Second - Song B'])
  })
  it('handles a title longer than one length unit', () => {
    const long = 'X'.repeat(300)
    expect(feed(new IcyParser(64), stream(64, [long]), 13)).toEqual([long])
  })
})

describe('IcyParser scanning without metaint', () => {
  const data = stream(8192, ['Band - Track', 'Band - Next'])
  it('learns the interval from the first block', () => {
    const p = new IcyParser()
    expect(p.push(data)).toEqual(['Band - Track', 'Band - Next'])
    expect(p.metaint).toBe(8192)
  })
  it.each([1, 333, 4096, 8192, 8193, 9000])('works with chunks of %i bytes', (size) => {
    const p = new IcyParser()
    expect(feed(p, data, size)).toEqual(['Band - Track', 'Band - Next'])
    expect(p.metaint).toBe(8192)
  })
  it('gives up on a stream without titles', () => {
    const p = new IcyParser()
    p.push(new Uint8Array(300 * 1024).fill(0x11))
    expect(p.failed).toBe(true)
  })
})

describe('titleFields', () => {
  it('splits artist and track', () => {
    expect(titleFields('A - B')).toEqual({ title: 'A - B', artist: 'A', track: 'B' })
  })
  it('keeps unsplittable titles as the track', () => {
    expect(titleFields('Morning Show')).toEqual({ title: 'Morning Show', artist: undefined, track: 'Morning Show' })
  })
  it('clears on empty', () => {
    expect(titleFields('  ')).toEqual({ title: undefined, artist: undefined, track: undefined })
  })
})

describe('startIcyTitles: a stopped fetch reports nothing', () => {
  it('drops a title that arrives after stop() (another Station started)', async () => {
    const meta = new TextEncoder().encode("StreamTitle='Old - Song';")
    const block = new Uint8Array(1 + 32)
    block[0] = 2
    block.set(meta, 1)
    const chunk = new Uint8Array(64 + block.length)
    chunk.set(block, 64)
    let push!: (c: Uint8Array) => void
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (push = (x) => c.enqueue(x)) })
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(body, { headers: { 'icy-metaint': '64' } })) as typeof fetch
    try {
      const titles: string[] = []
      const stop = startIcyTitles({ station: { uuid: 'u', name: 'U' }, url: 'https://x.example/s', onTitle: (t) => titles.push(t) })
      await new Promise((r) => setTimeout(r, 20))
      stop()
      try {
        push(chunk) // the body is cancelled by stop(): a real server's late bytes go nowhere
      } catch {
        /* controller already closed */
      }
      await new Promise((r) => setTimeout(r, 20))
      expect(titles).toEqual([])
    } finally {
      globalThis.fetch = realFetch
    }
  })
})

describe('streamHeaders: what the stream says about itself', () => {
  const h = (o: Record<string, string>) => new Headers(o)
  it('reads the ICY headers and the Icecast audio info', () => {
    expect(
      streamHeaders(
        h({
          'icy-name': 'Mango Radio',
          'icy-genre': 'Pop',
          'icy-description': 'The best mix',
          'icy-url': 'https://mango.example',
          'icy-br': '128',
          'ice-audio-info': 'ice-samplerate=44100;ice-bitrate=128;ice-channels=2',
        }),
      ),
    ).toEqual({ name: 'Mango Radio', genre: 'Pop', description: 'The best mix', url: 'https://mango.example', bitrate: 128, sampleRate: 44100, channels: 2 })
  })
  it('null when there are none; drops a non-http url and odd numbers', () => {
    expect(streamHeaders(h({}))).toBeNull()
    expect(streamHeaders(h({ 'icy-url': 'javascript:alert(1)', 'icy-sr': '5', 'icy-br': 'x' }))).toBeNull()
  })
  it('strips control and bidi characters', () => {
    expect(streamHeaders(h({ 'icy-name': 'A‮B' }))?.name).toBe('AB')
  })
})

describe('startIcyTitles: a slow server is tried again, a refusing one is not', () => {
  const titleChunk = () => {
    const meta = new TextEncoder().encode("StreamTitle='Artist - Song';")
    const block = new Uint8Array(1 + 32)
    block[0] = 2
    block.set(meta, 1)
    const chunk = new Uint8Array(64 + block.length)
    chunk.set(block, 64)
    return chunk
  }
  it('a timeout before any title: tried again after ICY_RETRY_MS, titles come, the Station is not marked titleless', async () => {
    vi.useFakeTimers()
    const realFetch = globalThis.fetch
    let calls = 0
    globalThis.fetch = (async () => {
      calls++
      if (calls === 1) throw new DOMException('timeout', 'TimeoutError')
      return new Response(new ReadableStream({ start: (c) => (c.enqueue(titleChunk()), c.close()) }), { headers: { 'icy-metaint': '64' } })
    }) as typeof fetch
    try {
      const titles: string[] = []
      const stop = startIcyTitles({ station: { uuid: 'slow', name: 'Slow FM' }, url: 'http://slow.example/s', onTitle: (t) => titles.push(t) })
      await vi.advanceTimersByTimeAsync(0)
      expect(hasNoTitles('slow')).toBe(false)
      await vi.advanceTimersByTimeAsync(ICY_RETRY_MS + 10)
      expect(calls).toBe(2)
      expect(titles).toEqual(['Artist - Song'])
      stop()
    } finally {
      globalThis.fetch = realFetch
      vi.useRealTimers()
    }
  })
  it('refused at once (CORS, blocked): no retry, the Station is marked titleless so the now-playing APIs take over', async () => {
    const realFetch = globalThis.fetch
    let calls = 0
    globalThis.fetch = (async () => {
      calls++
      throw new TypeError('Failed to fetch')
    }) as typeof fetch
    try {
      let unavailable = false
      startIcyTitles({ station: { uuid: 'cors', name: 'Blocked FM' }, url: 'https://b.example/s', onTitle: () => {}, onUnavailable: () => (unavailable = true) })
      await new Promise((r) => setTimeout(r, 10))
      expect(unavailable).toBe(true)
      expect(hasNoTitles('cors')).toBe(true)
      expect(calls).toBe(1)
    } finally {
      globalThis.fetch = realFetch
    }
  })
})
