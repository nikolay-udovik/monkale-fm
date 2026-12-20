// Test stream server: an endless http MP3 stream with ICY metadata and NO CORS headers; OPTIONS answers 400 like real servers.
// Used by run.js; run alone for manual poking: node test/server.js [port]
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const TONE = fs.readFileSync(path.join(__dirname, 'tone.mp3')) // 2 s of 64 kbit/s CBR, frame-aligned: loops without a seam
const BYTES_PER_SEC = 8000
const METAINT = 8000
const TITLE = 'Test Artist - Test Title'

function metaBlock() {
  const text = Buffer.from(`StreamTitle='${TITLE}';`)
  const blocks = Math.ceil(text.length / 16)
  const out = Buffer.alloc(1 + blocks * 16)
  out[0] = blocks
  text.copy(out, 1)
  return out
}

function start(port = 0) {
  const server = http.createServer((req, res) => {
    const route = req.url.split('?')[0]
    // /hangup.mp3: like PowerFM's Icecast (cast.brg.ua), a preflight gets no answer at all, the connection just closes.
    if (req.method === 'OPTIONS' && route === '/hangup.mp3') return req.socket.destroy()
    if (req.method === 'OPTIONS') { res.writeHead(400, { 'content-type': 'text/plain' }); return res.end('bad request') }
    if (route !== '/stream.mp3' && route !== '/hangup.mp3') { res.writeHead(404); return res.end() }
    const wantsMeta = req.headers['icy-metadata'] === '1'
    const headers = { 'content-type': 'audio/mpeg', 'icy-name': 'Test Radio', 'cache-control': 'no-store' }
    if (wantsMeta) headers['icy-metaint'] = String(METAINT)
    res.writeHead(200, headers)

    let pos = 0 // read position in TONE
    let sinceMeta = 0 // audio bytes since the last metadata block
    const audio = (n) => {
      const out = Buffer.alloc(n)
      for (let i = 0; i < n; i++) { out[i] = TONE[pos]; pos = (pos + 1) % TONE.length }
      return out
    }
    const push = (n) => {
      const parts = []
      while (n > 0) {
        const take = wantsMeta ? Math.min(n, METAINT - sinceMeta) : n
        parts.push(audio(take))
        n -= take
        if (wantsMeta) { sinceMeta += take; if (sinceMeta === METAINT) { parts.push(metaBlock()); sinceMeta = 0 } }
      }
      res.write(Buffer.concat(parts))
    }
    push(METAINT * 4) // a burst first so playback starts at once, then real time x1.5
    const timer = setInterval(() => push(Math.round(BYTES_PER_SEC * 0.05 * 1.5)), 50)
    const stop = () => clearInterval(timer)
    req.on('close', stop)
    res.on('error', stop)
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
}

module.exports = { start, TITLE, METAINT }
if (require.main === module) start(Number(process.argv[2]) || 0).then((s) => console.log(`http://127.0.0.1:${s.address().port}/stream.mp3`))
