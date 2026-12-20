// Canvas rendering of the Discover map as character-cell art (spec §18.8): a dot grid (land, sea, a dimmer night shade),
// faint dotted coast and border lines, city labels, and Stations as text glyphs (● ★ ◆ ▶, clusters as [12]).
// Flat colour only: no glow, no circles, no gradient, no translucency. Nothing here animates or loops on its own.
import type { Palette, Station } from '../../core/types'
import type { Place } from '../geobin'
import { isLand } from '../../extras/landmask'
import type { GeoPaths } from './geodata'
import { type LatLon, type View, latToY, lonToX, project, wrapLon, worldPx, xToLon, yToLat } from './proj'
import { nightLevelFromSin, terminatorLat } from './sun'
import {
  FEW_STATIONS,
  LABEL_ZOOM,
  clusterCellPx,
  clusterPoints,
  clusterText,
  overlaps,
  placeLabels,
  truncateName,
  type Box,
  type Cluster,
  type LabelCand,
  type PlacedLabel,
  type Pt,
} from './cluster'
import { APPROX_TAIL, type ApproxPoint } from './approx'
import type { DensityPoint } from './density'
import type { Admin1 } from './geodata'
import { ADMIN1_NAMES_ZOOM, ADMIN1_ZOOM } from './zoomLevels'

/** What a density count stands for in a hit: no Station (a click on a cluster zooms, never selects). */
const DENSITY_STATION: Station = { uuid: 'density', name: '', url: '', tags: [] }

export interface Layers {
  /** Counts of Stations per cell (data/density.bin): drawn as clusters, `[1.2k]`. */
  density?: readonly DensityPoint[]
  results: Station[]
  near: Station[]
  favorites: Station[]
  playing: Station | null
  listeners: { station: Station; count: number; you?: boolean }[]
  selected: Station | null
  hover: Station | null
  /** Discover → Live: the playing Station is ours, drawn `◉` (you) instead of `▶`, and the selected label adds its place. */
  live?: { you: boolean }
  /**
   * Stations without coordinates that are drawn at their country's approximate point instead (uuid -> point). Their
   * markers differ (`◇` Listener, `○` selected) and the selected label ends in a muted `approx.`.
   */
  approx?: ReadonlyMap<string, ApproxPoint>
}

export interface Hit {
  x: number
  y: number
  st: Station
  /** A cluster's count (`st` is its most voted Station). */
  count?: number
  /** A cluster: a click zooms in on it (even a `[1]` from the density counts, which stands for no Station that is loaded). */
  cluster?: boolean
  /** Where the Station's name label sits (css px), when it has one: a click on the label selects the Station too. */
  label?: Box
}

export interface DrawArgs {
  ctx: CanvasRenderingContext2D
  w: number
  h: number
  dpr: number
  view: View
  pal: Palette
  sun: LatLon
  paths: GeoPaths | null
  places: Place[] | null
  /** State and province borders and names, once loaded (drawn only zoomed in). */
  admin1?: Admin1 | null
  layers: Layers
}

export function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1, 7), 16)
  const pb = parseInt(b.slice(1, 7), 16)
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t)
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`
}

/** Css px between dots: denser at deep zoom. */
export function cellSize(w: number, zoom: number): number {
  const base = Math.min(7, Math.max(4, Math.round(w / 150)))
  return zoom >= 64 ? Math.max(3, base - 2) : zoom >= 16 ? Math.max(4, base - 1) : base
}

/** Smallest population labelled at a zoom: fewer, bigger cities in the world view. */
export function minPopForZoom(zoom: number): number {
  return 4e6 / Math.pow(zoom, 1.4)
}

/** How far the night side's dots fade toward the background: a flat dimmer shade, no twilight band. */
const NIGHT_MIX = [0, 0.6]
const MAX_LABELS = 90

let cellCv: HTMLCanvasElement | null = null
let cellCtx: CanvasRenderingContext2D | null = null

/** 1 where a cell holds land. Uses the Path2D raster when data is loaded, else the 1 degree mask. */
function landCells(
  a: DrawArgs,
  cols: number,
  rows: number,
  cell: number,
  ox: number,
  oy: number,
  x0: number,
  y0: number,
  S: number,
  kmin: number,
  kmax: number,
): Uint8Array {
  const out = new Uint8Array(cols * rows)
  if (a.paths && typeof document !== 'undefined') {
    if (!cellCv) {
      cellCv = document.createElement('canvas')
      cellCtx = cellCv.getContext('2d', { willReadFrequently: true })
    }
    if (cellCtx) {
      cellCv!.width = cols
      cellCv!.height = rows
      cellCtx.fillStyle = '#fff'
      for (let k = kmin; k <= kmax; k++) {
        cellCtx.setTransform(S / cell, 0, 0, S / cell, (x0 + k * S - ox) / cell, (y0 - oy) / cell)
        cellCtx.fill(a.paths.fill, 'evenodd')
      }
      const data = cellCtx.getImageData(0, 0, cols, rows).data
      for (let i = 0; i < out.length; i++) out[i] = data[i * 4 + 3]! >= 110 ? 1 : 0
      return out
    }
  }
  // Fallback: 1 degree mask, sampled at each cell centre.
  const cwx = lonToX(a.view.lon)
  const cwy = latToY(a.view.lat)
  for (let j = 0; j < rows; j++) {
    const lat = yToLat(cwy + (oy + (j + 0.5) * cell - a.h / 2) / S)
    for (let i = 0; i < cols; i++) {
      const lon = wrapLon(xToLon(cwx + (ox + (i + 0.5) * cell - a.w / 2) / S))
      out[j * cols + i] = isLand(lat, lon) ? 1 : 0
    }
  }
  return out
}

/** Growable list of rects (x, y pairs; one size per bucket). fillRect on a plain list is much faster than one huge Path2D. */
class Rects {
  a: number[] = []
  add(x: number, y: number): void {
    this.a.push(x, y)
  }
  paint(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const a = this.a
    for (let i = 0; i < a.length; i += 2) ctx.fillRect(a[i]!, a[i + 1]!, w, h)
  }
}

function newBuckets(): Rects[] {
  return [new Rects(), new Rects()]
}

function drawGrid(a: DrawArgs, S: number, x0: number, y0: number, kmin: number, kmax: number): void {
  const { ctx, w, h, pal, view, sun } = a
  const cell = cellSize(w, view.zoom)
  const ox = (((x0 % cell) + cell) % cell) - cell
  const oy = (((y0 % cell) + cell) % cell) - cell
  const cols = Math.ceil((w - ox) / cell)
  const rows = Math.ceil((h - oy) / cell)
  const land = landCells(a, cols, rows, cell, ox, oy, x0, y0, S, kmin, kmax)

  const cwx = lonToX(view.lon)
  const cwy = latToY(view.lat)
  const RAD = Math.PI / 180
  const sinD = Math.sin(sun.lat * RAD)
  const cosD = Math.cos(sun.lat * RAD)
  const cosH = new Float64Array(cols)
  for (let i = 0; i < cols; i++) {
    const lon = xToLon(cwx + (ox + (i + 0.5) * cell - w / 2) / S)
    cosH[i] = Math.cos((lon - sun.lon) * RAD)
  }

  const landB = newBuckets()
  const seaB = newBuckets()
  const ld = Math.max(2, Math.round(cell * 0.64))
  const sd = Math.max(1, Math.round(cell * 0.2))
  const lo = (cell - ld) / 2
  const so = (cell - sd) / 2
  for (let j = 0; j < rows; j++) {
    const yc = oy + (j + 0.5) * cell
    const wy = cwy + (yc - h / 2) / S
    if (wy < 0 || wy > 1) continue
    const lat = yToLat(wy) * RAD
    const A = Math.sin(lat) * sinD
    const B = Math.cos(lat) * cosD
    const y = oy + j * cell
    for (let i = 0; i < cols; i++) {
      const lvl = nightLevelFromSin(A + B * cosH[i]!) > 0 ? 1 : 0
      const x = ox + i * cell
      if (land[j * cols + i]) landB[lvl]!.add(Math.round(x + lo), Math.round(y + lo))
      else seaB[lvl]!.add(Math.round(x + so), Math.round(y + so))
    }
  }
  const landC = mixHex(pal.bg, pal.muted, 0.42)
  const seaC = mixHex(pal.bg, pal.border, 0.6)
  for (let l = 0; l < 2; l++) {
    ctx.fillStyle = mixHex(seaC, pal.bg, NIGHT_MIX[l]!)
    seaB[l]!.paint(ctx, sd, sd)
    ctx.fillStyle = mixHex(landC, pal.bg, NIGHT_MIX[l]!)
    landB[l]!.paint(ctx, ld, ld)
  }
}

/** Coasts and borders: faint dotted lines in a flat colour. Dash lengths are in path units, so they scale with the zoom. */
function drawLines(a: DrawArgs, S: number, x0: number, y0: number, kmin: number, kmax: number): void {
  const { ctx, pal, dpr } = a
  const paths = a.paths
  if (!paths) return
  ctx.lineJoin = 'round'
  const strokeAll = (p: Path2D, color: string, px: number, dash: [number, number]) => {
    ctx.strokeStyle = color
    ctx.lineWidth = px / S
    ctx.setLineDash([dash[0] / S, dash[1] / S])
    for (let k = kmin; k <= kmax; k++) {
      ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * (x0 + k * S), dpr * y0)
      ctx.stroke(p)
    }
  }
  // States and provinces, zoomed in: fainter and sparser than the country borders.
  if (a.admin1 && a.view.zoom >= ADMIN1_ZOOM) {
    ctx.strokeStyle = mixHex(pal.bg, pal.muted, 0.4)
    ctx.lineWidth = 1 / S
    ctx.setLineDash([2 / S, 2 / S])
    for (let k = kmin; k <= kmax; k++) {
      ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * (x0 + k * S), dpr * y0)
      ctx.stroke(a.admin1.lines)
    }
  }
  // Country borders: the strongest line, dense dots, so they stand out from the states and provinces (user, 2026-12-20:
  // they were fainter than those and hard to find). Coasts as before.
  strokeAll(paths.borders, mixHex(pal.bg, pal.muted, 0.85), 1.25, [2.5, 1.5])
  strokeAll(paths.coast, mixHex(pal.bg, pal.muted, 0.6), 1, [1.5, 3])
  ctx.setLineDash([])
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}

const FALLBACK_FONT = 'ui-monospace, Menlo, Consolas, monospace'
let fontFamily: string | null = null

/** The Theme font (CSS --font), read once. */
function family(): string {
  if (fontFamily) return fontFamily
  let f = ''
  if (typeof document !== 'undefined') f = getComputedStyle(document.documentElement).getPropertyValue('--font').trim()
  fontFamily = f || FALLBACK_FONT
  return fontFamily
}

/** The one text size of the app (CSS --fs on <html>): every map glyph and label uses it, so the map sits on the same grid. */
let fs = 14

function readFontSize(): number {
  if (typeof document === 'undefined') return 14
  const px = parseFloat(getComputedStyle(document.documentElement).fontSize)
  return px > 0 ? px : 14
}

function font(bold = false, big = false): string {
  return `${bold ? 'bold ' : ''}${big ? Math.round(fs * 1.5) : fs}px ${family()}`
}

/** Text line height of the map's character cell. */
function lineHeight(): number {
  return Math.round(fs * 1.3)
}

/** Where a city's name may go, in order: right of its dot, left, above, below. `x` is where the text starts. Pure. */
export function placeSpots(px: number, py: number, tw: number, lh: number): { x: number; y: number; box: Box }[] {
  const at = (x: number, y: number) => ({ x, y, box: { x0: x - 2, y0: y - lh / 2, x1: x + tw + 2, y1: y + lh / 2 } })
  return [
    { x: px + 6, y: py, box: { x0: px - 3, y0: py - lh / 2, x1: px + 6 + tw + 2, y1: py + lh / 2 } },
    at(px - 6 - tw, py),
    at(px - tw / 2, py - lh * 1.2),
    at(px - tw / 2, py + lh * 1.2),
  ]
}

function drawPlaces(a: DrawArgs, taken: Box[]): void {
  const { ctx, w, h, view, pal, places } = a
  if (!places) return
  const minPop = minPopForZoom(view.zoom)
  ctx.font = font()
  ctx.textBaseline = 'middle'
  const charW = ctx.measureText('M').width
  const lh = lineHeight()
  let n = 0
  const dots = new Path2D()
  const labels: { text: string; x: number; y: number; tw: number }[] = []
  for (const p of places) {
    if (p.pop < minPop) break // sorted by population, descending
    const pt = project(view, w, h, p.lat, p.lon)
    if (pt.x < 4 || pt.x > w - 4 || pt.y < lh / 2 + 1 || pt.y > h - lh / 2 - 1) continue
    const tw = p.name.length * charW
    // Right of the dot first; else left, above or below it. A big city is where its Stations are, so its own cluster
    // ("[2.4k]") covers the right-hand spot: Moscow went unnamed (user, 2026-12-20).
    const spot = placeSpots(pt.x, pt.y, tw, lh).find((c) => c.box.x0 >= 0 && c.box.x1 <= w && c.box.y0 >= 0 && c.box.y1 <= h && !taken.some((t) => overlaps(c.box, t)))
    if (!spot) continue
    taken.push(spot.box)
    dots.rect(Math.round(pt.x) - 1, Math.round(pt.y) - 1, 2, 2)
    labels.push({ text: p.name, x: spot.x, y: spot.y, tw })
    if (++n >= MAX_LABELS) break
  }
  // Cities stay quiet (a dimmer flat shade) so the Station glyphs pop. The text sits on cleared cells, like a terminal.
  ctx.fillStyle = mixHex(pal.bg, pal.fg, 0.55)
  ctx.fill(dots)
  const quiet = mixHex(pal.bg, pal.fg, 0.6)
  for (const l of labels) {
    ctx.fillStyle = pal.bg
    ctx.fillRect(Math.round(l.x) - 2, Math.round(l.y - lh / 2), Math.ceil(l.tw) + 4, lh)
    ctx.fillStyle = quiet
    ctx.fillText(l.text, l.x, l.y)
  }
}

/** At most this many state and province names at once. */
const MAX_REGION_NAMES = 10

/**
 * The web-map zoom this map's zoom stands for (zoom 1 shows the world on the short side of the view): Natural Earth's
 * `min_label` is in those units. Pure.
 */
export function webZoom(zoom: number): number {
  return Math.log2(Math.max(zoom, 1e-6)) + 1.2
}
/** A region is named from its `min_label` minus this: its name shows a little before it would on a web map. */
const REGION_EARLY = 2

/**
 * State and province names, zoomed in: dim capitals on cleared cells, where the Stations leave room, placed before the city
 * names (a few big ones, then the cities around them). The most prominent first.
 */
function drawRegionNames(a: DrawArgs, taken: Box[]): void {
  const { ctx, w, h, view, pal } = a
  const names = a.admin1?.names
  if (!names || view.zoom < ADMIN1_NAMES_ZOOM) return
  ctx.font = font()
  ctx.textBaseline = 'middle'
  const charW = ctx.measureText('M').width
  const lh = lineHeight()
  const color = mixHex(pal.bg, pal.fg, 0.38)
  // The names come most prominent first, `pop` = 150 - 10 × min_label: stop at the first one too small for this zoom.
  const minPop = 150 - 10 * (webZoom(view.zoom) + REGION_EARLY)
  let n = 0
  for (const p of names) {
    if (p.pop < minPop) break
    const pt = project(view, w, h, p.lat, p.lon)
    const text = p.name.toUpperCase()
    const tw = text.length * charW
    const box: Box = { x0: pt.x - tw / 2 - 2, y0: pt.y - lh / 2, x1: pt.x + tw / 2 + 2, y1: pt.y + lh / 2 }
    if (box.x0 < 0 || box.x1 > w || box.y0 < 0 || box.y1 > h || taken.some((t) => overlaps(box, t))) continue
    taken.push(box)
    ctx.fillStyle = pal.bg
    ctx.fillRect(Math.round(box.x0), Math.round(box.y0), Math.ceil(box.x1 - box.x0), lh)
    ctx.fillStyle = color
    ctx.textAlign = 'center'
    ctx.fillText(text, pt.x, pt.y)
    ctx.textAlign = 'start'
    if (++n >= MAX_REGION_NAMES) break
  }
}

type Tone = 'sel' | 'hover' | 'play' | 'fav' | 'plain'

interface Layout {
  results: Pt[]
  near: Pt[]
  favorites: Pt[]
  clusters: Cluster[]
  listeners: { p: Pt; count: number; approx: boolean }[]
  playing: Pt | null
  selected: Pt | null
  /** The playing marker is us (`◉`). */
  you: boolean
  labels: PlacedLabel<Tone>[]
  hits: Hit[]
  /** Boxes the glyphs, clusters and labels occupy: place labels keep clear of them. */
  taken: Box[]
  charW: number
  lh: number
}

/** Where a Station is, for a label: its state or region, else its country. Radio Browser holds no city. */
export function stationPlace(st: Station): string {
  return (st.state?.trim() || st.country?.trim() || '').slice(0, 24)
}

/** Work out what to draw and where, once per frame: projection, clustering, label placement, hit list. */
function layoutStations(a: DrawArgs, charW: number): Layout {
  const { w, h, view, layers } = a
  const lh = lineHeight()
  const gw = Math.ceil(charW / 2) + 1 // half the width of a glyph cell
  const gh = Math.ceil(lh / 2) // half its height
  const at = (st: Station): Pt | null => {
    const g = st.geo ?? layers.approx?.get(st.uuid)
    if (!g) return null
    const p = project(view, w, h, g.lat, g.lon)
    if (p.x < -12 || p.x > w + 12 || p.y < -12 || p.y > h + 12) return null
    return { x: Math.round(p.x), y: Math.round(p.y), st }
  }
  const special = new Set<string>()
  if (layers.selected) special.add(layers.selected.uuid)
  if (layers.playing) special.add(layers.playing.uuid)
  const favIds = new Set(layers.favorites.map((s) => s.uuid))
  const lst = new Set(layers.listeners.map((l) => l.station.uuid))

  const favorites: Pt[] = []
  for (const st of layers.favorites) {
    const p = at(st)
    if (p && !special.has(st.uuid)) favorites.push(p)
  }
  const plain = (list: Station[]): Pt[] => {
    const out: Pt[] = []
    for (const st of list) {
      if (special.has(st.uuid) || favIds.has(st.uuid) || lst.has(st.uuid)) continue
      const p = at(st)
      if (p) out.push(p)
    }
    return out
  }
  const results = plain(layers.results)
  const near = plain(layers.near)
  // Density counts (data/density.bin): one weighted point per cell in view, clustered with the markers.
  const density: Pt[] = []
  for (const d of layers.density ?? []) {
    const p = project(view, w, h, d.lat, d.lon)
    if (p.x < -12 || p.x > w + 12 || p.y < -12 || p.y > h + 12) continue
    density.push({ x: Math.round(p.x), y: Math.round(p.y), st: DENSITY_STATION, w: d.n })
  }
  const playing = layers.playing ? at(layers.playing) : null
  const selected = layers.selected ? at(layers.selected) : null
  const listeners: Layout['listeners'] = []
  for (const l of layers.listeners) {
    const p = at(l.station)
    if (p) listeners.push({ p, count: l.count, approx: !l.station.geo })
  }

  const visible = results.length + near.length + density.length + favorites.length + listeners.length + (playing ? 1 : 0) + (selected ? 1 : 0)
  const few = visible <= FEW_STATIONS
  // A cluster cell is never narrower than its own `[nn]` text, so neighbouring counts do not overprint.
  const cell = few ? 0 : Math.max(clusterCellPx(view.zoom), Math.ceil(charW * 4) + 6)
  const merged = [...results, ...near, ...density]
  const nearIds = new Set(near.map((p) => p.st.uuid))
  const { singles, clusters } = clusterPoints(merged, cell)
  const sResults = singles.filter((p) => !nearIds.has(p.st.uuid))
  const sNear = singles.filter((p) => nearIds.has(p.st.uuid))

  const box = (x: number, y: number, hw: number, hh: number): Box => ({ x0: x - hw, y0: y - hh, x1: x + hw, y1: y + hh })
  const clusterBox = (c: Cluster): Box => box(c.x, c.y, Math.ceil((clusterText(c.count).length * charW) / 2) + 2, gh)
  const listenerBox = (l: { p: Pt; count: number }): Box =>
    box(l.p.x, l.p.y, gw + (l.count > 1 ? Math.ceil(charW * String(l.count).length) + 2 : 0), gh)

  // Label candidates. The selected, hovered and playing Stations win: their labels are placed first, and anything
  // under their label or their cell is hidden (singles, Favorites, Listeners) or merged into the nearest cluster.
  const hover = layers.hover ? at(layers.hover) : null
  const wantAll = few || view.zoom >= LABEL_ZOOM
  const seen = new Set<string>()
  const cand = (out: LabelCand<Tone>[], p: Pt | null, tone: Tone, rr: number) => {
    if (!p || seen.has(p.st.uuid)) return
    seen.add(p.st.uuid)
    const name = truncateName(p.st.name)
    const ap = tone === 'sel' && !p.st.geo ? layers.approx?.get(p.st.uuid) : undefined
    const place = ap ? (ap.place ?? ap.country) : tone === 'sel' && layers.live ? stationPlace(p.st) : ''
    // The selected Station's label starts with ▸, unless it is also the playing one drawn as ▶: one marker is enough (Live
    // draws our own Station as ◉, so there the ▸ stays).
    const mark = tone === 'sel' && playing?.st.uuid === p.st.uuid && !layers.live?.you ? '' : '▸ '
    out.push({ x: p.x, y: p.y, text: tone === 'sel' ? `${mark}${name}${place ? ` · ${place}` : ''}${ap ? APPROX_TAIL : ''}` : name, r: rr, tag: tone, ref: p.st.uuid })
  }
  const urgent: LabelCand<Tone>[] = []
  cand(urgent, selected, 'sel', gw + 2)
  cand(urgent, hover, 'hover', gw)
  cand(urgent, playing, 'play', gw + 2)

  // 1. Try to give each urgent label a free spot among all the markers; failing that, force it (never off the canvas).
  const allBoxes: Box[] = [...clusters.map(clusterBox), ...[...sNear, ...sResults, ...favorites].map((p) => box(p.x, p.y, gw, gh)), ...listeners.map(listenerBox)]
  const cells: Box[] = [playing, selected].filter((p): p is Pt => !!p).map((p) => box(p.x, p.y, gw + 2, gh + 1))
  const priority: PlacedLabel<Tone>[] = []
  for (const c of urgent) {
    const free = placeLabels([c], charW, lh, [...allBoxes, ...cells, ...priority.map((l) => l.box)], w, h)
    const got = free.length ? free : placeLabels([c], charW, lh, [...cells, ...priority.map((l) => l.box)], w, h)
    priority.push(...(got.length ? got : placeLabels([c], charW, lh, [], w, h)))
  }
  const pBoxes: Box[] = [...cells, ...priority.map((l) => l.box)]
  const under = (b: Box) => pBoxes.some((q) => overlaps(b, q))

  // 2. Hide what sits under them; merge hidden clusters into the nearest cluster that stays.
  const kept: Cluster[] = []
  const hidden: Cluster[] = []
  for (const c of clusters) {
    if (!under(clusterBox(c))) {
      kept.push(c)
      continue
    }
    // A city's cluster under the selected or playing Station (it is often in that city): just above or below it instead,
    // so the count stays on the map (user, 2026-12-20: Moscow's cluster was gone while one of its Stations was selected).
    const moved = [2.4, -2.4, 4.4, -4.4].map((k) => ({ ...c, y: c.y + k * gh })).find((m) => m.y > gh && m.y < h - gh && !under(clusterBox(m)))
    ;(moved ? kept : hidden).push(moved ?? c)
  }
  for (const c of hidden) {
    let best: Cluster | null = null
    let bd = (cell * 3) ** 2
    for (const k of kept) {
      const d = (k.x - c.x) ** 2 + (k.y - c.y) ** 2
      if (d < bd) {
        bd = d
        best = k
      }
    }
    if (best) {
      best.count += c.count
      best.members = best.members.concat(c.members)
      if ((c.lead.votes ?? 0) > (best.lead.votes ?? 0)) best.lead = c.lead
    }
  }
  // Two counts never overprint: a cluster whose text would touch a bigger one's is merged into it.
  const accepted: Cluster[] = []
  for (const c of [...kept].sort((x, y) => y.count - x.count)) {
    const hit = accepted.find((k) => overlaps(clusterBox(c), clusterBox(k)))
    if (!hit) accepted.push(c)
    else {
      hit.count += c.count
      hit.members = hit.members.concat(c.members)
    }
  }
  // A merged cluster's text is wider now: it must not run under a label either.
  const finalClusters = accepted.filter((c) => !under(clusterBox(c)))
  const keepPt = (p: Pt) => !under(box(p.x, p.y, gw, gh))
  const fResults = sResults.filter(keepPt)
  const fNear = sNear.filter(keepPt)
  const fFavs = favorites.filter(keepPt)
  const fListeners = listeners.filter((l) => !under(listenerBox(l)))

  const hits: Hit[] = []
  const taken: Box[] = [...pBoxes]
  for (const c of finalClusters) {
    hits.push({ x: c.x, y: c.y, st: c.lead, count: c.count, cluster: true })
    taken.push(clusterBox(c))
  }
  for (const list of [fNear, fResults, fFavs]) {
    for (const p of list) {
      hits.push({ x: p.x, y: p.y, st: p.st })
      taken.push(box(p.x, p.y, gw, gh))
    }
  }
  for (const l of fListeners) {
    hits.push({ x: l.p.x, y: l.p.y, st: l.p.st })
    taken.push(listenerBox(l))
  }
  for (const p of [playing, selected]) if (p) hits.push({ x: p.x, y: p.y, st: p.st })

  // 3. The remaining labels (Favorites, then the most voted) take whatever room is left.
  const rest: LabelCand<Tone>[] = []
  if (wantAll) {
    for (const p of fFavs) cand(rest, p, 'fav', gw)
    const top = [...fResults, ...fNear].sort((x, y) => (y.st.votes ?? 0) - (x.st.votes ?? 0)).slice(0, 80)
    for (const p of top) cand(rest, p, 'plain', gw)
  }
  const labels: PlacedLabel<Tone>[] = [...priority, ...placeLabels(rest, charW, lh, taken, w, h)]
  const labelBox = new Map<string, Box>()
  for (const l of labels) if (l.ref) labelBox.set(l.ref, l.box)
  for (const k of hits) {
    const b = k.cluster ? undefined : labelBox.get(k.st.uuid)
    if (b) k.label = b
  }
  return { results: fResults, near: fNear, favorites: fFavs, clusters: finalClusters, listeners: fListeners, playing, selected, you: !!layers.live?.you, labels, hits, taken, charW, lh }
}

/** Draw `ch` centred on (x, y) on a cleared cell, so it reads crisply over the land dots. */
function glyph(ctx: CanvasRenderingContext2D, pal: Palette, layout: Layout, p: { x: number; y: number }, ch: string, color: string): void {
  ctx.fillStyle = pal.bg
  ctx.fillRect(Math.round(p.x - layout.charW / 2), Math.round(p.y - layout.lh / 2) + 1, Math.ceil(layout.charW), layout.lh - 2)
  ctx.fillStyle = color
  ctx.fillText(ch, p.x, p.y + 0.5)
}

/** A reverse-video cell: `bg` fill with the glyph in the background colour, like a terminal cursor block. */
function reverseCell(ctx: CanvasRenderingContext2D, pal: Palette, layout: Layout, p: { x: number; y: number }, ch: string, bg: string): void {
  const cw = Math.ceil(layout.charW) + 4
  ctx.fillStyle = bg
  ctx.fillRect(Math.round(p.x - cw / 2), Math.round(p.y - layout.lh / 2), cw, layout.lh)
  ctx.fillStyle = pal.bg
  ctx.fillText(ch, p.x, p.y + 0.5)
}

function drawStations(a: DrawArgs, layout: Layout): void {
  const { ctx, pal } = a
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  // ● is a small glyph in most monospace fonts: it takes the one larger size (1.5x) so it stays easy to see over the land dots.
  ctx.font = font(true, true)
  const near = mixHex(pal.accent, pal.bg, 0.3)
  for (const p of layout.near) glyph(ctx, pal, layout, p, '●', near)
  for (const p of layout.results) glyph(ctx, pal, layout, p, '●', pal.accent)
  ctx.font = font(true)
  for (const p of layout.favorites) glyph(ctx, pal, layout, p, '★', pal.accent2)

  // Clusters: a bracketed count as text, [12].
  for (const c of layout.clusters) {
    const text = clusterText(c.count)
    const tw = text.length * layout.charW
    ctx.fillStyle = pal.bg
    ctx.fillRect(Math.round(c.x - tw / 2) - 1, Math.round(c.y - layout.lh / 2) + 1, Math.ceil(tw) + 2, layout.lh - 2)
    ctx.fillStyle = pal.accent
    ctx.fillText(text, c.x, c.y + 0.5)
  }

  // Listeners: ◆ with the Listener count beside it; ◇ when the point is only the country's approximate one.
  for (const { p, count, approx } of layout.listeners) {
    glyph(ctx, pal, layout, p, approx ? '◇' : '◆', pal.warn)
    if (count > 1) {
      ctx.textAlign = 'left'
      ctx.fillStyle = pal.warn
      ctx.fillText(String(count), p.x + layout.charW / 2 + 3, p.y + 0.5)
      ctx.textAlign = 'center'
    }
  }

  // Playing: ▶ in a reverse-video cell. Selected: a reverse-video cell (its `▸ Name` label follows below).
  if (layout.selected && layout.selected.st.uuid !== layout.playing?.st.uuid) reverseCell(ctx, pal, layout, layout.selected, layout.selected.st.geo ? '●' : '○', pal.fg)
  if (layout.playing) reverseCell(ctx, pal, layout, layout.playing, layout.you ? '◉' : '▶', layout.you ? pal.accent : pal.accent2)
  ctx.textAlign = 'left'

  // Name labels: on cleared cells, left-aligned. The selected one is a reverse-video run.
  for (const l of layout.labels) {
    const tone = l.tag
    const tw = Math.ceil(l.text.length * layout.charW)
    const bold = tone === 'sel' || tone === 'play' || tone === 'hover'
    ctx.font = font(bold)
    const x = Math.round(l.x)
    const y0 = Math.round(l.y - layout.lh / 2)
    ctx.fillStyle = tone === 'sel' ? pal.fg : pal.bg
    ctx.fillRect(x - 2, y0, tw + 4, layout.lh)
    ctx.fillStyle =
      tone === 'sel'
        ? pal.bg
        : tone === 'hover'
          ? pal.fg
          : tone === 'play' || tone === 'fav'
            ? pal.accent2
            : mixHex(pal.fg, pal.bg, 0.15)
    // An approximate location ends in a muted `approx.`
    if (tone === 'sel' && l.text.endsWith(APPROX_TAIL)) {
      const head = l.text.slice(0, -APPROX_TAIL.length)
      ctx.fillText(head, l.x, l.y + 0.5)
      ctx.fillStyle = mixHex(pal.bg, pal.fg, 0.5)
      ctx.fillText(APPROX_TAIL, l.x + head.length * layout.charW, l.y + 0.5)
    } else ctx.fillText(l.text, l.x, l.y + 0.5)
  }
}

/** The view centre, marked with a `+` glyph (Enter plays the Station nearest to it). */
function drawCrosshair(a: DrawArgs): void {
  const { ctx, w, h, pal } = a
  ctx.font = font(true)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = mixHex(pal.bg, pal.fg, 0.55)
  ctx.fillText('+', Math.round(w / 2), Math.round(h / 2) + 0.5)
  ctx.textAlign = 'left'
}

/** The day/night boundary as a faint dotted line. */
function drawTerminator(a: DrawArgs): void {
  const { ctx, w, h, view, pal, sun } = a
  ctx.strokeStyle = mixHex(pal.bg, pal.warn, 0.45)
  ctx.lineWidth = 1
  ctx.setLineDash([1, 4])
  ctx.beginPath()
  let pen = false
  for (let lon = view.lon - 180; lon <= view.lon + 180; lon += 2) {
    const lat = terminatorLat(lon, sun)
    if (lat == null) {
      pen = false
      continue
    }
    const p = project(view, w, h, lat, lon)
    // Skip the wrap jump at the antimeridian of the nearest-copy projection.
    if (pen && Math.abs(p.x - lastX) > w / 2) pen = false
    if (pen) ctx.lineTo(p.x, p.y)
    else ctx.moveTo(p.x, p.y)
    lastX = p.x
    pen = true
  }
  ctx.stroke()
  ctx.setLineDash([])
}
let lastX = 0

/** Draw one frame. Returns the Station glyphs drawn, for hit testing. */
export function draw(a: DrawArgs): Hit[] {
  const { ctx, w, h, dpr, view } = a
  fs = readFontSize()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const S = worldPx(view.zoom, w, h)
  const x0 = w / 2 - lonToX(view.lon) * S
  const y0 = h / 2 - latToY(view.lat) * S
  const kmin = Math.floor(-x0 / S)
  const kmax = Math.min(kmin + 4, Math.floor((w - x0) / S))
  drawGrid(a, S, x0, y0, kmin, kmax)
  drawLines(a, S, x0, y0, kmin, kmax)
  drawTerminator(a)
  ctx.font = font()
  const layout = layoutStations(a, ctx.measureText('M').width)
  drawCrosshair(a) // under everything: a cluster count or label that lands on the centre simply covers the `+`
  // A few region names first (they are few and big), then the cities around them.
  drawRegionNames(a, layout.taken)
  drawPlaces(a, layout.taken)
  drawStations(a, layout)
  return layout.hits
}
