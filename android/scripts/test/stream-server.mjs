// A local http audio stream with ICY metadata and NO CORS headers (what a plain Icecast server looks like).
// Served on 0.0.0.0 so the emulator reaches it as http://10.0.2.2:<port>/live. Records the request headers it saw.
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'

export const TITLE = 'Monkale Test Artist - Test Track'
const METAINT = 16000

/** About 4 s of a 440 Hz tone as MP3 (ffmpeg), or as 16-bit PCM WAV when ffmpeg is missing. */
function makeAudio() {
  try {
    const mp3 = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=4', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', '-f', 'mp3', '-'],
      { maxBuffer: 16 << 20 },
    )
    return { bytes: mp3, type: 'audio/mpeg', kind: 'mp3' }
  } catch {
    const rate = 22050
    const n = rate * 2
    const pcm = Buffer.alloc(n * 2)
    for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 12000), i * 2)
    return { bytes: pcm, type: 'audio/wav', kind: 'wav', header: true, rate }
  }
}

function wavHeader(rate) {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(0xffffffff, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(rate, 24)
  h.writeUInt32LE(rate * 2, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(0xffffffff, 40)
  return h
}

function metaBlock(title) {
  const text = Buffer.from(`StreamTitle='${title}';`)
  const blocks = Math.ceil(text.length / 16)
  const out = Buffer.alloc(1 + blocks * 16)
  out[0] = blocks
  text.copy(out, 1)
  return out
}

export async function startStreamServer() {
  const audio = makeAudio()
  const seen = []
  const server = createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, headers: { ...req.headers } })
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: '/live' }).end()
      return
    }
    if (req.url === '/file' && audio.kind === 'mp3') {
      // A finite file with a length: the control for "is it the endless stream or the proxy itself".
      res.writeHead(200, { 'Content-Type': audio.type, 'Content-Length': audio.bytes.length })
      return res.end(audio.bytes)
    }
    if (!req.url.startsWith('/live') || req.method === 'OPTIONS') {
      // A plain server: no CORS headers, not even for a preflight.
      res.writeHead(req.method === 'OPTIONS' ? 200 : 404).end()
      return
    }
    const wantMeta = req.headers['icy-metadata'] === '1'
    const headers = { 'Content-Type': audio.type, 'icy-name': 'Local Test Stream', Connection: 'close' }
    if (wantMeta) headers['icy-metaint'] = String(METAINT)
    res.writeHead(200, headers)
    if (req.method === 'HEAD') return res.end()
    let sinceMeta = 0
    let pos = 0
    const body = audio.bytes
    if (audio.header) res.write(wavHeader(audio.rate))
    // A bit over real time, so the element buffers quickly but the stream stays endless.
    const chunk = audio.kind === 'mp3' ? 2000 : 8000
    const timer = setInterval(() => {
      let piece = Buffer.alloc(chunk)
      for (let i = 0; i < chunk; i++) piece[i] = body[(pos + i) % body.length]
      pos = (pos + chunk) % body.length
      if (wantMeta) {
        const parts = []
        let off = 0
        while (off < piece.length) {
          const room = METAINT - sinceMeta
          const take = Math.min(room, piece.length - off)
          parts.push(piece.subarray(off, off + take))
          sinceMeta += take
          off += take
          if (sinceMeta === METAINT) {
            parts.push(metaBlock(TITLE))
            sinceMeta = 0
          }
        }
        piece = Buffer.concat(parts)
      }
      res.write(piece)
    }, 100)
    const stop = () => clearInterval(timer)
    req.on('close', stop)
    res.on('error', stop)
  })
  await new Promise((r) => server.listen(0, '0.0.0.0', r))
  return { port: server.address().port, seen, kind: audio.kind, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r) }) }
}
