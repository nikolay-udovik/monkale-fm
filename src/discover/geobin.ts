// Compact binary formats for the Discover map data (public/data/*.bin). Pure: no DOM, no fetch.
// Shared by scripts/gen-geo.ts (encode) and the app (decode).
//
// Paths (land50.bin, borders50.bin): "MRL1" | "MRB1", varint pathCount, then per path:
//   varint pointCount, then zigzag-varint (dx, dy) per point, each delta from the previous point
//   (the first point of a path is a delta from the last point of the previous path; the very first from 0,0).
//   Units are 1/100 degree. Land rings are stored open (the closing point is dropped).
// Places (places.bin): "MRP1", varint countryCount, {varint len, utf8}*, varint placeCount, then per place:
//   int16 lat, int16 lon (1/100 degree, little endian), varint population, varint countryIndex,
//   u8 flags (bit 0: country capital), u8 nameLen, utf8 name. Sorted by population, descending.

/** Coordinate units per degree. */
export const Q = 100

export const MAGIC_LAND = 'MRL1'
export const MAGIC_BORDERS = 'MRB1'
export const MAGIC_PLACES = 'MRP1'
/** State and province borders (Natural Earth admin-1 lines): drawn zoomed in, under the country borders. */
export const MAGIC_ADMIN1 = 'MRA1'

export interface Place {
  name: string
  /** Degrees. */
  lat: number
  lon: number
  /** Largest known population, 0 when unknown. */
  pop: number
  country: string
  capital: boolean
}

/** Flat int paths: [x0, y0, x1, y1, ...] with x = lon * Q, y = lat * Q. */
export type Paths = Int32Array[]

class Writer {
  private buf = new Uint8Array(1 << 16)
  n = 0
  private grow(extra: number): void {
    if (this.n + extra <= this.buf.length) return
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.n + extra))
    next.set(this.buf)
    this.buf = next
  }
  u8(v: number): void {
    this.grow(1)
    this.buf[this.n++] = v & 255
  }
  i16(v: number): void {
    this.u8(v)
    this.u8(v >> 8)
  }
  varint(v: number): void {
    let x = Math.max(0, Math.floor(v))
    while (x >= 128) {
      this.u8((x % 128) | 128)
      x = Math.floor(x / 128)
    }
    this.u8(x)
  }
  zigzag(v: number): void {
    this.varint(v >= 0 ? v * 2 : -v * 2 - 1)
  }
  bytes(b: Uint8Array): void {
    this.grow(b.length)
    this.buf.set(b, this.n)
    this.n += b.length
  }
  ascii(s: string): void {
    for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i))
  }
  done(): Uint8Array {
    return this.buf.slice(0, this.n)
  }
}

class Reader {
  p = 0
  constructor(readonly b: Uint8Array) {}
  u8(): number {
    if (this.p >= this.b.length) throw new Error('geo data truncated')
    return this.b[this.p++]!
  }
  i16(): number {
    const v = this.u8() | (this.u8() << 8)
    return v >= 32768 ? v - 65536 : v
  }
  varint(): number {
    let v = 0
    let mul = 1
    for (;;) {
      const c = this.u8()
      v += (c & 127) * mul
      if (c < 128) return v
      mul *= 128
    }
  }
  zigzag(): number {
    const v = this.varint()
    return v % 2 === 0 ? v / 2 : -(v + 1) / 2
  }
  ascii(n: number): string {
    let s = ''
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8())
    return s
  }
  bytes(n: number): Uint8Array {
    if (this.p + n > this.b.length) throw new Error('geo data truncated')
    const out = this.b.subarray(this.p, this.p + n)
    this.p += n
    return out
  }
}

export function encodePaths(magic: string, paths: Paths): Uint8Array {
  const w = new Writer()
  w.ascii(magic)
  w.varint(paths.length)
  let px = 0
  let py = 0
  for (const p of paths) {
    w.varint(p.length / 2)
    for (let i = 0; i < p.length; i += 2) {
      w.zigzag(p[i]! - px)
      w.zigzag(p[i + 1]! - py)
      px = p[i]!
      py = p[i + 1]!
    }
  }
  return w.done()
}

export function decodePaths(magic: string, buf: Uint8Array): Paths {
  const r = new Reader(buf)
  if (r.ascii(4) !== magic) throw new Error(`bad geo data (expected ${magic})`)
  const n = r.varint()
  const out: Paths = []
  let px = 0
  let py = 0
  for (let k = 0; k < n; k++) {
    const pts = r.varint()
    const a = new Int32Array(pts * 2)
    for (let i = 0; i < a.length; i += 2) {
      px += r.zigzag()
      py += r.zigzag()
      a[i] = px
      a[i + 1] = py
    }
    out.push(a)
  }
  return out
}

const enc = new TextEncoder()
const dec = new TextDecoder()

export function encodePlaces(places: Place[]): Uint8Array {
  const sorted = places.slice().sort((a, b) => b.pop - a.pop)
  const countries: string[] = []
  const index = new Map<string, number>()
  for (const p of sorted) {
    if (!index.has(p.country)) {
      index.set(p.country, countries.length)
      countries.push(p.country)
    }
  }
  const w = new Writer()
  w.ascii(MAGIC_PLACES)
  w.varint(countries.length)
  for (const c of countries) {
    const b = enc.encode(c)
    w.varint(b.length)
    w.bytes(b)
  }
  w.varint(sorted.length)
  for (const p of sorted) {
    w.i16(Math.round(p.lat * Q))
    w.i16(Math.round(p.lon * Q))
    w.varint(p.pop)
    w.varint(index.get(p.country)!)
    w.u8(p.capital ? 1 : 0)
    let nb = enc.encode(p.name)
    if (nb.length > 255) nb = nb.slice(0, 255)
    w.u8(nb.length)
    w.bytes(nb)
  }
  return w.done()
}

export function decodePlaces(buf: Uint8Array): Place[] {
  const r = new Reader(buf)
  if (r.ascii(4) !== MAGIC_PLACES) throw new Error(`bad geo data (expected ${MAGIC_PLACES})`)
  const countries: string[] = []
  for (let n = r.varint(), i = 0; i < n; i++) countries.push(dec.decode(r.bytes(r.varint())))
  const out: Place[] = []
  for (let n = r.varint(), i = 0; i < n; i++) {
    const lat = r.i16() / Q
    const lon = r.i16() / Q
    const pop = r.varint()
    const country = countries[r.varint()] ?? ''
    const capital = (r.u8() & 1) === 1
    const name = dec.decode(r.bytes(r.u8()))
    out.push({ name, lat, lon, pop, country, capital })
  }
  return out
}

/** Douglas-Peucker on a flat int path. `eps` in the same units. Keeps both ends. */
export function simplify(p: Int32Array, eps: number): Int32Array {
  const n = p.length / 2
  if (n <= 2 || eps <= 0) return p
  const keep = new Uint8Array(n)
  keep[0] = keep[n - 1] = 1
  const stack: [number, number][] = [[0, n - 1]]
  const e2 = eps * eps
  while (stack.length) {
    const [a, b] = stack.pop()!
    let worst = -1
    let wi = -1
    const ax = p[a * 2]!
    const ay = p[a * 2 + 1]!
    const dx = p[b * 2]! - ax
    const dy = p[b * 2 + 1]! - ay
    const len2 = dx * dx + dy * dy
    for (let i = a + 1; i < b; i++) {
      const x = p[i * 2]! - ax
      const y = p[i * 2 + 1]! - ay
      let d2: number
      if (len2 === 0) d2 = x * x + y * y
      else {
        const t = Math.max(0, Math.min(1, (x * dx + y * dy) / len2))
        const ex = x - t * dx
        const ey = y - t * dy
        d2 = ex * ex + ey * ey
      }
      if (d2 > worst) {
        worst = d2
        wi = i
      }
    }
    if (wi >= 0 && worst > e2) {
      keep[wi] = 1
      stack.push([a, wi], [wi, b])
    }
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2]!, p[i * 2 + 1]!)
  return Int32Array.from(out)
}
